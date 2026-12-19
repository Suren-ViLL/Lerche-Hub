import { AgentAvatar } from "./AgentAvatar";
import { SlashCommandMenu } from "./SlashCommandMenu";
import type { useComposer } from "./useComposer";

export function ComposerSuggestions({ ctx }: { ctx: ReturnType<typeof useComposer> }) {
  const { zh, mention, slashMatches, onPickMention, mascotStyle, customMascots, seatDotClass, agLsOn, onSlashCommand } = ctx;
  return (
    <>
      {mention && (
        <div className="chat-mention-pop">
          {mention.matches.map((m) => (
            <button key={m.id} type="button" onClick={() => onPickMention(m)}>
              <AgentAvatar
                source={m.id}
                size={18}
                mascotStyle={mascotStyle}
                customMascots={customMascots}
              />
              <span className={`chat-dot ${seatDotClass(m, agLsOn)}`} />
              <span>@{m.alias}</span>
              {m.hasAlias && (
                <span className="chat-member-base">{m.baseName}</span>
              )}
            </button>
          ))}
        </div>
      )}

      {!mention && slashMatches && (
        <SlashCommandMenu
          items={slashMatches}
          zh={zh}
          onSelect={onSlashCommand}
        />
      )}

    </>
  );
}
