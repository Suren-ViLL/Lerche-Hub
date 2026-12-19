import { ArrowDown, CheckCircle2, ChevronDown, ChevronRight, Square } from "lucide-react";
import { AgentAvatar } from "./AgentAvatar";
import { BubbleAttachments, ImageLightbox } from "./AttachmentStrip";
import { baseClientName, displayName, type ChatRecord } from "./chat-helpers";
import { NaturalMessage } from "./NaturalMessage";
import { summarizePlainPreview } from "./natural-chat";
import { useTimeline } from "./useTimeline";
import { formatTime, stateLabel } from "./timeline-labels";

export function ChatTimeline(props: Parameters<typeof useTimeline>[0]) {
  const ctx = useTimeline(props);
  const {
    zh, loading, workspaceName, byId, members, aliases, mascotStyle, customMascots,
    pendingIdSet, activePendingBySession, stoppableIds, previews, sessionStateById, rawView,
    briefView, rawMsgIds, feedCount, onJumpToFeed, highlightId, forwardMenuId, onToggleRawMsg, onSetForwardMenuId,
    onJumpToMessage, onStartReply, onStartForward, onDeleteMsg, onStopSession,
    onClickUserAvatar, onClickAgentAvatar, onOpenAttachmentPath, streamRef, showScrollBtn,
    unreadWhileUp, lightboxItem, setLightboxItem, expandedInitIds, setExpandedInitIds,
    items, scrollToBottom, handleScroll,
  } = ctx;
  return (
    <div className="lh-stream-wrap">
      <div className="chat-stream" ref={streamRef} onScroll={handleScroll}>
        {loading ? (
          <div className="chat-empty">
            {zh ? "正在读取消息记录…" : "Loading messages…"}
          </div>
        ) : items.length === 0 ? (
          <div className="chat-empty lh-empty-card">
            <div className="lh-empty-title">
              {workspaceName ? (zh ? `「${workspaceName}」暂无此频道消息` : "No messages in this channel") : (zh ? "暂无此频道消息" : "No messages in this channel")}
            </div>
            <div className="lh-empty-sub">
              {feedCount > 0 && onJumpToFeed
                ? zh ? `当前空间另有 ${feedCount} 条动态记录，可在「动态」中查看汇总。` : `${feedCount} message(s) exist in the workspace Feed.`
                : zh ? "在下方输入内容、拖入文件或图片即可开始对话。" : "Type below or drop files/images to start chatting."}
            </div>
            {feedCount > 0 && onJumpToFeed && (
              <div className="lh-empty-acts">
                <button type="button" className="chat-act-btn is-primary" onClick={onJumpToFeed}>
                  {zh ? `查看动态 (${feedCount})` : `Open Feed (${feedCount})`}
                </button>
              </div>
            )}
          </div>
        ) : (
          items.map(({ msg, recipients, initPair }) => {
            if (initPair) {
              const targetName = displayName(initPair.prompt.toClient, aliases, zh);
              const expanded = Boolean(expandedInitIds[initPair.prompt.id]);
              const done = Boolean(initPair.reply);
              return (
                <div key={initPair.prompt.id} className="lh-init-collapse">
                  <button
                    type="button"
                    className="lh-init-pill"
                    onClick={() =>
                      setExpandedInitIds((prev) => ({
                        ...prev,
                        [initPair.prompt.id]: !prev[initPair.prompt.id],
                      }))
                    }
                  >
                    {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                    <CheckCircle2 size={12} className={done ? "is-done" : ""} />
                    <span>
                      {done
                        ? zh
                          ? `已初始化 ${targetName} 会话`
                          : `Initialized ${targetName} session`
                        : zh
                          ? `正在初始化 ${targetName} 会话…`
                          : `Initializing ${targetName} session…`}
                    </span>
                    <em className="lh-init-time">
                      {formatTime(initPair.prompt.sentAtMs, zh)}
                    </em>
                  </button>
                  {expanded && (
                    <div className="lh-init-detail">
                      <div>
                        <strong>{zh ? "初始化指令：" : "Init prompt:"}</strong>{" "}
                        {initPair.prompt.displayText || initPair.prompt.text || ""}
                      </div>
                      {initPair.reply && (
                        <div>
                          <strong>{targetName}:</strong>{" "}
                          {initPair.reply.text || ""}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            }

            const isUser = msg.fromClient === "user";
            const isBroadcast = isUser && recipients.length > 1;
            const senderName = displayName(msg.fromClient, aliases, zh);
            const senderBase = baseClientName(msg.fromClient);
            const showSenderBase = !isUser && senderName !== senderBase;
            const receiverNames = recipients
              .filter((r) => r.toClient && r.toClient !== "user")
              .map((r) => displayName(r.toClient, aliases, zh));
            const quoted = msg.replyTo ? byId.get(msg.replyTo) : undefined;
            const pill = !isBroadcast ? stateLabel(msg.state, zh) : null;
            const bodyText =
              rawView || rawMsgIds[msg.id]
                ? msg.text ?? msg.displayText ?? ""
                : msg.displayText || msg.text || "";
            const forwardTargets = members.filter((m) => m.id !== msg.fromClient);

            const isHeadTurn = (r: ChatRecord) =>
              activePendingBySession[r.toSessionId] === r.id;
            const singleWaiting =
              !isBroadcast &&
              isUser &&
              pendingIdSet.has(msg.id) &&
              !byId.has(`a-${msg.id}`);
            const singleRunning =
              singleWaiting &&
              isHeadTurn(msg) &&
              sessionStateById.get(msg.toSessionId) === "running";
            const singleCanStop = singleRunning && stoppableIds.includes(msg.id);

            const activePreviews = isUser
              ? recipients
                  .filter(
                    (r) =>
                      pendingIdSet.has(r.id) &&
                      !byId.has(`a-${r.id}`) &&
                      Boolean(previews[r.id]?.trim()),
                  )
                  .map((r) => ({ rec: r, text: previews[r.id] }))
              : [];

            return (
              <div key={msg.id} className="lh-msg-group">
                <div
                  id={`chat-msg-${msg.id}`}
                  className={`chat-row ${isUser ? "is-user" : ""} ${
                    highlightId === msg.id ? "is-highlight" : ""
                  }`}
                >
                  <button
                    type="button"
                    className="chat-avatar lh-avatar-btn"
                    title={
                      isUser
                        ? zh
                          ? "点击更换我的头像"
                          : "Click to change my avatar"
                        : zh
                          ? `点击 @${senderName}`
                          : `Click to @${senderName}`
                    }
                    onClick={() =>
                      isUser ? onClickUserAvatar() : onClickAgentAvatar(msg.fromClient)
                    }
                  >
                    <AgentAvatar
                      source={isUser ? "user" : msg.fromClient}
                      size={30}
                      mascotStyle={mascotStyle}
                      customMascots={customMascots}
                    />
                  </button>

                  <div className="chat-body-col">
                    <div className="chat-meta">
                      <span className="chat-sender">{senderName}</span>
                      {showSenderBase && (
                        <span className="chat-sub-type">{senderBase}</span>
                      )}
                      {receiverNames.length > 0 && (
                        <span>
                          → {receiverNames.join("、")}
                        </span>
                      )}
                      <span>{formatTime(msg.sentAtMs, zh)}</span>
                      {pill && (
                        <span
                          className={`chat-state-pill ${pill.bad ? "is-bad" : ""}`}
                          title={msg.reason ?? undefined}
                        >
                          {pill.text}
                        </span>
                      )}
                      {singleWaiting && (
                        <span className="ws-waiting-pill">
                          <span className="ws-pulse-dot" />
                          {singleRunning
                            ? zh
                              ? "正在生成…"
                              : "Generating…"
                            : zh
                              ? "等待回复…"
                              : "Waiting…"}
                          {singleCanStop && (
                            <button
                              type="button"
                              className="lh-stop-mini"
                              title={zh ? "停止生成" : "Stop generation"}
                              onClick={() =>
                                onStopSession(msg.toClient, msg.toSessionId, msg.id)
                              }
                            >
                              <Square size={9} fill="currentColor" />
                              {zh ? "停止" : "Stop"}
                            </button>
                          )}
                        </span>
                      )}
                    </div>

                    {isBroadcast && (
                      <div className="lh-batch-badges">
                        {recipients.map((r) => {
                          const name = displayName(r.toClient, aliases, zh);
                          const hasReply = byId.has(`a-${r.id}`);
                          const waiting = r.state!=="uncertain" && pendingIdSet.has(r.id) && !hasReply;
                          const running =
                            waiting &&
                            isHeadTurn(r) &&
                            sessionStateById.get(r.toSessionId) === "running";
                          const failed = r.state === "refused" || r.state === "expired";
                          const uncertain = r.state === "uncertain";
                          const badgeText = hasReply
                            ? zh
                              ? "已回复"
                              : "Replied"
                            : running
                              ? zh
                                ? "生成中"
                                : "Writing"
                              : waiting
                                ? zh
                                  ? "等待中"
                                  : "Waiting"
                                : failed
                                  ? zh
                                    ? "未送达"
                                    : "Failed"
                                  : uncertain
                                    ? zh
                                      ? "待确认"
                                      : "Uncertain"
                                    : zh
                                      ? "已送达"
                                      : "Sent";
                          return (
                            <span
                              key={r.id}
                              className={`lh-batch-pill ${
                                hasReply
                                  ? "is-done"
                                  : failed
                                    ? "is-bad"
                                    : running
                                      ? "is-run"
                                      : ""
                              }`}
                              title={r.reason ?? undefined}
                            >
                              <AgentAvatar
                                source={r.toClient}
                                size={14}
                                mascotStyle={mascotStyle}
                                customMascots={customMascots}
                              />
                              <span>
                                {name}
                                {r.role === "review" ? (zh ? "·复核" : "·Rev") : ""}
                              </span>
                              <em>{badgeText}</em>
                              {running && stoppableIds.includes(r.id) && (
                                <button
                                  type="button"
                                  className="lh-stop-mini"
                                  title={zh ? `停止 ${name}` : `Stop ${name}`}
                                  onClick={() =>
                                    onStopSession(r.toClient, r.toSessionId, r.id)
                                  }
                                >
                                  <Square size={8} fill="currentColor" />
                                </button>
                              )}
                            </span>
                          );
                        })}
                      </div>
                    )}

                    <div className="chat-bubble-wrap">
                      <div className="chat-bubble" data-raw={rawView||!!rawMsgIds[msg.id]}>
                        {(rawView || rawMsgIds[msg.id]) && <div className="lh-raw-label">{zh?"原始消息":"Original message"}</div>}
                        {quoted && (
                          <div
                            className="chat-quote"
                            onClick={() => onJumpToMessage(quoted.id)}
                            title={zh ? "点击定位原消息" : "Jump to original"}
                          >
                            <strong>
                              {displayName(quoted.fromClient, aliases, zh)}:
                            </strong>{" "}
                            {(quoted.displayText || quoted.text
                              ? rawView || rawMsgIds[msg.id]
                                ? (quoted.text || quoted.displayText || "").trim()
                                : summarizePlainPreview(
                                    quoted.displayText || quoted.text || "",
                                    96,
                                  ) || (quoted.displayText || quoted.text || "").trim()
                              : "") ||
                              (zh ? "（历史记录，正文未保存）" : "(No text saved)")}
                          </div>
                        )}
                        {msg.attachments && msg.attachments.length > 0 && (
                          <BubbleAttachments
                            items={msg.attachments}
                            zh={zh}
                            onPreview={setLightboxItem}
                            onOpenPath={onOpenAttachmentPath}
                          />
                        )}
                        {bodyText ? (
                          <NaturalMessage
                            text={bodyText}
                            zh={zh}
                            showRaw={rawView || Boolean(rawMsgIds[msg.id])}
                            briefView={briefView}
                          />
                        ) : !msg.attachments?.length ? (
                          <span className="chat-bubble-empty">
                            {zh
                              ? "（历史记录，正文未保存）"
                              : "(Historical record — text was not stored)"}
                          </span>
                        ) : null}
                      </div>

                      <div
                        className={`chat-actions ${
                          forwardMenuId === msg.id ? "is-open" : ""
                        }`}
                      >
                        <button
                          type="button"
                          className="chat-act-btn"
                          onClick={() => onStartReply(msg)}
                        >
                          {zh ? "引用回复" : "Reply"}
                        </button>

                        {msg.text && !rawView && (
                          <button
                            type="button"
                            className="chat-act-btn"
                            aria-pressed={!!rawMsgIds[msg.id]} onClick={() => onToggleRawMsg(msg.id)}
                          >
                            {rawMsgIds[msg.id]
                              ? zh
                                ? "自然语言"
                                : "Clean"
                              : zh
                                ? "原文"
                                : "Raw"}
                          </button>
                        )}

                        {forwardTargets.length > 0 && (msg.displayText || msg.text) && (
                          <div
                            className="chat-forward-menu"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              className="chat-act-btn"
                              onClick={() =>
                                onSetForwardMenuId(
                                  forwardMenuId === msg.id ? null : msg.id,
                                )
                              }
                            >
                              {zh ? "转交给…" : "Forward…"}
                            </button>
                            {forwardMenuId === msg.id && (
                              <div className="chat-forward-pop">
                                {forwardTargets.map((dest) => (
                                  <button
                                    key={dest.id}
                                    type="button"
                                    onClick={() => onStartForward(msg, dest)}
                                  >
                                    @{dest.alias}
                                    {dest.hasAlias ? ` (${dest.baseName})` : ""}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        <button
                          type="button"
                          className="chat-act-btn is-danger" title={zh?"仅从本地消息记录删除":"Delete local copy only"}
                          onClick={() =>
                            onDeleteMsg(recipients.map((r) => r.id))
                          }
                        >
                          {zh ? "删除" : "Delete"}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Live incremental preview bubbles while agent is actively typing */}
                {activePreviews.map(({ rec, text }) => {
                  const agentName = displayName(rec.toClient, aliases, zh);
                  return (
                    <div key={`live-${rec.id}`} className="chat-row lh-live-preview-row">
                      <div className="chat-avatar">
                        <AgentAvatar
                          source={rec.toClient}
                          size={30}
                          mascotStyle={mascotStyle}
                          customMascots={customMascots}
                        />
                      </div>
                      <div className="chat-body-col">
                        <div className="chat-meta">
                          <span className="chat-sender">{agentName}</span>
                          <span className="ws-waiting-pill">
                            <span className="ws-pulse-dot" />
                            {zh ? "实时回复中…" : "Streaming…"}
                            {stoppableIds.includes(rec.id) && isHeadTurn(rec) && (
                              <button
                                type="button"
                                className="lh-stop-mini"
                                onClick={() =>
                                  onStopSession(rec.toClient, rec.toSessionId, rec.id)
                                }
                              >
                                <Square size={9} fill="currentColor" />
                                {zh ? "停止" : "Stop"}
                              </button>
                            )}
                          </span>
                        </div>
                        <div className="chat-bubble lh-live-bubble">
                          <NaturalMessage text={text} zh={zh} showRaw={rawView} />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })
        )}
      </div>

      {showScrollBtn && (
        <button
          type="button"
          className="lh-scroll-bottom-btn"
          onClick={() => scrollToBottom(true)}
        >
          <ArrowDown size={13} />
          {unreadWhileUp > 0
            ? zh
              ? `${unreadWhileUp} 条新消息`
              : `${unreadWhileUp} new`
            : zh
              ? "回到底部"
              : "Bottom"}
        </button>
      )}

      <ImageLightbox
        item={lightboxItem}
        zh={zh}
        onClose={() => setLightboxItem(null)}
      />
    </div>
  );
}
