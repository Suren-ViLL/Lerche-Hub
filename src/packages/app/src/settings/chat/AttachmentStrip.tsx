import { FileText, Folder, Image as ImageIcon, X } from "lucide-react";
import type { ChatAttachment } from "./chat-attachments";
import { formatBytes } from "./workspace-helpers";

/** Pending attachments strip rendered above the chat composer input. */
export function AttachmentStrip({
  items,
  zh,
  casualMode,
  onRemove,
  onPreview,
}: {
  items: readonly ChatAttachment[];
  zh: boolean;
  casualMode: boolean;
  onRemove: (att: ChatAttachment) => void;
  onPreview: (att: ChatAttachment) => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className="lh-att-strip-wrap">
      <div className="lh-att-strip">
        {items.map((att) => (
          <div
            key={att.path}
            className={`lh-att-chip is-${att.kind}`}
            title={att.path}
          >
            {att.kind === "image" && att.previewDataUrl ? (
              <button
                type="button"
                className="lh-att-thumb-btn"
                onClick={() => onPreview(att)}
                title={zh ? "点击查看大图" : "Click to preview"}
              >
                <img src={att.previewDataUrl} alt={att.name} className="lh-att-thumb" />
              </button>
            ) : (
              <span className="lh-att-icon">
                {att.kind === "folder" ? (
                  <Folder size={14} />
                ) : att.kind === "image" ? (
                  <ImageIcon size={14} />
                ) : (
                  <FileText size={14} />
                )}
              </span>
            )}
            <div className="lh-att-meta">
              <span className="lh-att-name">{att.name}</span>
              <span className="lh-att-sub">
                {att.kind === "folder"
                  ? zh
                    ? `文件夹 · ${att.entries?.length ?? 0}${att.truncated ? "+" : ""} 项`
                    : `Folder · ${att.entries?.length ?? 0}${att.truncated ? "+" : ""}`
                  : formatBytes(att.size)}
              </span>
            </div>
            <button
              type="button"
              className="lh-att-rm"
              aria-label={zh ? "移除附件" : "Remove attachment"}
              onClick={() => onRemove(att)}
            >
              <X size={11} />
            </button>
          </div>
        ))}
      </div>
      {casualMode && (
        <div className="lh-att-casual-note">
          {zh
            ? "提示：当前处于「闲聊省消耗」模式（约束 AI 不调用读文件工具），如需 AI 读取附件内容请关闭闲聊开关。"
            : "Note: Casual mode asks agents not to call file tools. Turn it off if you want them to read attachments."}
        </div>
      )}
    </div>
  );
}

/** Rich attachment cards rendered inside a sent message bubble. */
export function BubbleAttachments({
  items,
  zh,
  onPreview,
  onOpenPath,
}: {
  items: readonly ChatAttachment[];
  zh: boolean;
  onPreview: (att: ChatAttachment) => void;
  onOpenPath?: (path: string, isDir: boolean) => void;
}) {
  if (!items || items.length === 0) return null;
  return (
    <div className="lh-bubble-atts">
      {items.map((att) =>
        att.kind === "image" && att.previewDataUrl ? (
          <button
            key={att.path}
            type="button"
            className="lh-bubble-img-card"
            onClick={() => onPreview(att)}
            title={`${att.name}\n${att.path}`}
          >
            <img src={att.previewDataUrl} alt={att.name} />
            <span>{att.name}</span>
          </button>
        ) : (
          <button
            key={att.path}
            type="button"
            className="lh-bubble-file-card"
            onClick={() => onOpenPath?.(att.path, att.kind === "folder")}
            title={att.path}
          >
            {att.kind === "folder" ? (
              <Folder size={13} />
            ) : att.kind === "image" ? (
              <ImageIcon size={13} />
            ) : (
              <FileText size={13} />
            )}
            <span className="lh-bubble-file-name">{att.name}</span>
            <span className="lh-bubble-file-sub">
              {att.kind === "folder"
                ? zh
                  ? `${att.entries?.length ?? 0}${att.truncated ? "+" : ""} 项`
                  : `${att.entries?.length ?? 0}${att.truncated ? "+" : ""}`
                : formatBytes(att.size)}
            </span>
          </button>
        ),
      )}
    </div>
  );
}

/** Fullscreen modal lightbox for inspecting image attachments. */
export function ImageLightbox({
  item,
  zh,
  onClose,
}: {
  item: ChatAttachment | null;
  zh: boolean;
  onClose: () => void;
}) {
  if (!item || !item.previewDataUrl) return null;
  return (
    <div
      className="ws-modal-backdrop"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div className="lh-lightbox" onClick={(e) => e.stopPropagation()}>
        <div className="lh-lightbox-head">
          <span title={item.path}>{item.name}</span>
          <button
            type="button"
            className="ws-icon-btn"
            onClick={onClose}
            aria-label={zh ? "关闭" : "Close"}
          >
            <X size={15} />
          </button>
        </div>
        <img src={item.previewDataUrl} alt={item.name} className="lh-lightbox-img" />
        <div className="lh-lightbox-path">{item.path}</div>
      </div>
    </div>
  );
}
