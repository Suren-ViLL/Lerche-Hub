import { useCallback, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type {
  ArchivedSession,
  ArchivedSessions,
  NativeMethod,
  Session,
  SessionMessage,
  WorkspaceItem,
} from "@agent-hud/protocol";
import type { MascotStyle } from "@agent-hud/hud/bots/mascots";
import { sessionMatchKind } from "./workspace-helpers";
import type { WorkspaceInspect, WorktreeInfo } from "./WorkspaceSidebar";

export type FilterMode = "all" | "running" | "zero" | "archived";

interface DiffResult {
  branch: string;
  base: string;
  status: string;
  stat: string;
  diff: string;
  truncated?: boolean;
}

export function useSessions({
  zh,
  selectedId,
  workspace,
  allWorkspaces,
  inspect,
  sessions,
  allSessions,
  mounts,
  aliases,
  boundSeats,
  mascotStyle,
  customMascots,
  archivedRevision,
  action,
  onMountSession,
  onUnmountSession,
  onSetWorkspaceSeat,
  onOpenNewSession,
  onHandoffSession,
  onJumpToMessage,
  onOpenFolder,
  onOpenTerminal,
  onInspectWorktreeFiles,
  onSendDiffToChat,
  onRefreshInspect,
  onRefreshAll,
}: {
  zh: boolean;
  selectedId: string;
  workspace: WorkspaceItem | null;
  allWorkspaces: WorkspaceItem[];
  inspect: WorkspaceInspect | null;
  sessions: Session[];
  allSessions: Session[];
  mounts: Record<string, string[]>;
  aliases: Record<string, string>;
  boundSeats?: Record<string, string>;
  mascotStyle: MascotStyle;
  customMascots?: Record<string, string> | null;
  archivedRevision: number;
  action: (method: NativeMethod, params?: Record<string, unknown>) => Promise<unknown>;
  onMountSession: (wsId: string, sessionId: string) => void;
  onUnmountSession: (wsId: string, sessionId: string) => void;
  onSetWorkspaceSeat?: (client: string, sessionId: string) => void;
  onOpenNewSession?: (folder: string, client?: string) => void;
  onHandoffSession?: (session: Session, prefetched?: SessionMessage[]) => void;
  onJumpToMessage?: (client: string, sessionId: string) => void;
  onOpenFolder: (path: string) => void;
  onOpenTerminal: (path: string) => void;
  onInspectWorktreeFiles: (wtPath: string) => void;
  onSendDiffToChat: (wt: WorktreeInfo, diff: DiffResult) => void;
  onRefreshInspect: () => void;
  onRefreshAll: () => void;
}) {
  const [filter, setFilter] = useState<FilterMode>("all");
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; isError?: boolean } | null>(null);
  const [archived, setArchived] = useState<ArchivedSession[]>([]);
  const [archivedLoading, setArchivedLoading] = useState(false);
  const [inspectSessionId, setInspectSessionId] = useState<string | null>(null);
  const [showZeroHistory, setShowZeroHistory] = useState(false);

  const inspectedSession = useMemo(
    () =>
      inspectSessionId
        ? sessions.find((s) => s.id === inspectSessionId) ??
          allSessions.find((s) => s.id === inspectSessionId) ??
          null
        : null,
    [inspectSessionId, sessions, allSessions],
  );

  useEffect(() => {
    setInspectSessionId(null);
  }, [selectedId]);

  // Worktree controls
  const [newBranch, setNewBranch] = useState("");
  const [copyEnv, setCopyEnv] = useState(true);
  const [wtBusy, setWtBusy] = useState(false);
  const [diffOpenPath, setDiffOpenPath] = useState<string | null>(null);
  const [diffData, setDiffData] = useState<DiffResult | null>(null);
  const [mergeMenuPath, setMergeMenuPath] = useState<string | null>(null);

  const loadArchived = useCallback(async () => {
    setArchivedLoading(true);
    try {
      const res = (await action("session_action", {
        action: "list",
        limit: 120,
        search: "",
      })) as ArchivedSessions;
      setArchived(res?.sessions ?? []);
    } catch (e) {
      setNotice({ text: String(e), isError: true });
    } finally {
      setArchivedLoading(false);
    }
  }, [action]);

  useEffect(() => {
    if (filter === "archived") {
      void loadArchived();
    }
  }, [filter, archivedRevision, loadArchived]);

  const worktreePaths = useMemo(
    () => (inspect?.worktrees ?? []).map((w) => w.path),
    [inspect],
  );

  const visibleSessions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sessions.filter((s) => {
      if (filter === "running" && s.state !== "running" && s.state !== "waiting") {
        return false;
      }
      if (filter === "zero" && (s.tokens ?? 0) > 0) return false;
      if (q) {
        const hay = `${s.title ?? ""} ${s.source} ${s.cwd ?? ""} ${s.id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sessions, filter, search]);

  const visibleArchived = useMemo(() => {
    const q = search.trim().toLowerCase();
    return archived.filter((s) => {
      if (workspace) {
        const match = sessionMatchKind(
          { id: s.id, cwd: s.cwd },
          workspace,
          mounts,
          worktreePaths,
        );
        if (!match) return false;
      }
      if (q) {
        const hay = `${s.title ?? ""} ${s.source} ${s.cwd ?? ""} ${s.id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [archived, workspace, mounts, worktreePaths, search]);

  const mountableSessions = useMemo(() => {
    if (!workspace) return [];
    const curIds = new Set(sessions.map((s) => s.id));
    return allSessions.filter((s) => !curIds.has(s.id));
  }, [workspace, sessions, allSessions]);

  const zeroTokenSessions = useMemo(() => {
    const boundIdSet = new Set(Object.values(boundSeats ?? {}).filter(Boolean));
    return sessions.filter(
      (s) =>
        typeof s.tokens === "number" &&
        s.tokens === 0 &&
        s.state !== "running" &&
        s.state !== "waiting" &&
        !boundIdSet.has(s.id),
    );
  }, [sessions, boundSeats]);

  // Stratify sessions cleanly: pinned current seats (deduplicated) -> active -> collapsible empty/history
  const stratifiedSessions = useMemo(() => {
    const boundIdSet = new Set(Object.values(boundSeats ?? {}).filter(Boolean));
    const seen = new Set<string>();
    const pinned: Session[] = [];
    const active: Session[] = [];
    const idleEmpty: Session[] = [];
    for (const s of visibleSessions) {
      if (seen.has(s.id)) continue;
      seen.add(s.id);
      if (boundIdSet.has(s.id)) {
        pinned.push(s);
      } else if (
        s.state === "running" ||
        s.state === "waiting" ||
        (s.tokens ?? 0) > 0
      ) {
        active.push(s);
      } else {
        idleEmpty.push(s);
      }
    }
    return { pinned, active, idleEmpty };
  }, [visibleSessions, boundSeats]);

  const handleOpen = async (s: Session) => {
    try {
      await action("open_session", { id: s.id });
    } catch (e) {
      setNotice({ text: String(e), isError: true });
    }
  };

  const handleArchive = async (list: { source: string; id: string }[]) => {
    if (list.length === 0) return;
    setBusyId(list.length === 1 ? list[0].id : "__batch__");
    setNotice(null);
    try {
      await action("session_action", {
        action: "archive",
        sessions: list,
      });
      setNotice({
        text: zh ? `已归档 ${list.length} 个会话` : `Archived ${list.length} session(s)`,
      });
      onRefreshAll();
    } catch (e) {
      setNotice({ text: String(e), isError: true });
    } finally {
      setBusyId(null);
    }
  };

  const handleRestore = async (s: ArchivedSession) => {
    setBusyId(s.id);
    setNotice(null);
    try {
      await action("session_action", {
        action: "restore",
        sessions: [{ source: s.source, id: s.id }],
      });
      setNotice({ text: zh ? "已恢复会话" : "Session restored" });
      await loadArchived();
      onRefreshAll();
    } catch (e) {
      setNotice({ text: String(e), isError: true });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (s: Session) => {
    if (s.state === "running") {
      setNotice({
        text: zh ? "该会话正在运行中，请等它空闲后再删除。" : "Session is running; wait until idle.",
        isError: true,
      });
      return;
    }
    const ok = window.confirm(
      zh
        ? `确定永久删除会话「${s.title || s.id}」吗？\n\n底层会话日志文件将被彻底删除且不可恢复（不会影响你的项目代码）。`
        : `Permanently delete session "${s.title || s.id}"?\n\nIts local log file will be permanently removed and cannot be recovered (your project code is untouched).`,
    );
    if (!ok) return;
    setBusyId(s.id);
    setNotice(null);
    try {
      const res = await invoke<{
        ok: boolean;
        deletedPath?: string | null;
        deletedFromDisk?: boolean;
      }>("native_workspace", {
        action: "delete_session",
        params: { id: s.id },
      });
      if (workspace && mounts[workspace.id]?.includes(s.id)) {
        onUnmountSession(workspace.id, s.id);
      }
      setNotice({
        text: res.deletedFromDisk
          ? zh
            ? `已永久删除会话日志：${res.deletedPath ?? s.id}`
            : `Permanently deleted: ${res.deletedPath ?? s.id}`
          : zh
            ? "已从会话列表移除"
            : "Removed from session list",
      });
      onRefreshAll();
    } catch (e) {
      setNotice({ text: String(e), isError: true });
    } finally {
      setBusyId(null);
    }
  };

  // --- Git Worktree handlers ---
  const handleCreateWorktree = async () => {
    if (!workspace || !inspect?.repoRoot || !newBranch.trim()) return;
    setWtBusy(true);
    setNotice(null);
    try {
      const res = await invoke<{
        path: string;
        branch: string;
        copiedEnvFiles?: string[];
      }>("native_workspace", {
        action: "worktree_create",
        params: {
          root: inspect.repoRoot,
          branch: newBranch.trim(),
          copyEnv,
        },
      });
      const copied = res.copiedEnvFiles ?? [];
      setNewBranch("");
      setNotice({
        text: zh
          ? `已创建 Worktree「${res.branch}」于 ${res.path}${
              copied.length ? `（已同步 ${copied.join(", ")}）` : ""
            }`
          : `Created worktree "${res.branch}" at ${res.path}`,
      });
      onRefreshInspect();
    } catch (e) {
      setNotice({ text: String(e), isError: true });
    } finally {
      setWtBusy(false);
    }
  };

  const handleLoadDiff = async (wt: WorktreeInfo, sendToChat: boolean) => {
    setWtBusy(true);
    setNotice(null);
    try {
      const res = await invoke<DiffResult>("native_workspace", {
        action: "worktree_diff",
        params: { path: wt.path },
      });
      if (sendToChat) {
        onSendDiffToChat(wt, res);
      } else {
        setDiffOpenPath(wt.path);
        setDiffData(res);
      }
    } catch (e) {
      setNotice({ text: String(e), isError: true });
    } finally {
      setWtBusy(false);
    }
  };

  const handleMergeWorktree = async (wt: WorktreeInfo, squash: boolean) => {
    if (!inspect?.repoRoot || !wt.branch) return;
    const modeLabel = squash ? "Squash 合并" : "普通合并 (--no-ff)";
    const ok = window.confirm(
      zh
        ? `确定将分支「${wt.branch}」${modeLabel}到主工作区（${inspect.branch || "当前主分支"}）吗？\n\n如果主工作区有未提交改动会拒绝合并；若发生冲突将自动 abort 保护现场。`
        : `Merge "${wt.branch}" (${squash ? "squash" : "--no-ff"}) into ${inspect.branch || "main"}?`,
    );
    if (!ok) return;
    setWtBusy(true);
    setMergeMenuPath(null);
    setNotice(null);
    try {
      const res = await invoke<{
        ok: boolean;
        beforeHead?: string;
        conflicts?: string[];
        message?: string;
      }>("native_workspace", {
        action: "worktree_merge",
        params: {
          root: inspect.repoRoot,
          branch: wt.branch,
          squash,
        },
      });
      if (!res.ok) {
        setNotice({
          text: zh
            ? `${res.message || "合并冲突，已自动撤销"} ${
                res.conflicts?.length ? `冲突文件：${res.conflicts.join(", ")}` : ""
              }`
            : `${res.message || "Merge conflict (auto-aborted)"}`,
          isError: true,
        });
      } else {
        setNotice({
          text: zh
            ? `合并成功！如需回滚可执行 git reset --hard ${res.beforeHead ?? ""}`
            : `Merged! Rollback hash: ${res.beforeHead ?? ""}`,
        });
        onRefreshInspect();
      }
    } catch (e) {
      setNotice({ text: String(e), isError: true });
    } finally {
      setWtBusy(false);
    }
  };

  const handleRemoveWorktree = async (wt: WorktreeInfo) => {
    if (!inspect?.repoRoot) return;
    const deleteBranch = window.confirm(
      zh
        ? `即将清理 Worktree「${wt.branch || wt.path}」。\n点击“确定”同时删除本地分支，点击“取消”仅移除 Worktree 目录（可先取消后再操作）。\n\n确认移除该 Worktree 吗？`
        : `Remove worktree "${wt.branch || wt.path}"? Click OK to also delete branch.`,
    );
    const force = wt.dirtyCount > 0;
    if (force) {
      const confirmForce = window.confirm(
        zh
          ? `该 Worktree 还有 ${wt.dirtyCount} 个未提交改动，确认强制删除吗？`
          : `Worktree has ${wt.dirtyCount} uncommitted changes. Force remove?`,
      );
      if (!confirmForce) return;
    }
    setWtBusy(true);
    setNotice(null);
    try {
      await invoke("native_workspace", {
        action: "worktree_remove",
        params: {
          root: inspect.repoRoot,
          path: wt.path,
          branch: wt.branch || null,
          force,
          deleteBranch,
        },
      });
      if (diffOpenPath === wt.path) {
        setDiffOpenPath(null);
        setDiffData(null);
      }
      setNotice({
        text: zh ? `已清理 Worktree：${wt.branch || wt.path}` : `Removed worktree ${wt.branch}`,
      });
      onRefreshInspect();
    } catch (e) {
      setNotice({ text: String(e), isError: true });
    } finally {
      setWtBusy(false);
    }
  };

  const runningCount = sessions.filter(
    (s) => s.state === "running" || s.state === "waiting",
  ).length;
  const extraWorktrees = (inspect?.worktrees ?? []).filter((w) => !w.isMain);


  return {
    zh, selectedId, workspace, allWorkspaces, inspect, sessions, mounts, aliases,
    boundSeats, mascotStyle, customMascots, action, onMountSession, onUnmountSession,
    onSetWorkspaceSeat, onOpenNewSession, onHandoffSession, onJumpToMessage, onOpenFolder,
    onOpenTerminal, onInspectWorktreeFiles, filter, setFilter, search, setSearch, busyId,
    notice, setNotice, archived, archivedLoading, inspectSessionId, setInspectSessionId,
    showZeroHistory, setShowZeroHistory, inspectedSession, newBranch, setNewBranch, copyEnv,
    setCopyEnv, wtBusy, diffOpenPath, setDiffOpenPath, diffData, setDiffData, mergeMenuPath,
    setMergeMenuPath, worktreePaths, visibleSessions, visibleArchived, mountableSessions,
    zeroTokenSessions, stratifiedSessions, handleOpen, handleArchive, handleRestore,
    handleDelete, handleCreateWorktree, handleLoadDiff, handleMergeWorktree,
    handleRemoveWorktree, runningCount, extraWorktrees,
  };
}
