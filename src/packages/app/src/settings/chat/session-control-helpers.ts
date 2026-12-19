import type { SessionMessage, WorkspaceItem } from "@agent-hud/protocol";

export interface ReasoningEffortOption {
  id: string;
  name: string;
  description?: string;
}

export interface ModelQuotaInfo {
  left: number;
  resetsAt?: string;
}

export interface ModelOption {
  id: string;
  name: string;
  quota?: ModelQuotaInfo | null;
  supportedReasoningEfforts?: ReasoningEffortOption[] | null;
  defaultReasoningEffort?: string | null;
}

export interface ClientModelsRow {
  client: string;
  default?: string | null;
  defaultReasoningEffort?: string | null;
  models?: ModelOption[];
  aliases?: boolean;
  atStart?: boolean;
  reasoningEffortAtStart?: boolean;
  perMessage?: boolean;
  reason?: string | null;
}

export interface StartPermissionLevel {
  id: string;
  name: string;
  description?: string;
  default?: boolean;
}

export interface StartOfferRow {
  client: string;
  folders?: string[];
  withoutFolder?: boolean;
  permissions?: StartPermissionLevel[];
}

export interface ToolCallSummary {
  id: string;
  name: string;
  detail: string;
}

export type TranscriptBlock =
  | {
      kind: "message";
      id: string;
      role: "user" | "assistant" | "system";
      text: string;
      timestamp: string | null;
    }
  | {
      kind: "tools";
      id: string;
      items: ToolCallSummary[];
      timestamp: string | null;
    };

function extractToolName(msg: SessionMessage): string {
  const tc = msg.toolCall;
  if (tc && typeof tc === "object") {
    const rec = tc as Record<string, unknown>;
    const raw = rec.name ?? rec.tool ?? rec.type ?? rec.function;
    if (typeof raw === "string" && raw.trim()) return raw.trim();
    if (raw && typeof raw === "object") {
      const fnName = (raw as Record<string, unknown>).name;
      if (typeof fnName === "string" && fnName.trim()) return fnName.trim();
    }
  }
  if (msg.toolCallId && msg.toolCallId.trim()) return msg.toolCallId.trim();
  return msg.role === "tool" ? "tool_result" : "tool_call";
}

function formatToolDetail(msg: SessionMessage): string {
  if (msg.toolCall != null) {
    try {
      const raw = JSON.stringify(msg.toolCall, null, 2);
      return raw.length > 2400 ? `${raw.slice(0, 2400)}\n…` : raw;
    } catch {
      return String(msg.toolCall);
    }
  }
  const text = (msg.text ?? "").trim();
  return text.length > 2400 ? `${text.slice(0, 2400)}\n…` : text;
}

/**
 * Collapses consecutive tool-call / tool-result transcript rows into compact
 * expandable tool blocks while preserving clean user/assistant prose bubbles.
 */
export function groupTranscriptItems(messages: SessionMessage[]): TranscriptBlock[] {
  const out: TranscriptBlock[] = [];
  for (const msg of messages) {
    const roleLower = (msg.role ?? "").toLowerCase();
    const trimmedText = (msg.text ?? "").trim();
    const isToolRow =
      msg.toolCall != null ||
      roleLower === "tool" ||
      roleLower === "tool_result" ||
      (Boolean(msg.toolCallId) && roleLower !== "user");

    if (isToolRow) {
      const summary: ToolCallSummary = {
        id: msg.id,
        name: extractToolName(msg),
        detail: formatToolDetail(msg),
      };
      const prev = out[out.length - 1];
      if (prev && prev.kind === "tools") {
        prev.items.push(summary);
      } else {
        out.push({
          kind: "tools",
          id: `tools-${msg.id}`,
          items: [summary],
          timestamp: msg.timestamp ?? null,
        });
      }
      continue;
    }

    if (!trimmedText) continue;
    // Skip hidden non-prompt client context injections on user role
    if (roleLower === "user" && msg.isPrompt === false) continue;

    const normalizedRole: "user" | "assistant" | "system" =
      roleLower === "user"
        ? "user"
        : roleLower === "assistant" || roleLower === "model"
          ? "assistant"
          : "system";

    out.push({
      kind: "message",
      id: msg.id,
      role: normalizedRole,
      text: trimmedText,
      timestamp: msg.timestamp ?? null,
    });
  }
  return out;
}

export function formatModelOptionLabel(model: ModelOption, zh: boolean): string {
  const name = model.name?.trim() || model.id;
  if (model.quota && typeof model.quota.left === "number" && Number.isFinite(model.quota.left)) {
    const pct = Math.max(0, Math.min(100, Math.round(model.quota.left * 100)));
    return zh ? `${name} · 剩 ${pct}%` : `${name} · ${pct}% left`;
  }
  return name;
}

export function clientSupportsModel(
  row: ClientModelsRow | undefined,
  mode: "start" | "send",
): boolean {
  if (!row) return false;
  if (!row.models || row.models.length === 0) return false;
  return mode === "start" ? Boolean(row.atStart) : Boolean(row.perMessage);
}

/**
 * Minimal, zero-waste initialization prompt that opens a session bound to the
 * current workspace without triggering file reads, shell commands, or tasks.
 */
export function buildDefaultInitPrompt(
  workspace: WorkspaceItem | null,
  activeFolder: string,
  zh: boolean,
): string {
  const dir = (activeFolder || workspace?.path || "").trim();
  const name =
    workspace?.name?.trim() ||
    dir.split(/[\\/]/).filter(Boolean).pop() ||
    dir;
  if (zh) {
    return dir
      ? `仅在本工作区「${name}」（${dir}）初始化会话，请只回复“已就绪”三个字即可。不要读取文件、不要执行命令、不要主动开始任何任务，等待我的指令。`
      : `仅初始化会话，请只回复“已就绪”三个字即可。不要读取文件、不要执行命令、不要主动开始任何任务，等待我的指令。`;
  }
  return dir
    ? `Initialize this session in workspace "${name}" (${dir}) only. Reply with "Ready" and wait. Do NOT read files, run commands, or start any task.`
    : `Initialize this session only. Reply with "Ready" and wait. Do NOT read files, run commands, or start any task.`;
}

/**
 * Prepares the initial prompt for starting a new session. Antigravity Desktop
 * starts without a native folder argument, so we prepend the workspace path
 * context automatically when inside a workspace (without duplicating it).
 */
export function buildStartPrompt(
  rawPrompt: string,
  client: string,
  workspace: WorkspaceItem | null,
  activeFolder: string,
): string {
  const trimmed = rawPrompt.trim();
  if (!trimmed) return "";
  if (client !== "antigravity") return trimmed;
  if (!workspace && !activeFolder) return trimmed;
  const dir = (activeFolder || workspace?.path || "").trim();
  if (
    trimmed.startsWith("[工作区:") ||
    trimmed.startsWith("[Workspace:") ||
    (dir && trimmed.includes(dir))
  ) {
    return trimmed;
  }
  const name =
    workspace?.name?.trim() ||
    activeFolder.split(/[\\/]/).filter(Boolean).pop() ||
    activeFolder;
  return `[工作区: ${name} · ${dir}]\n${trimmed}`;
}

export const CONTEXT_BLOAT_RATIO = 0.65;
export const TOKENS_BLOAT_THRESHOLD = 15_000_000;

export interface SessionBloatStatus {
  bloated: boolean;
  metricLabel: string;
}

function formatCompactTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M tok`;
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}K tok`;
  return `${tokens} tok`;
}

/**
 * Flags a session whose context window fill (>= 65%) or cumulative token spend
 * (>= 15M tokens) makes continuing in the same thread expensive.
 */
export function assessSessionBloat(
  session: { tokens?: number | null; contextPercent?: number | null } | null | undefined,
  zh: boolean,
): SessionBloatStatus {
  if (!session) return { bloated: false, metricLabel: "" };
  const rawPct = session.contextPercent;
  if (typeof rawPct === "number" && Number.isFinite(rawPct)) {
    const ratio = rawPct > 1 ? rawPct / 100 : rawPct;
    if (ratio >= CONTEXT_BLOAT_RATIO) {
      const pct = Math.min(100, Math.round(ratio * 100));
      return {
        bloated: true,
        metricLabel: zh ? `上下文 ${pct}%` : `Context ${pct}%`,
      };
    }
  }
  const tokens = typeof session.tokens === "number" ? session.tokens : 0;
  if (tokens >= TOKENS_BLOAT_THRESHOLD) {
    return {
      bloated: true,
      metricLabel: zh
        ? `累计 ${formatCompactTokens(tokens)}`
        : `${formatCompactTokens(tokens)} used`,
    };
  }
  return { bloated: false, metricLabel: "" };
}

function cleanSnippetLine(raw: string, maxLen: number): string {
  let s = raw
    .replace(/\r\n/g, "\n")
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, "")
    .replace(/^\s*<(?:USER_REQUEST|user_message)>\s*([\s\S]*?)\s*<\/(?:USER_REQUEST|user_message)>\s*$/i, "$1")
    .replace(/^\s*\[(?:Lerche Hub|Agent HUD)\s*·[^\]]*\]\s*\n*/i, "")
    .replace(/^\s*\[(?:工作区|Workspace)\s*:[^\]]*\]\s*\n*/i, "")
    .replace(/\n*\s*(?:做完后用\s+agent-hud\s+的\s+send_message\s+工具[\s\S]*$|Reply with send_message[\s\S]*$)/i, "")
    .replace(/```[\s\S]*?```/g, " [代码片段] ")
    .replace(/\[([^\]\n]+)\]\([^)\n]+\)/g, "$1")
    .replace(/[#*`>]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (s.length > maxLen) {
    s = `${s.slice(0, maxLen)}…`;
  }
  return s;
}

/**
 * Builds a concise, zero-token local handoff prompt from recent transcript
 * messages so the user can spin up a fresh, lightweight session without
 * paying to re-send 100K+ stale history.
 */
export function buildLocalHandoffSummary({
  title,
  messages,
  workspaceName,
  zh,
}: {
  title?: string | null;
  messages: SessionMessage[];
  workspaceName?: string | null;
  zh: boolean;
}): string {
  const userPrompts: string[] = [];
  let lastReply = "";

  for (const m of messages) {
    const role = (m.role ?? "").toLowerCase();
    const raw = (m.text ?? "").trim();
    if (!raw || m.toolCall != null) continue;
    if (role === "user" && m.isPrompt !== false) {
      const clean = cleanSnippetLine(raw, 110);
      if (clean) userPrompts.push(clean);
    } else if (role === "assistant" || role === "model") {
      const clean = cleanSnippetLine(raw, 340);
      if (clean) lastReply = clean;
    }
  }

  const recentPrompts = userPrompts.slice(-3);
  const headerTitle = (title ?? "").trim() || (zh ? "前序对话" : "Previous thread");
  const lines: string[] = [];

  if (zh) {
    lines.push(
      workspaceName
        ? `【接续前序会话 · ${workspaceName}】${headerTitle}`
        : `【接续前序会话】${headerTitle}`,
    );
    if (recentPrompts.length > 0) {
      lines.push("最近关注的任务：");
      for (const p of recentPrompts) lines.push(`- ${p}`);
    }
    if (lastReply) {
      lines.push(`上轮最新进展：${lastReply}`);
    }
    lines.push("");
    lines.push(
      "仅记住以上背景并在本工作区就位，请只回复“已就绪，等待指令”。不要读取文件、不要执行命令、不要提前开始任何任务。",
    );
  } else {
    lines.push(
      workspaceName
        ? `[Handoff from previous session · ${workspaceName}] ${headerTitle}`
        : `[Handoff from previous session] ${headerTitle}`,
    );
    if (recentPrompts.length > 0) {
      lines.push("Recent goals:");
      for (const p of recentPrompts) lines.push(`- ${p}`);
    }
    if (lastReply) {
      lines.push(`Latest outcome: ${lastReply}`);
    }
    lines.push("");
    lines.push(
      'Keep this context and stand by in this workspace. Reply only "Ready, waiting for instructions." Do NOT read files, run commands, or start any task yet.',
    );
  }

  return lines.join("\n");
}
