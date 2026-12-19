// Pure helpers for Lerche Hub's unified Workspace + Session + Git Worktree Hub.
import type { WorkspaceItem } from "@agent-hud/protocol";
import type { ChatRecord } from "./chat-helpers.ts";

export interface WorkspaceSessionLike {
  id: string;
  source?: string;
  client?: string | null;
  clientId?: string | null;
  title?: string | null;
  cwd?: string | null;
  folder?: string | null;
  state?: string | null;
  tokens?: number;
  updatedAt?: string | null;
  archived?: boolean;
}

export interface DiscoveredFolder {
  path: string;
  key: string;
  name: string;
  sessionCount: number;
  runningCount: number;
  latestAt: string | null;
  isSystemJunk: boolean;
}

export const ALL_WORKSPACES_ID = "__all__";
export const INBOX_WORKSPACE_ID = "__inbox__";

/** Strip Windows `\\?\` prefix and trailing slashes while preserving drive roots like `C:\`. */
export function normalizePath(raw?: string | null): string {
  if (!raw) return "";
  let s = raw.trim().replace(/^\\\\\?\\/, "");
  if (!s) return "";
  // Normalize mixed slashes on Windows paths (e.g. C:/Users/foo -> C:\Users\foo)
  if (/^[a-zA-Z]:[\\/]/.test(s)) {
    s = s.replace(/\//g, "\\");
    if (s.length > 3) s = s.replace(/\\+$/, "");
  } else if (s.length > 1) {
    s = s.replace(/\/+$/, "");
  }
  return s;
}

/** Case-insensitive comparison key on Windows-style paths, normalized slashes everywhere. */
export function pathKey(raw?: string | null): string {
  const n = normalizePath(raw);
  if (!n) return "";
  const unified = n.replace(/\\/g, "/");
  return /^[a-zA-Z]:\//.test(unified) ? unified.toLowerCase() : unified;
}

/** Returns true if `candidate` equals `root` or is inside `root`. */
export function pathStartsWith(candidate?: string | null, root?: string | null): boolean {
  const ck = pathKey(candidate);
  const rk = pathKey(root);
  if (!ck || !rk) return false;
  if (ck === rk) return true;
  const prefix = rk.endsWith("/") ? rk : `${rk}/`;
  return ck.startsWith(prefix);
}

export function leafName(path?: string | null): string {
  const n = normalizePath(path);
  if (!n) return "";
  const parts = n.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? n;
}

/** Generates a deterministic-friendly unique workspace id from a folder path. */
export function makeWorkspaceId(path: string, existing: readonly WorkspaceItem[]): string {
  const used = new Set(existing.map((w) => w.id));
  const base = leafName(path)
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 28) || "workspace";
  let candidate = `ws-${base}`;
  let idx = 2;
  while (used.has(candidate)) {
    candidate = `ws-${base}-${idx}`;
    idx += 1;
  }
  return candidate;
}

/** Identifies system/home/temp/internal directories that are usually noise when consolidating historical folders. */
export function isSystemJunkPath(raw?: string | null): boolean {
  const k = pathKey(raw);
  if (!k) return true;
  // Bare drive root or home folder itself (C:/Users/<name> or /Users/<name> or /home/<name>)
  if (/^[a-z]:\/?$/.test(k) || k === "/") return true;
  if (/^[a-z]:\/users\/[^/]+$/.test(k)) return true;
  if (/^\/(users|home)\/[^/]+$/.test(k)) return true;
  if (
    k.includes("/appdata/") ||
    k.includes("/.lerchehub/sessions") ||
    k.includes("/.gemini/antigravity") ||
    k.includes("/windows/system32") ||
    k.includes("/program files") ||
    k.includes("/temp/") ||
    k.endsWith("/temp") ||
    k.startsWith("/tmp")
  ) {
    return true;
  }
  return false;
}

export function sessionFolder(s: WorkspaceSessionLike): string {
  return normalizePath(s.cwd ?? s.folder ?? "");
}

/** All paths owned by a workspace: main path + extraPaths + any discovered Git worktree paths.
 * Returns empty for pure folderless collaboration spaces. */
export function workspaceAllPaths(
  ws: WorkspaceItem,
  worktreePaths?: readonly string[],
): string[] {
  const list = [ws.path, ...(ws.extraPaths ?? []), ...(worktreePaths ?? [])];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of list) {
    const k = pathKey(p);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(normalizePath(p));
  }
  return out;
}

export function sessionMatchKind(
  session: WorkspaceSessionLike,
  ws: WorkspaceItem,
  mounts?: Record<string, string[]> | null,
  worktreePaths?: readonly string[],
): "mounted" | "path" | null {
  const mounted = mounts?.[ws.id];
  if (mounted?.includes(session.id)) return "mounted";
  const roots = workspaceAllPaths(ws, worktreePaths);
  if (roots.length === 0) return null;
  const folder = sessionFolder(session);
  if (!folder) return null;
  for (const root of roots) {
    if (pathStartsWith(folder, root)) return "path";
  }
  return null;
}

/** Returns true when a session does not belong to any non-archived workspace (neither by path nor manual mount). */
export function isUnassignedSession(
  session: WorkspaceSessionLike,
  workspaces: readonly WorkspaceItem[],
  mounts?: Record<string, string[]> | null,
  worktreesByWs?: Record<string, readonly string[]>,
): boolean {
  for (const ws of workspaces) {
    if (ws.archived) continue;
    if (sessionMatchKind(session, ws, mounts, worktreesByWs?.[ws.id])) {
      return false;
    }
  }
  return true;
}

/** Discovers historical session folders not yet covered by any workspace or ignored list. */
export function discoverCandidateFolders(
  sessions: readonly WorkspaceSessionLike[],
  workspaces: readonly WorkspaceItem[],
  ignoredPaths?: readonly string[] | null,
): { recommended: DiscoveredFolder[]; systemJunk: DiscoveredFolder[] } {
  const ignoredKeys = new Set((ignoredPaths ?? []).map((p) => pathKey(p)).filter(Boolean));
  const existingRoots = workspaces.flatMap((w) => workspaceAllPaths(w));
  const map = new Map<string, DiscoveredFolder>();

  for (const s of sessions) {
    const folder = sessionFolder(s);
    const key = pathKey(folder);
    if (!key || ignoredKeys.has(key)) continue;
    if (existingRoots.some((root) => pathStartsWith(folder, root))) continue;

    const prev = map.get(key);
    const updated = s.updatedAt ?? null;
    if (prev) {
      prev.sessionCount += 1;
      if (s.state === "running") prev.runningCount += 1;
      if (updated && (!prev.latestAt || updated > prev.latestAt)) {
        prev.latestAt = updated;
      }
    } else {
      map.set(key, {
        path: folder,
        key,
        name: leafName(folder) || folder,
        sessionCount: 1,
        runningCount: s.state === "running" ? 1 : 0,
        latestAt: updated,
        isSystemJunk: isSystemJunkPath(folder),
      });
    }
  }

  const all = [...map.values()].sort((a, b) => {
    if (b.runningCount !== a.runningCount) return b.runningCount - a.runningCount;
    if (b.sessionCount !== a.sessionCount) return b.sessionCount - a.sessionCount;
    return (b.latestAt ?? "").localeCompare(a.latestAt ?? "");
  });

  return {
    recommended: all.filter((f) => !f.isSystemJunk),
    systemJunk: all.filter((f) => f.isSystemJunk),
  };
}

/** Resolves effective saved seats: global `chatSeats` in All/Inbox views,
 * or strictly `workspaceSeats[wsId]` inside a specific workspace (no cross-workspace leak). */
export function resolveSeatsForWorkspace(
  selectedWsId: string,
  chatSeats?: Record<string, string> | null,
  workspaceSeats?: Record<string, Record<string, string>> | null,
): Record<string, string> {
  if (
    !selectedWsId ||
    selectedWsId === ALL_WORKSPACES_ID ||
    selectedWsId === INBOX_WORKSPACE_ID
  ) {
    return chatSeats ?? {};
  }
  return workspaceSeats?.[selectedWsId] ?? {};
}

/** Partitions an agent's eligible sessions into sessions belonging to the active
 * workspace vs cross-workspace sessions that require explicit borrowing. */
export function partitionSessionsForWorkspace<T extends { id: string }>(
  sessions: readonly T[],
  scopedSessionIds: ReadonlySet<string>,
  strictWorkspace: boolean,
): { inWorkspace: T[]; crossWorkspace: T[] } {
  if (!strictWorkspace) {
    return { inWorkspace: [...sessions], crossWorkspace: [] };
  }
  const inWorkspace: T[] = [];
  const crossWorkspace: T[] = [];
  for (const s of sessions) {
    if (scopedSessionIds.has(s.id)) inWorkspace.push(s);
    else crossWorkspace.push(s);
  }
  return { inWorkspace, crossWorkspace };
}

/** Builds optional workspace context prefix prepended to outgoing messages. */
export function buildWorkspaceContextPrefix(
  ws: WorkspaceItem | null,
  activeWorktreePath?: string | null,
): string {
  if (!ws) return "";
  const dir = normalizePath(activeWorktreePath || ws.path);
  const note = ws.note?.trim();
  const lines: string[] = [];
  if (dir) {
    lines.push(`[当前工作区: ${dir}]`);
  }
  if (note) {
    lines.push(`[工作区备注: ${note}]`);
  }
  return lines.length > 0 ? `${lines.join("\n")}\n` : "";
}

/** Infers the most common parent folder among existing folder-backed workspaces
 * so creating a new project subfolder takes one click. */
export function inferDefaultParentDir(workspaces: readonly WorkspaceItem[]): string {
  const counts = new Map<string, { path: string; n: number }>();
  for (const ws of workspaces) {
    const norm = normalizePath(ws.path);
    if (!norm) continue;
    const sep = norm.includes("\\") ? "\\" : "/";
    const idx = norm.lastIndexOf(sep);
    if (idx <= 2) continue;
    const parent = norm.slice(0, idx);
    const key = pathKey(parent);
    const prev = counts.get(key);
    if (prev) prev.n += 1;
    else counts.set(key, { path: parent, n: 1 });
  }
  let best: { path: string; n: number } | null = null;
  for (const item of counts.values()) {
    if (!best || item.n > best.n) best = item;
  }
  return best?.path ?? "";
}

export function messageBelongsToWorkspace(
  msg: ChatRecord,
  ws: WorkspaceItem,
  wsSessionIds: ReadonlySet<string>,
  worktreePaths?: readonly string[],
): boolean {
  if (msg.workspaceId) {
    return msg.workspaceId === ws.id;
  }
  if (wsSessionIds.has(msg.fromSessionId) || wsSessionIds.has(msg.toSessionId)) {
    return true;
  }
  if (msg.project) {
    for (const root of workspaceAllPaths(ws, worktreePaths)) {
      if (pathStartsWith(msg.project, root)) return true;
    }
  }
  return false;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatTokenShort(tokens?: number): string {
  if (!tokens || tokens <= 0) return "0 tok";
  if (tokens < 1000) return `${tokens} tok`;
  if (tokens < 1_000_000) return `${(tokens / 1000).toFixed(1)}K tok`;
  return `${(tokens / 1_000_000).toFixed(2)}M tok`;
}
