import { Sparkles } from "lucide-react";
import type { SlashCommandItem } from "./chat-attachments";

export function SlashCommandMenu({
  items,
  zh,
  onSelect,
}: {
  items: readonly SlashCommandItem[];
  zh: boolean;
  onSelect: (item: SlashCommandItem) => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className="chat-mention-pop lh-slash-pop" role="menu">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className="lh-slash-item"
          onClick={() => onSelect(item)}
        >
          <Sparkles size={13} className="lh-slash-ico" />
          <span className="lh-slash-cmd">{item.command}</span>
          <span className="lh-slash-desc">
            {zh ? item.labelZh : item.labelEn}
          </span>
        </button>
      ))}
    </div>
  );
}
