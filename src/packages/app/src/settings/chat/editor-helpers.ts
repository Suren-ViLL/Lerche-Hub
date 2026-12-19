// Pure helpers for Lerche Hub's built-in file viewer, CodeMirror 6 language detection,
// safe Markdown preview rendering, and line-aware @file quotes for AI agents.

export type EditorLanguage =
  | "ts"
  | "tsx"
  | "js"
  | "jsx"
  | "json"
  | "markdown"
  | "css"
  | "html"
  | "python"
  | "rust"
  | "yaml"
  | "plain";

export function detectLanguage(rel: string): EditorLanguage {
  const name = rel.split(/[\\/]/).pop()?.toLowerCase() ?? "";
  if (name === "dockerfile" || name === ".env" || name.startsWith(".env.")) {
    return "plain";
  }
  const dot = name.lastIndexOf(".");
  const ext = dot >= 0 ? name.slice(dot + 1) : "";
  switch (ext) {
    case "ts":
    case "mts":
    case "cts":
      return "ts";
    case "tsx":
      return "tsx";
    case "js":
    case "mjs":
    case "cjs":
      return "js";
    case "jsx":
      return "jsx";
    case "json":
    case "jsonc":
      return "json";
    case "md":
    case "mdx":
    case "markdown":
      return "markdown";
    case "css":
    case "scss":
    case "less":
      return "css";
    case "html":
    case "htm":
    case "xml":
    case "svg":
      return "html";
    case "py":
    case "pyw":
      return "python";
    case "rs":
      return "rust";
    case "yml":
    case "yaml":
      return "yaml";
    default:
      return "plain";
  }
}

export function isMarkdownFile(rel: string): boolean {
  return detectLanguage(rel) === "markdown";
}

export function isHtmlFile(rel: string): boolean {
  return /\.html?$/i.test(rel.trim());
}

export function isSvgFile(rel: string): boolean {
  return /\.svg$/i.test(rel.trim());
}

/** Formats a clean `@rel` or `@rel#L10-L24` reference (with optional trimmed snippet) for AI chat. */
export function buildFileQuote(
  rel: string,
  selection?: { startLine: number; endLine: number; text: string } | null,
): string {
  const cleanRel = rel.replace(/\\/g, "/");
  if (!selection || !selection.text.trim()) {
    return `\`@${cleanRel}\` `;
  }
  const lineTag =
    selection.startLine === selection.endLine
      ? `#L${selection.startLine}`
      : `#L${selection.startLine}-L${selection.endLine}`;
  const snippet = selection.text.trimEnd();
  const capped = snippet.length > 1400 ? `${snippet.slice(0, 1400)}\n…` : snippet;
  const lang = detectLanguage(cleanRel);
  const fence = lang === "plain" ? "" : lang;
  return `\`@${cleanRel}${lineTag}\`\n\`\`\`${fence}\n${capped}\n\`\`\`\n`;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderInline(raw: string): string {
  // Split out inline code spans first so formatting does not touch code content
  const segments = raw.split(/(`[^`\n]+`)/g);
  return segments
    .map((seg) => {
      if (seg.startsWith("`") && seg.endsWith("`") && seg.length >= 2) {
        return `<code>${escapeHtml(seg.slice(1, -1))}</code>`;
      }
      let out = escapeHtml(seg);
      // Safe links [label](https://...)
      out = out.replace(
        /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
        '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>',
      );
      out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
      out = out.replace(/~~([^~]+)~~/g, "<del>$1</del>");
      out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
      return out;
    })
    .join("");
}

/** Lightweight, zero-dependency, XSS-safe Markdown-to-HTML renderer for live preview. */
export function renderMarkdownSafe(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    const fenceMatch = /^```([^\s`]*)\s*$/.exec(line.trim());
    if (fenceMatch) {
      const lang = escapeHtml(fenceMatch[1] ?? "");
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      out.push(
        `<pre class="ws-md-pre"><code${lang ? ` data-lang="${lang}"` : ""}>${escapeHtml(
          codeLines.join("\n"),
        )}</code></pre>`,
      );
      continue;
    }

    // Blank line
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Heading
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      out.push(`<h${level}>${renderInline(heading[2].trim())}</h${level}>`);
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      out.push("<hr />");
      i += 1;
      continue;
    }

    // Blockquote
    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ""));
        i += 1;
      }
      out.push(`<blockquote>${renderInline(quoteLines.join("<br />"))}</blockquote>`);
      continue;
    }

    // Simple GFM table
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])
    ) {
      const parseRow = (r: string) =>
        r
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((cell) => cell.trim());
      const headers = parseRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) {
        rows.push(parseRow(lines[i]));
        i += 1;
      }
      const thead = `<thead><tr>${headers
        .map((h) => `<th>${renderInline(h)}</th>`)
        .join("")}</tr></thead>`;
      const tbody = `<tbody>${rows
        .map(
          (row) =>
            `<tr>${headers
              .map((_, idx) => `<td>${renderInline(row[idx] ?? "")}</td>`)
              .join("")}</tr>`,
        )
        .join("")}</tbody>`;
      out.push(`<div class="ws-md-table-wrap"><table>${thead}${tbody}</table></div>`);
      continue;
    }

    // Unordered / task list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        const rawItem = lines[i].replace(/^\s*[-*+]\s+/, "");
        const task = /^\[([ xX])\]\s+(.+)$/.exec(rawItem);
        if (task) {
          const checked = task[1].toLowerCase() === "x";
          items.push(
            `<li class="ws-md-task"><input type="checkbox" disabled ${
              checked ? "checked" : ""
            } /> <span>${renderInline(task[2])}</span></li>`,
          );
        } else {
          items.push(`<li>${renderInline(rawItem)}</li>`);
        }
        i += 1;
      }
      out.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(`<li>${renderInline(lines[i].replace(/^\s*\d+\.\s+/, ""))}</li>`);
        i += 1;
      }
      out.push(`<ol>${items.join("")}</ol>`);
      continue;
    }

    // Paragraph
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,6}\s|```|\s*>\s?|\s*[-*+]\s+|\s*\d+\.\s+|\s*([-*_])\1{2,}\s*$)/.test(lines[i])
    ) {
      para.push(lines[i]);
      i += 1;
    }
    out.push(`<p>${renderInline(para.join("<br />"))}</p>`);
  }

  return out.join("\n");
}
