import { memo, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, ChevronUp, Code2 } from "lucide-react";
import {
  extractBriefSummary,
  parseNaturalMessage,
  type InlineSegment,
  type NaturalBlock,
} from "./natural-chat";

function renderSegments(segments: InlineSegment[]) {
  return segments.map((seg, i) => {
    switch (seg.kind) {
      case "strong":
        return <strong key={i}>{seg.text}</strong>;
      case "em":
        return <em key={i}>{seg.text}</em>;
      case "term":
        return (
          <span
            key={i}
            className="nl-term"
            title={seg.title}
          >
            {seg.text}
          </span>
        );
      default:
        return <span key={i}>{seg.text}</span>;
    }
  });
}

function renderBlock(block: NaturalBlock, idx: number, zh: boolean) {
  switch (block.kind) {
    case "heading":
      return (
        <div key={idx} className="nl-heading">
          {renderSegments(block.segments)}
        </div>
      );
    case "paragraph":
      return (
        <p key={idx} className="nl-paragraph">
          {renderSegments(block.segments)}
        </p>
      );
    case "quote":
      return (
        <blockquote key={idx} className="nl-quote">
          {renderSegments(block.segments)}
        </blockquote>
      );
    case "list": {
      const Tag = block.ordered ? "ol" : "ul";
      return (
        <Tag key={idx} className="nl-list">
          {block.items.map((item, j) => (
            <li key={j}>{renderSegments(item)}</li>
          ))}
        </Tag>
      );
    }
    case "code": {
      const langMeta = block.lang
        ? zh
          ? `${block.lang} · ${block.lines} 行`
          : `${block.lang} · ${block.lines} lines`
        : zh
          ? `${block.lines} 行`
          : `${block.lines} lines`;
      return (
        <details key={idx} className="nl-code-pill">
          <summary>
            <ChevronRight size={11} className="nl-code-chev" />
            <Code2 size={11} />
            <span>
              {zh
                ? `附带一段代码（${langMeta}）· 点击查看`
                : `Code snippet (${langMeta}) · Click to expand`}
            </span>
          </summary>
          <pre className="nl-code-pre">{block.content}</pre>
        </details>
      );
    }
  }
}

function NaturalMessageBody({
  text,
  zh,
  showRaw = false,
  briefView = false,
}: {
  text: string;
  zh: boolean;
  showRaw?: boolean;
  briefView?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const parsed = useMemo(
    () => (showRaw ? null : parseNaturalMessage(text)),
    [text, showRaw],
  );
  const brief = useMemo(
    () => (briefView && !showRaw ? extractBriefSummary(text, 180, 4) : null),
    [briefView, showRaw, text],
  );

  if (showRaw || !parsed) {
    return <div className="nl-raw">{text}</div>;
  }

  if (parsed.blocks.length === 0) {
    return (
      <div className="nl-body">
        {parsed.workspaceBadge && (
          <span className="nl-ws-badge">{parsed.workspaceBadge}</span>
        )}
        <div className="nl-raw">{text}</div>
      </div>
    );
  }

  if (brief && brief.isTruncated && !expanded) {
    return (
      <div className="nl-body nl-brief-card">
        {parsed.workspaceBadge && (
          <div className="nl-ws-row">
            <span className="nl-ws-badge">{parsed.workspaceBadge}</span>
          </div>
        )}
        <div className="nl-brief-lines">
          {brief.lines.map((line, i) => (
            <p key={i} className="nl-brief-line">
              {line}
            </p>
          ))}
        </div>
        <button
          type="button"
          className="nl-brief-toggle"
          onClick={() => setExpanded(true)}
        >
          <ChevronDown size={12} />
          <span>
            {zh
              ? `展开全文（约 ${brief.totalChars} 字${brief.hasCode ? " · 含代码" : ""}）`
              : `Expand full (${brief.totalChars} chars${brief.hasCode ? " · code" : ""})`}
          </span>
        </button>
      </div>
    );
  }

  return (
    <div className="nl-body">
      {parsed.workspaceBadge && (
        <div className="nl-ws-row">
          <span className="nl-ws-badge">{parsed.workspaceBadge}</span>
        </div>
      )}
      {parsed.blocks.map((block, idx) => renderBlock(block, idx, zh))}
      {brief && brief.isTruncated && expanded && (
        <button
          type="button"
          className="nl-brief-toggle is-collapse"
          onClick={() => setExpanded(false)}
        >
          <ChevronUp size={12} />
          <span>{zh ? "收起为简要版" : "Show brief"}</span>
        </button>
      )}
    </div>
  );
}

export const NaturalMessage = memo(NaturalMessageBody);
