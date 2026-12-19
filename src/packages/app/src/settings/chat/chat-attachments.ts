// Pure helpers for workspace chat attachments, casual/light chat mode,
// teammate collaboration roster, review prompts, and `/` slash commands.
import type { WorkspaceItem } from "@agent-hud/protocol";
import type { ChatMember } from "./chat-helpers";
import type { ClientModelsRow } from "./session-control-helpers";
import { buildWorkspaceContextPrefix } from "./workspace-helpers.ts";

export interface ChatAttachmentEntry {
  name: string;
  isDir: boolean;
}

export interface ChatAttachment {
  path: string;
  name: string;
  kind: "image" | "file" | "folder";
  size: number;
  ext?: string;
  previewDataUrl?: string;
  entries?: ChatAttachmentEntry[];
  truncated?: boolean;
  managed?: boolean;
}

export interface SlashCommandItem {
  id: "casual" | "review_all" | "summarize" | "handoff";
  command: string;
  aliases: string[];
  labelZh: string;
  labelEn: string;
  descZh: string;
  descEn: string;
}

export const SLASH_COMMANDS: readonly SlashCommandItem[] = [
  {
    id: "casual",
    command: "/闲聊",
    aliases: ["/casual", "/chat", "/xl"],
    labelZh: "切换闲聊省消耗模式",
    labelEn: "Toggle casual light-chat mode",
    descZh: "自动切轻量模型 + 纯对话不调工具，减少 Token 消耗",
    descEn: "Auto-pick light model + pure chat without tools",
  },
  {
    id: "review_all",
    command: "/全员评审",
    aliases: ["/all", "/review"],
    labelZh: "全员多选并发评审",
    labelEn: "Broadcast review to all bound agents",
    descZh: "选中本区所有已绑定 AI 并填入独立评审提示词",
    descEn: "Select all bound agents and insert a review prompt",
  },
  {
    id: "summarize",
    command: "/总结上下文",
    aliases: ["/summary", "/sum"],
    labelZh: "让当前 AI 总结进展",
    labelEn: "Summarize current context",
    descZh: "快速提炼当前结论、已改文件和下一步待办",
    descEn: "Summarize key findings, changed files, and next steps",
  },
  {
    id: "handoff",
    command: "/带摘要换新会话",
    aliases: ["/handoff", "/fresh"],
    labelZh: "带摘要开新会话（零额外消耗）",
    labelEn: "Start fresh session with local handoff",
    descZh: "本地提取近期要点并换新会话，断开臃肿历史上下文",
    descEn: "Extract local summary into a clean new session",
  },
];

export function matchSlashCommand(draft: string): SlashCommandItem[] | null {
  const trimmed = draft.trimStart();
  if (!trimmed.startsWith("/") || trimmed.includes("\n") || /\s/.test(trimmed)) {
    return null;
  }
  const q = trimmed.toLowerCase();
  const hits = SLASH_COMMANDS.filter(
    (item) =>
      item.command.toLowerCase().startsWith(q) ||
      item.aliases.some((a) => a.toLowerCase().startsWith(q)) ||
      item.labelZh.toLowerCase().includes(q.slice(1)),
  );
  return hits.length > 0 ? hits : null;
}

const LIGHT_MODEL_HINTS = [
  "flash-lite",
  "flash_lite",
  "hydrogen",
  "mini",
  "flash",
  "lite",
  "haiku",
  "nano",
  "fast",
  "chat",
];

/** Picks the lightest/cheapest model offered by a client that supports
 * per-message model switching (for Casual / Light Chat mode). */
export function pickLightModel(row: ClientModelsRow | undefined): {
  model: string;
  effort: string;
  label: string;
} | null {
  if (!row?.perMessage || !row.models?.length) return null;
  let best: { id: string; name: string; score: number; lowEffort: string } | null = null;
  for (const m of row.models) {
    const hay = `${m.id} ${m.name}`.toLowerCase();
    let score = 999;
    for (let i = 0; i < LIGHT_MODEL_HINTS.length; i++) {
      if (hay.includes(LIGHT_MODEL_HINTS[i])) {
        score = i;
        break;
      }
    }
    if (hay.includes("pro") || hay.includes("opus") || hay.includes("carbon") || hay.includes("reasoner")) {
      score += 50;
    }
    const lowEffort =
      m.supportedReasoningEfforts?.find((e) =>
        /^(low|minimal|none|off)$/i.test(e.id),
      )?.id ?? "";
    if (!best || score < best.score) {
      best = { id: m.id, name: m.name || m.id, score, lowEffort };
    }
  }
  if (!best || best.score >= 50) return null;
  return { model: best.id, effort: best.lowEffort, label: best.name };
}

export function buildAttachmentPromptBlock(
  attachments: readonly ChatAttachment[],
  zh: boolean,
): string {
  if (attachments.length === 0) return "";
  const lines: string[] = [];
  for (const att of attachments) {
    if (att.kind === "image") {
      lines.push(zh ? `[附件图片: ${att.path}]` : `[Attached Image: ${att.path}]`);
    } else if (att.kind === "folder") {
      const names = (att.entries ?? [])
        .slice(0, 30)
        .map((e) => (e.isDir ? `${e.name}/` : e.name));
      const suffix = names.length
        ? zh
          ? ` (顶层: ${names.join(", ")}${att.truncated ? " 等" : ""})`
          : ` (top-level: ${names.join(", ")}${att.truncated ? ", …" : ""})`
        : "";
      lines.push(
        zh
          ? `[附件文件夹: ${att.path}${suffix}]`
          : `[Attached Folder: ${att.path}${suffix}]`,
      );
    } else {
      lines.push(zh ? `[附件文件: ${att.path}]` : `[Attached File: ${att.path}]`);
    }
  }
  return lines.join("\n");
}

/** Builds a compact 1-line teammate directory for task mode so agents always
 * know they can reach workspace peers directly via `agent-hud` MCP instead of
 * hunting with browser/computer-use. Excludes the recipient itself. */
export function buildTeammateRosterLine(
  members: readonly ChatMember[],
  excludeClient: string,
  zh: boolean,
): string {
  const peers = members.filter(
    (m) =>
      m.id !== excludeClient &&
      m.boundSession &&
      m.boundSession.reachable !== false,
  );
  if (peers.length === 0) return "";
  const list = peers
    .map((m) => `${m.alias}(${m.boundSession!.id})`)
    .join(" · ");
  return zh
    ? `[Lerche协作: 需联系同区队友请直接调用 agent-hud MCP 的 list_sessions/send_message，勿用浏览器或键鼠 · 队友: ${list}]`
    : `[Lerche Collab: use agent-hud MCP list_sessions/send_message to reach peers (never browser/computer-use) · Peers: ${list}]`;
}

export function buildOutgoingMessage({
  cleanText,
  workspace,
  activeWorktreePath,
  includeContext,
  includeRoster,
  casualMode,
  members,
  recipientClient,
  attachments,
  reviewForAliases,
  zh,
}: {
  cleanText: string;
  workspace: WorkspaceItem | null;
  activeWorktreePath?: string | null;
  includeContext: boolean;
  includeRoster: boolean;
  casualMode: boolean;
  members: readonly ChatMember[];
  recipientClient: string;
  attachments: readonly ChatAttachment[];
  reviewForAliases?: string[];
  zh: boolean;
}): { wireText: string; displayText: string } {
  const prefixLines: string[] = [];

  if (casualMode) {
    prefixLines.push(
      zh
        ? "[闲聊模式: 纯对话交流，不要调用工具、不要读取文件或执行命令，直接简短自然回复]"
        : "[Casual Chat: pure conversation only — do not call tools, read files, or run commands; reply concisely]",
    );
  } else {
    if (workspace && includeContext) {
      const wsPrefix = buildWorkspaceContextPrefix(workspace, activeWorktreePath).trim();
      if (wsPrefix) prefixLines.push(wsPrefix);
    }
    if (includeRoster) {
      const roster = buildTeammateRosterLine(members, recipientClient, zh);
      if (roster) prefixLines.push(roster);
    }
  }

  if (reviewForAliases && reviewForAliases.length > 0) {
    const owners = reviewForAliases.join("、");
    prefixLines.push(
      zh
        ? `[只读复核] 请独立复核下面的任务，仅在本会话汇报风险与建议，不要修改文件、执行写操作或转发任务（主负责方：${owners}）。`
        : `[Read-only Review] Review this task independently and report risks/suggestions here only. Do not edit files or forward (assigned to: ${owners}).`,
    );
  }

  const attBlock = buildAttachmentPromptBlock(attachments, zh);
  const wireParts = [...prefixLines];
  if (attBlock) wireParts.push(attBlock);
  if (cleanText.trim()) wireParts.push(cleanText.trim());

  const wireText = wireParts.join("\n");
  const displayText = cleanText.trim() || (attachments.length > 0 ? (zh ? `发送了 ${attachments.length} 个附件` : `Sent ${attachments.length} attachment(s)`) : "");

  return { wireText, displayText };
}
