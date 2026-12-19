// Pure helpers for Lerche Hub's QQ-style Messages view and agent aliases.

import type { ChatAttachment } from "./chat-attachments.ts";
import { stripSystemNoise } from "./natural-chat.ts";

export interface ChatRecord {
  id: string;
  kind: "agent" | "start" | "user" | "reply" | string;
  fromClient: string;
  fromSessionId: string;
  fromTitle?: string | null;
  toClient: string;
  toSessionId: string;
  toTitle?: string | null;
  text?: string | null;
  displayText?: string | null;
  batchId?: string | null;
  attachments?: ChatAttachment[];
  role?: string | null;
  workspaceId?: string | null;
  initOnly?: boolean;
  replyTo?: string | null;
  sentAtMs: number;
  state: string;
  reason?: string | null;
  project?: string | null;
}

export interface TimelineItem {
  /** Representative record (first child for broadcasts, or the message itself). */
  msg: ChatRecord;
  /** All child records belonging to this broadcast batch (length 1 for single messages). */
  recipients: ChatRecord[];
  /** Collapsed `initOnly` bootstrap pair (prompt + optional assistant reply). */
  initPair?: { prompt: ChatRecord; reply?: ChatRecord } | null;
}

export interface ChatSessionRow {
  id: string;
  client: string;
  title?: string | null;
  folder?: string | null;
  state?: string | null;
  reachable?: boolean | null;
  reason?: string | null;
  updatedAt?: string | null;
  clientId?: string | null;
  clientLabel?: string | null;
}

export interface ChatMember {
  id: string;
  baseName: string;
  alias: string;
  hasAlias: boolean;
  sessions: ChatSessionRow[];
  boundSession: ChatSessionRow | null;
  /** Non-null when an explicit saved seat binding points to a missing/offline session. */
  staleSavedSeatId?: string | null;
}

const BASE_NAMES: Record<string, string> = {
  antigravity: "Antigravity",
  deepseek: "DeepSeek Harness",
  codex: "Codex",
  claude: "Claude Code",
  kimi: "Kimi Code",
  cursor: "Cursor",
  trae: "TRAE",
  qoder: "Qoder",
  workbuddy: "WorkBuddy",
  zcode: "ZCode",
  pi: "Pi",
  opencode: "OpenCode",
};

const CORE_MEMBERS = ["antigravity", "deepseek", "codex"] as const;

export function baseClientName(clientId: string): string {
  if (clientId === "user") return "我";
  return BASE_NAMES[clientId] ?? clientId;
}

export function validateAlias(raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return { ok: true, value: "" };
  if ([...trimmed].length > 16) {
    return { ok: false, error: "简称最多 16 个字符" };
  }
  if (/[\n\r\0[\]]/.test(trimmed)) {
    return { ok: false, error: "简称不能包含换行或 [ ]" };
  }
  return { ok: true, value: trimmed };
}

export function displayName(
  clientId: string,
  aliases?: Record<string, string> | null,
  zh = true,
): string {
  const custom = aliases?.[clientId]?.trim();
  if (custom) return custom;
  if (clientId === "user") return zh ? "我" : "Me";
  return baseClientName(clientId);
}

/** Antigravity is desktop-only per user preference: filter out CLI (`agy`) sessions. */
export function filterEligibleSessions(
  client: string,
  sessions: readonly ChatSessionRow[],
): ChatSessionRow[] {
  return sessions.filter((s) => {
    if (s.client !== client) return false;
    if (client === "antigravity") {
      if (s.clientId === "antigravity-cli" || s.clientLabel === "Antigravity CLI") {
        return false;
      }
    }
    return true;
  });
}

export function pickBoundSession(
  client: string,
  sessions: readonly ChatSessionRow[],
  savedSeats?: Record<string, string> | null,
): ChatSessionRow | null {
  const eligible = filterEligibleSessions(client, sessions);
  const savedId = savedSeats?.[client]?.trim();
  if (savedId) {
    // Explicit binding never silently redirects to a different session if missing.
    return eligible.find((s) => s.id === savedId) ?? null;
  }
  if (eligible.length === 0) return null;
  return (
    eligible.find((s) => s.reachable === true) ??
    eligible.find((s) => s.reachable !== false) ??
    eligible[0]
  );
}

export function buildMembers(
  sessions: readonly ChatSessionRow[],
  messages: readonly ChatRecord[],
  aliases?: Record<string, string> | null,
  savedSeats?: Record<string, string> | null,
): ChatMember[] {
  const ids = new Set<string>(CORE_MEMBERS);
  for (const s of sessions) {
    if (s.client && s.client !== "user") ids.add(s.client);
  }
  for (const m of messages) {
    if (m.fromClient && m.fromClient !== "user") ids.add(m.fromClient);
    if (m.toClient && m.toClient !== "user") ids.add(m.toClient);
  }
  return [...ids].map((id) => {
    const eligible = filterEligibleSessions(id, sessions);
    const custom = aliases?.[id]?.trim() || "";
    const baseName = baseClientName(id);
    const savedId = savedSeats?.[id]?.trim() || "";
    const bound = pickBoundSession(id, sessions, savedSeats);
    return {
      id,
      baseName,
      alias: custom || baseName,
      hasAlias: Boolean(custom && custom !== baseName),
      sessions: eligible,
      boundSession: bound,
      staleSavedSeatId: savedId && !bound ? savedId : null,
    };
  });
}

export function folderLabel(path?: string | null): string {
  if (!path) return "";
  const clean = path.replace(/^\\\\\?\\/, "").replace(/[\\/]+$/, "");
  const parts = clean.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? clean;
}

export function filterMessages(
  messages: readonly ChatRecord[],
  filters: { member: string; project: string; query: string },
  aliases?: Record<string, string> | null,
): ChatRecord[] {
  const q = filters.query.trim().toLowerCase();
  return messages.filter((m) => {
    if (
      filters.member !== "all" &&
      m.fromClient !== filters.member &&
      m.toClient !== filters.member
    ) {
      return false;
    }
    if (filters.project !== "all") {
      const label = folderLabel(m.project);
      if (label !== filters.project) return false;
    }
    if (q) {
      const hay = [
        m.text ?? "",
        displayName(m.fromClient, aliases),
        displayName(m.toClient, aliases),
        baseClientName(m.fromClient),
        baseClientName(m.toClient),
        m.fromTitle ?? "",
        m.toTitle ?? "",
      ]
        .join("\n")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function buildForwardDraft(msg: ChatRecord, fromDisplay: string): string {
  const body =
    (msg.displayText ?? "").trim() ||
    stripSystemNoise(msg.text ?? "").cleaned.trim();
  const excerpt = body.length > 600 ? `${body.slice(0, 600)}…` : body;
  const quoted = excerpt
    .split(/\r?\n/)
    .map((line) => `> ${line}`)
    .join("\n");
  return `[转自 ${fromDisplay}]\n${quoted}\n\n`;
}

/**
 * Filters workspace-scoped messages by channel:
 * - `"feed"` (`动态`): keeps all workspace messages (broadcasts + agent-to-agent).
 * - specific `clientId` (direct 1-on-1 channel): strictly keeps `user ↔ clientId`
 *   for the bound session (never mixing agent-to-agent chatter or other AIs),
 *   projecting only that recipient's branch of any broadcast.
 */
export function filterMessagesForChannel(
  messages: readonly ChatRecord[],
  options: {
    channel: "feed" | string;
    boundSessionId?: string | null;
    query?: string;
    aliases?: Record<string, string> | null;
  },
): ChatRecord[] {
  const q = (options.query ?? "").trim().toLowerCase();
  const { channel, boundSessionId, aliases } = options;
  return messages.filter((m) => {
    if (channel !== "feed") {
      // Strict 1:1 channel: require an explicit target sessionId and exact match.
      // Unbound/missing sessions show nothing here (unassigned records stay in Feed).
      if (!boundSessionId) return false;
      const userToClient = m.fromClient === "user" && m.toClient === channel;
      const clientToUser = m.fromClient === channel && m.toClient === "user";
      if (!userToClient && !clientToUser) return false;
      if (userToClient && m.toSessionId !== boundSessionId) {
        return false;
      }
      if (clientToUser && m.fromSessionId !== boundSessionId) {
        return false;
      }
    }
    if (q) {
      const visibleBody =
        (m.displayText ?? "").trim() || stripSystemNoise(m.text ?? "").cleaned;
      const hay = [
        visibleBody,
        displayName(m.fromClient, aliases),
        displayName(m.toClient, aliases),
        baseClientName(m.fromClient),
        baseClientName(m.toClient),
        m.fromTitle ?? "",
        m.toTitle ?? "",
      ]
        .join("\n")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/** Detects a trailing `@query` token at the end of `draft` for mention autocomplete. */
export function matchMention(
  draft: string,
  members: readonly ChatMember[],
): { token: string; matches: ChatMember[] } | null {
  const m = /(?:^|[\s\n])@([^\s@]{0,16})$/.exec(draft);
  if (!m) return null;
  const q = m[1].toLowerCase();
  const matches = members.filter(
    (item) =>
      !q ||
      item.alias.toLowerCase().includes(q) ||
      item.baseName.toLowerCase().includes(q) ||
      item.id.toLowerCase().includes(q),
  );
  return matches.length > 0 ? { token: `@${m[1]}`, matches } : null;
}

/** Collapses multi-recipient user broadcasts sharing the same `batchId` into a
 * single visual timeline bubble AND collapses `initOnly` bootstrap prompt+reply
 * pairs into compact expandable system lines. */
export function groupMessagesForTimeline(
  messages: readonly ChatRecord[],
): TimelineItem[] {
  const out: TimelineItem[] = [];
  const batchMap = new Map<string, TimelineItem>();
  const initItemByPromptId = new Map<string, TimelineItem>();
  const initPromptIds = new Set<string>();

  for (const msg of messages) {
    if (msg.initOnly && msg.fromClient === "user") {
      initPromptIds.add(msg.id);
    }
  }

  for (const msg of messages) {
    if (msg.initOnly && msg.fromClient === "user") {
      const item: TimelineItem = {
        msg,
        recipients: [msg],
        initPair: { prompt: msg },
      };
      initItemByPromptId.set(msg.id, item);
      out.push(item);
      continue;
    }
    if (
      msg.kind === "reply" &&
      msg.replyTo &&
      (msg.initOnly || initPromptIds.has(msg.replyTo))
    ) {
      const parent = initItemByPromptId.get(msg.replyTo);
      if (parent?.initPair) {
        parent.initPair.reply = msg;
        continue;
      }
    }
    if (msg.fromClient === "user" && msg.batchId) {
      const existing = batchMap.get(msg.batchId);
      if (existing) {
        existing.recipients.push(msg);
        continue;
      }
      const item: TimelineItem = { msg, recipients: [msg] };
      batchMap.set(msg.batchId, item);
      out.push(item);
      continue;
    }
    out.push({ msg, recipients: [msg] });
  }
  return out;
}
