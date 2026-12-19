export type InlineSegment =
  | { kind: "text"; text: string }
  | { kind: "strong"; text: string }
  | { kind: "em"; text: string }
  | { kind: "term"; text: string; title?: string };

export type NaturalBlock =
  | { kind: "heading"; segments: InlineSegment[] }
  | { kind: "paragraph"; segments: InlineSegment[] }
  | { kind: "list"; ordered: boolean; items: InlineSegment[][] }
  | { kind: "quote"; segments: InlineSegment[] }
  | { kind: "code"; lang: string; lines: number; content: string };

export interface ParsedNaturalMessage {
  workspaceBadge: string | null;
  blocks: NaturalBlock[];
}

const LERCHE_HEADER_RE =
  /^\s*\[(?:Lerche Hub|Agent HUD)\s*·[^\]]*\]\s*\n*/i;
const WORKSPACE_PREFIX_RE =
  /^\s*\[(?:当前工作区|工作区|Workspace)\s*:\s*([^\]·\n]+?)(?:\s*·\s*[^\]]*)?\]\s*\n*/i;
const NOTE_PREFIX_RE =
  /^\s*\[工作区备注\s*:[^\]]*\]\s*\n*/i;
const CASUAL_PREFIX_RE =
  /^\s*\[(?:闲聊模式|Casual Chat)\s*:[^\]]*\]\s*\n*/i;
const COLLAB_PREFIX_RE =
  /^\s*\[(?:Lerche协作|Lerche Collab)\s*:[^\]]*\]\s*\n*/i;
const REVIEW_PREFIX_RE =
  /^\s*\[(?:只读复核|Read-only Review)\][^\n]*\n*/i;
const ATTACHMENT_LINE_RE =
  /^\s*\[(?:附件图片|附件文件|附件文件夹|Attached Image|Attached File|Attached Folder)\s*:[^\]]*\]\s*\n?/gim;
const CODEX_DIRECTIVE_RE =
  /^\s*::[a-z][a-z0-9_-]*\{[^\n]*\}\s*$/gim;
const REPLY_FOOTER_RE =
  /\n*\s*(?:做完后用\s+agent-hud\s+的\s+send_message\s+工具[\s\S]*$|Reply with send_message[\s\S]*$)/i;
const METADATA_BLOCK_RE =
  /\n*<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>\s*/gi;
const REQUEST_WRAPPER_RE =
  /^\s*<(?:USER_REQUEST|user_message)>\s*([\s\S]*?)\s*<\/(?:USER_REQUEST|user_message)>\s*$/i;

function basenameOfPath(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^file:\/\/\/+/i, "")
    .replace(/#L\d+(?:-L?\d+)?$/i, "")
    .replace(/[?#].*$/, "");
  let decoded = cleaned;
  try {
    decoded = decodeURIComponent(cleaned);
  } catch {
    // Keep original if percent sequence is malformed
  }
  const parts = decoded.split(/[\\/]+/).filter(Boolean);
  return parts[parts.length - 1] || decoded || raw;
}

function isLongAbsolutePath(text: string): boolean {
  const s = text.trim();
  if (/^file:\/\/\//i.test(s)) return true;
  if (/^[A-Za-z]:[\\/].+[\\/]/.test(s)) return true;
  if (/^\/(?:Users|home|var|etc|opt|tmp|mnt)\/.+\//.test(s)) return true;
  return false;
}

/**
 * Strips Lerche / MCP protocol envelopes and extracts an optional workspace badge
 * without modifying the stored underlying message.
 */
export function stripSystemNoise(rawText: string): {
  workspaceBadge: string | null;
  cleaned: string;
} {
  let s = rawText.replace(/\r\n/g, "\n");
  let workspaceBadge: string | null = null;

  s = s.replace(METADATA_BLOCK_RE, "\n");

  const unwrapped = s.match(REQUEST_WRAPPER_RE);
  if (unwrapped) {
    s = unwrapped[1];
  }

  // Strip leading machine headers (Lerche header, workspace tag, note, casual/collab/review banners)
  for (let i = 0; i < 6; i++) {
    const before = s;
    s = s.replace(LERCHE_HEADER_RE, "");
    const wsMatch = s.match(WORKSPACE_PREFIX_RE);
    if (wsMatch) {
      if (!workspaceBadge) workspaceBadge = basenameOfPath(wsMatch[1].trim());
      s = s.slice(wsMatch[0].length);
    }
    s = s.replace(NOTE_PREFIX_RE, "");
    s = s.replace(CASUAL_PREFIX_RE, "");
    s = s.replace(COLLAB_PREFIX_RE, "");
    s = s.replace(REVIEW_PREFIX_RE, "");
    if (s === before) break;
  }

  s = s.replace(ATTACHMENT_LINE_RE, "");
  s = s.replace(CODEX_DIRECTIVE_RE, "");
  s = s.replace(REPLY_FOOTER_RE, "");
  return { workspaceBadge, cleaned: s.trim() };
}

function normalizeLangLabel(raw: string): string {
  const s = raw.trim().toLowerCase();
  if (!s) return "";
  const map: Record<string, string> = {
    ts: "TypeScript",
    tsx: "TypeScript",
    js: "JavaScript",
    jsx: "JavaScript",
    rs: "Rust",
    rust: "Rust",
    py: "Python",
    python: "Python",
    sh: "命令",
    bash: "命令",
    ps1: "PowerShell",
    powershell: "PowerShell",
    json: "JSON",
    css: "CSS",
    html: "HTML",
    diff: "差异对比",
    sql: "SQL",
    toml: "配置",
    yaml: "配置",
    yml: "配置",
    md: "文档",
    markdown: "文档",
  };
  return map[s] ?? raw.trim().toUpperCase();
}

function pushTextWithPaths(out: InlineSegment[], raw: string): void {
  if (!raw) return;
  // Shorten bare file:/// URLs and Windows/Unix absolute paths (including folders with spaces like "Projects")
  const pathRe =
    /(file:\/\/\/[^\s)\]]+|[A-Za-z]:\\(?:[^<>:"|?*\n\\,，。；;]+\\)+[^\s<>:"|?*\n\\,，。；;)]+|\/(?:Users|home|opt|var|etc)\/(?:[^\s/]+\/)+[^\s,，。；;)]+)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = pathRe.exec(raw)) !== null) {
    if (m.index > last) {
      out.push({ kind: "text", text: raw.slice(last, m.index) });
    }
    const full = m[1];
    out.push({ kind: "term", text: basenameOfPath(full), title: full });
    last = m.index + full.length;
  }
  if (last < raw.length) {
    out.push({ kind: "text", text: raw.slice(last) });
  }
}

/**
 * Parses inline Markdown (`**bold**`, `*italic*`, `` `code` ``, `[label](url)`)
 * into clean natural-language segments with zero raw markup symbols exposed.
 */
export function parseInlineSegments(line: string): InlineSegment[] {
  const out: InlineSegment[] = [];
  const tokenRe =
    /\[([^\]\n]+)\]\(([^)\n]+)\)|\*\*([^*\n]+)\*\*|__([^_\n]+)__|`([^`\n]+)`|\*([^*\n]+)\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(line)) !== null) {
    if (m.index > last) {
      pushTextWithPaths(out, line.slice(last, m.index));
    }
    if (m[1] != null && m[2] != null) {
      const rawLabel = m[1].trim();
      const target = m[2].trim();
      const display = isLongAbsolutePath(rawLabel)
        ? basenameOfPath(rawLabel)
        : rawLabel;
      out.push({ kind: "term", text: display, title: target });
    } else if (m[3] != null || m[4] != null) {
      out.push({ kind: "strong", text: (m[3] ?? m[4]).trim() });
    } else if (m[5] != null) {
      const inner = m[5].trim();
      if (isLongAbsolutePath(inner)) {
        out.push({ kind: "term", text: basenameOfPath(inner), title: inner });
      } else {
        out.push({ kind: "term", text: inner });
      }
    } else if (m[6] != null) {
      out.push({ kind: "em", text: m[6].trim() });
    }
    last = m.index + m[0].length;
  }
  if (last < line.length) {
    pushTextWithPaths(out, line.slice(last));
  }
  return out;
}

function parseProseSection(section: string, blocks: NaturalBlock[]): void {
  const lines = section.split("\n");
  let i = 0;
  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();
    if (!trimmed) {
      i++;
      continue;
    }
    // Skip horizontal divider rules (---, ***, ___)
    if (/^(?:[-*_]\s*){3,}$/.test(trimmed)) {
      i++;
      continue;
    }
    // Collapse raw standalone JSON object/array blocks (>= 4 lines)
    if (
      (trimmed === "{" || trimmed === "[") &&
      i + 3 < lines.length
    ) {
      const closer = trimmed === "{" ? "}" : "]";
      let end = -1;
      for (let j = i + 1; j < Math.min(lines.length, i + 120); j++) {
        if (lines[j].trim() === closer) {
          end = j;
          break;
        }
      }
      if (end >= i + 3) {
        const snippet = lines.slice(i, end + 1).join("\n");
        blocks.push({
          kind: "code",
          lang: "JSON",
          lines: end - i + 1,
          content: snippet,
        });
        i = end + 1;
        continue;
      }
    }
    // Headings (# / ## / ###)
    const headingMatch = trimmed.match(/^#{1,6}\s+(.+)$/);
    if (headingMatch) {
      blocks.push({
        kind: "heading",
        segments: parseInlineSegments(headingMatch[1].trim()),
      });
      i++;
      continue;
    }
    // Blockquotes (> ...)
    if (trimmed.startsWith(">")) {
      const qLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        qLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      const joined = qLines.join("\n").trim();
      if (joined) {
        blocks.push({ kind: "quote", segments: parseInlineSegments(joined) });
      }
      continue;
    }
    // Unordered list (- / * / •)
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: InlineSegment[][] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(parseInlineSegments(lines[i].trim().replace(/^[-*•]\s+/, "")));
        i++;
      }
      blocks.push({ kind: "list", ordered: false, items });
      continue;
    }
    // Ordered list (1. / 2. / 1))
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: InlineSegment[][] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        items.push(parseInlineSegments(lines[i].trim().replace(/^\d+[.)]\s+/, "")));
        i++;
      }
      blocks.push({ kind: "list", ordered: true, items });
      continue;
    }
    // Regular paragraph (merge consecutive plain text lines)
    const pLines: string[] = [];
    while (i < lines.length) {
      const t = lines[i].trim();
      if (
        !t ||
        /^(?:[-*_]\s*){3,}$/.test(t) ||
        /^#{1,6}\s+/.test(t) ||
        t.startsWith(">") ||
        /^[-*•]\s+/.test(t) ||
        /^\d+[.)]\s+/.test(t)
      ) {
        break;
      }
      pLines.push(t);
      i++;
    }
    if (pLines.length > 0) {
      blocks.push({
        kind: "paragraph",
        segments: parseInlineSegments(pLines.join("\n")),
      });
    }
  }
}

/**
 * Converts a raw AI or user message into structured natural-language blocks:
 * clean prose, stripped system headers, shortened file paths, and collapsible
 * code snippets.
 */
export function parseNaturalMessage(rawText: string): ParsedNaturalMessage {
  const { workspaceBadge, cleaned } = stripSystemNoise(rawText);
  const blocks: NaturalBlock[] = [];
  if (!cleaned) {
    return { workspaceBadge, blocks };
  }

  // Split by fenced code blocks (```lang ... ```)
  const fenceRe = /```([^\n`]*)\n([\s\S]*?)```/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = fenceRe.exec(cleaned)) !== null) {
    if (m.index > last) {
      parseProseSection(cleaned.slice(last, m.index), blocks);
    }
    const lang = normalizeLangLabel(m[1]);
    const content = m[2].replace(/\n$/, "");
    const lines = content ? content.split("\n").length : 0;
    blocks.push({ kind: "code", lang, lines, content });
    last = m.index + m[0].length;
  }
  if (last < cleaned.length) {
    parseProseSection(cleaned.slice(last), blocks);
  }

  return { workspaceBadge, blocks };
}

function segmentsToText(segments: InlineSegment[]): string {
  return segments.map((s) => s.text).join("");
}

/**
 * Produces a clean single-line human summary for quoted reply previews.
 */
export function summarizePlainPreview(rawText: string, maxLen = 88): string {
  const parsed = parseNaturalMessage(rawText);
  const parts: string[] = [];
  for (const b of parsed.blocks) {
    if (b.kind === "heading" || b.kind === "paragraph" || b.kind === "quote") {
      const t = segmentsToText(b.segments).replace(/\s+/g, " ").trim();
      if (t) parts.push(t);
    } else if (b.kind === "list") {
      for (const item of b.items) {
        const t = segmentsToText(item).replace(/\s+/g, " ").trim();
        if (t) parts.push(t);
      }
    } else if (b.kind === "code") {
      parts.push("[代码片段]");
    }
    if (parts.join(" ").length >= maxLen) break;
  }
  const joined = parts.join(" ").trim();
  if (!joined) return "";
  return joined.length > maxLen ? `${joined.slice(0, maxLen)}…` : joined;
}

export interface BriefSummary {
  isTruncated: boolean;
  lines: string[];
  totalChars: number;
  hasCode: boolean;
  hiddenCount: number;
}

/**
 * Pure zero-token local summary extractor for the default Brief Card view.
 * Leaves short messages untouched; distills long messages into the first
 * key lines/bullets (skipping fenced code blocks and system noise).
 */
export function extractBriefSummary(
  rawText: string,
  maxChars = 180,
  maxLines = 4,
): BriefSummary {
  const parsed = parseNaturalMessage(rawText);
  const candidates: string[] = [];
  let totalChars = 0;
  let hasCode = false;

  for (const b of parsed.blocks) {
    if (b.kind === "code") {
      hasCode = true;
      totalChars += b.content.length;
      continue;
    }
    if (b.kind === "heading" || b.kind === "paragraph" || b.kind === "quote") {
      const t = segmentsToText(b.segments).replace(/\s+/g, " ").trim();
      if (t) {
        totalChars += t.length;
        candidates.push(t);
      }
    } else if (b.kind === "list") {
      for (const item of b.items) {
        const t = segmentsToText(item).replace(/\s+/g, " ").trim();
        if (t) {
          totalChars += t.length;
          candidates.push(`· ${t}`);
        }
      }
    }
  }

  const isLong =
    candidates.length > maxLines ||
    totalChars > maxChars ||
    (hasCode && totalChars > 60);
  if (!isLong) {
    return {
      isTruncated: false,
      lines: candidates,
      totalChars,
      hasCode,
      hiddenCount: 0,
    };
  }

  const picked: string[] = [];
  let used = 0;
  for (const line of candidates) {
    if (picked.length >= maxLines || used >= maxChars) break;
    const remaining = maxChars - used;
    if (line.length <= remaining) {
      picked.push(line);
      used += line.length;
    } else {
      picked.push(`${line.slice(0, Math.max(24, remaining)).trimEnd()}…`);
      used = maxChars;
      break;
    }
  }
  return {
    isTruncated: true,
    lines: picked,
    totalChars,
    hasCode,
    hiddenCount: Math.max(0, candidates.length - picked.length),
  };
}
