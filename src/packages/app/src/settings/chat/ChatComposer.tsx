import {
  AlertTriangle,
  Check,
  Coffee,
  FolderPlus,
  Paperclip,
  Send,
  Sparkles,
  Users,
  X,
  Zap,
} from "lucide-react";
import { Button } from "@agent-hud/ui/components/button";
import { AgentAvatar } from "./AgentAvatar";
import { AttachmentStrip, ImageLightbox } from "./AttachmentStrip";
import { displayName } from "./chat-helpers";
import { DesktopModelPicker } from "./DesktopModelPicker";
import { summarizePlainPreview } from "./natural-chat";
import { assessSessionBloat } from "./session-control-helpers";
import { ComposerSuggestions } from "./ComposerSuggestions";
import { useComposer } from "./useComposer";

export type { ComposerMember } from "./useComposer";

export function ChatComposer(props: Parameters<typeof useComposer>[0]) {
  const ctx = useComposer(props);
  const {
    zh, selectedWorkspace, activeBrowseRoot, allSessions, selectedTargets, reviewTargets,
    autoResetMulti, casualMode, includeContext, includeRoster, draft, attachments, replyTo,
    modelsByClient, loadingModels, sending, binding, quickStartingClient, sendNotice,
    aliases, mascotStyle, customMascots, dismissedBloatIds, preparingHandoff,
    inputRef, onSetBroadcastMode, onToggleBroadcastTarget, onSelectAllTargets,
    onToggleReviewTarget, onClearReviewTargets, onSetAutoResetMulti, onSetCasualMode,
    onSetIncludeContext, onSetIncludeRoster, onDraftChange, onSlashCommand,
    onRemoveAttachment, onPickFiles, onPickFolderAttachment, onCancelReply, onChangeChoice,
    onRefreshModels, onQuickStartClient, onOpenCustomNewSession, onStartHandoff,
    onDismissBloat, onDismissNotice, onSend, reviewMenuOpen, setReviewMenuOpen,
    lightboxItem, setLightboxItem, reviewRef, slashMatches, isFeed, showMultiPanel,
    primaryClient, activeMember, target, boundReachable, allBoundSelected, reviewCandidates,
    activeReviewers, readyPrimaryMembers, totalRecipients, sessionModel, singleMode,
    destKey, lightHint, selection, canSend, handlePaste,
  } = ctx;
  return (
    <div className={`chat-composer ${totalRecipients > 1 ? "is-multi" : ""}`}>
      <ComposerSuggestions ctx={ctx} />
      {/* Slim target status strip (single direct mode vs explicit broadcast panel) */}
      {!showMultiPanel && activeMember ? (
        <div className="lh-composer-head">
          <div className="lh-composer-dest">
            {target ? (
              <>
                <span className="lh-composer-to-label">
                  {zh ? "发往" : "To"} <strong>@{activeMember.alias}</strong>
                </span>
                <span className="lh-composer-session-pill" title={target.title || target.id}>
                  {target.title || target.id.slice(0, 14)}
                </span>
              </>
            ) : activeMember.staleSavedSeatId ? (
              <span className="lh-composer-stale">
                <AlertTriangle size={12} />
                {zh
                  ? `${activeMember.alias} 原绑定会话已离线，请在上方点 ▾ 重选`
                  : `${activeMember.alias} bound session offline — reselect above`}
                <button
                  type="button"
                  className="chat-act-btn is-primary"
                  disabled={Boolean(quickStartingClient) || binding}
                  onClick={() => onQuickStartClient(activeMember.id)}
                >
                  <Zap size={11} />
                  {quickStartingClient === activeMember.id
                    ? zh ? "新开中…" : "Starting…"
                    : zh ? "极速新开" : "Quick New"}
                </button>
              </span>
            ) : (
              <span className="lh-composer-stale">
                {zh ? `尚未绑定 ${activeMember.alias} 会话` : `No ${activeMember.alias} session`}
                <button
                  type="button"
                  className="chat-act-btn is-primary"
                  disabled={Boolean(quickStartingClient) || binding}
                  onClick={() => onQuickStartClient(activeMember.id)}
                >
                  <Zap size={11} />
                  {quickStartingClient === activeMember.id
                    ? zh ? "新开中…" : "Starting…"
                    : zh ? "极速新开" : "Quick New"}
                </button>
                <button
                  type="button"
                  className="chat-act-btn"
                  disabled={binding}
                  onClick={() => onOpenCustomNewSession(activeMember.id)}
                >
                  {zh ? "自定义…" : "Custom…"}
                </button>
              </span>
            )}
          </div>

          <div className="lh-composer-head-acts">
            {selectedWorkspace && activeBrowseRoot && !casualMode && (
              <label className="chat-toggle-label" title={activeBrowseRoot}>
                <input
                  type="checkbox"
                  checked={includeContext}
                  onChange={(e) => onSetIncludeContext(e.target.checked)}
                />
                {zh ? "附路径" : "Path"}
              </label>
            )}
            {!casualMode && boundReachable.length > 1 && (
              <label
                className="chat-toggle-label"
                title={
                  zh
                    ? "附带 1 行本区在线队友通讯录，引导 AI 优先用 Lerche MCP 协作"
                    : "Attach 1-line peer directory for Lerche MCP collaboration"
                }
              >
                <input
                  type="checkbox"
                  checked={includeRoster}
                  onChange={(e) => onSetIncludeRoster(e.target.checked)}
                />
                {zh ? "附队友" : "Peers"}
              </label>
            )}
            {boundReachable.length > 1 && (
              <button
                type="button"
                className="lh-broadcast-toggle"
                onClick={() => onSetBroadcastMode(true)}
                title={zh ? "展开多人同时群发或指定复核人" : "Broadcast or add reviewers"}
              >
                <Users size={12} />
                {zh ? "群发 / 复核" : "Broadcast"}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="lh-broadcast-panel">
          <div className="lh-broadcast-row">
            <span className="lh-broadcast-label">
              <Users size={12} />
              {isFeed
                ? zh ? "选择收件人" : "Recipients"
                : zh ? "群发给" : "Broadcast to"}
            </span>
            {boundReachable.length === 0 ? (
              <span className="lh-broadcast-empty">
                {zh ? "本空间暂无可用席位，请点上方 ＋ 添加" : "No reachable seats yet — click ＋ above"}
              </span>
            ) : (
              <>
                {boundReachable.map((m) => {
                  const checked = selectedTargets.includes(m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      className={`lh-bc-chip ${checked ? "is-checked" : ""}`}
                      onClick={() => onToggleBroadcastTarget(m.id)}
                    >
                      <AgentAvatar
                        source={m.id}
                        size={16}
                        mascotStyle={mascotStyle}
                        customMascots={customMascots}
                      />
                      <span>{m.alias}</span>
                      {checked && <Check size={11} />}
                    </button>
                  );
                })}
                {boundReachable.length > 1 && (
                  <button
                    type="button"
                    className={`lh-bc-chip is-all ${allBoundSelected ? "is-checked" : ""}`}
                    onClick={onSelectAllTargets}
                  >
                    {zh ? `全员 (${boundReachable.length})` : `All (${boundReachable.length})`}
                  </button>
                )}
              </>
            )}

            {reviewCandidates.length > 0 && (
              <div className="lh-review-wrap" ref={reviewRef}>
                <button
                  type="button"
                  className={`lh-review ${activeReviewers.length > 0 ? "is-on" : ""}`}
                  aria-pressed={activeReviewers.length > 0}
                  onClick={() => setReviewMenuOpen((v) => !v)}
                >
                  {activeReviewers.length > 0
                    ? zh
                      ? `复核：${activeReviewers.map((m) => m.alias).join("、")}`
                      : `Rev: ${activeReviewers.map((m) => m.alias).join(", ")}`
                    : zh ? "+ 复核" : "+ Review"}
                </button>
                {reviewMenuOpen && (
                  <div className="lh-review-pop">
                    <div className="lh-review-pop-head">
                      <span>{zh ? "只读复核成员" : "Read-only reviewers"}</span>
                      {activeReviewers.length > 0 && (
                        <button
                          type="button"
                          className="ws-link-btn"
                          onClick={onClearReviewTargets}
                        >
                          {zh ? "清空" : "Clear"}
                        </button>
                      )}
                    </div>
                    {reviewCandidates.map((m) => {
                      const checked = reviewTargets.includes(m.id);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          className={`lh-review-opt ${checked ? "is-checked" : ""}`}
                          onClick={() => onToggleReviewTarget(m.id)}
                        >
                          <AgentAvatar
                            source={m.id}
                            size={16}
                            mascotStyle={mascotStyle}
                            customMascots={customMascots}
                          />
                          <span>{m.alias}</span>
                          {checked && <Check size={12} />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {!isFeed && (
              <button
                type="button"
                className="ws-link-btn lh-bc-exit"
                onClick={() => onSetBroadcastMode(false)}
              >
                {zh ? "回私聊" : "Exit"}
              </button>
            )}
          </div>

          {totalRecipients > 0 && (
            <div className="lh-broadcast-sub">
              <span>
                {zh
                  ? `已选 ${totalRecipients} 位收件人`
                  : `${totalRecipients} recipient(s) selected`}
              </span>
              {!isFeed && (
                <label className="chat-toggle-label">
                  <input
                    type="checkbox"
                    checked={autoResetMulti}
                    onChange={(e) => onSetAutoResetMulti(e.target.checked)}
                  />
                  {zh ? "发后自动回私聊" : "Return to 1:1 after send"}
                </label>
              )}
            </div>
          )}
        </div>
      )}

      {sendNotice && (
        <div role="status" className="lh-note">
          {sendNotice}
          <button
            type="button"
            onClick={onDismissNotice}
            aria-label={zh ? "关闭" : "Dismiss"}
          >
            <X size={12} />
          </button>
        </div>
      )}

      {replyTo && (
        <div className="chat-reply-bar">
          <span>
            {zh ? "引用" : "Replying to"}{" "}
            <strong>{displayName(replyTo.fromClient, aliases, zh)}</strong>:{" "}
            {(replyTo.displayText || replyTo.text
              ? summarizePlainPreview(replyTo.displayText || replyTo.text || "", 80) ||
                (replyTo.displayText || replyTo.text || "").slice(0, 80)
              : "") || replyTo.id}
          </span>
          <button
            type="button"
            className="chat-act-btn"
            onClick={onCancelReply}
            aria-label={zh ? "取消引用" : "Cancel reply"}
          >
            <X size={12} />
          </button>
        </div>
      )}

      <AttachmentStrip
        items={attachments}
        zh={zh}
        casualMode={casualMode}
        onRemove={onRemoveAttachment}
        onPreview={setLightboxItem}
      />

      <div className="chat-input-row">
        <textarea
          ref={inputRef}
          value={draft}
          onChange={(e) => onDraftChange(e.target.value)}
          onPaste={handlePaste}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              if (slashMatches && slashMatches.length === 1) {
                onSlashCommand(slashMatches[0]);
              } else {
                onSend();
              }
            }
          }}
          placeholder={
            readyPrimaryMembers.length > 0
              ? zh
                ? `发给 ${readyPrimaryMembers.map((m) => `@${m.alias}`).join(" ")} · 拖入文件/图片/文件夹 · Ctrl+V 贴图 · / 快捷指令`
                : `Message ${readyPrimaryMembers.map((m) => `@${m.alias}`).join(" ")} · Drop files · Ctrl+V image · / commands`
              : isFeed
                ? zh
                  ? "请先在上方勾选 1 位或多位收件人，或点击顶栏某位成员直接私聊…"
                  : "Pick one or more recipients above, or click an agent tab for 1:1 chat…"
                : zh
                  ? "请先在上方点 ▾ 绑定会话或点「⚡ 极速新开」…"
                  : "Bind a session via ▾ above or click Quick New…"
          }
        />

        <div className="lh-composer-tools">
          <button
            type="button"
            className="lh-tool-icon-btn"
            onClick={onPickFiles}
            title={zh ? "附加文件或图片（也支持拖入或 Ctrl+V 贴图）" : "Attach files or images"}
          >
            <Paperclip size={14} />
          </button>
          <button
            type="button"
            className="lh-tool-icon-btn"
            onClick={onPickFolderAttachment}
            title={zh ? "附加文件夹（自动附顶层清单）" : "Attach folder"}
          >
            <FolderPlus size={14} />
          </button>

          <button
            type="button"
            className={`lh-casual-btn ${casualMode ? "is-on" : ""}`}
            aria-pressed={casualMode}
            onClick={() => onSetCasualMode(!casualMode)}
            title={
              zh
                ? "闲聊省消耗模式：自动优先切轻量模型，约束纯对话不调工具"
                : "Casual light-chat mode: auto-picks light model and asks for concise chat without tools"
            }
          >
            <Coffee size={13} />
            <span>
              {casualMode
                ? lightHint
                  ? zh ? `闲聊 · ${lightHint.label}` : `Casual · ${lightHint.label}`
                  : zh ? "闲聊省消耗中" : "Casual ON"
                : zh ? "闲聊" : "Casual"}
            </span>
          </button>

          {singleMode && (
            <DesktopModelPicker
              key={destKey}
              zh={zh}
              client={primaryClient}
              mode="send"
              row={modelsByClient[primaryClient]}
              recent={sessionModel(target?.id)}
              value={selection}
              onChange={(v) => onChangeChoice(destKey, v)}
              loading={loadingModels}
              refresh={onRefreshModels}
              disabled={!target || binding}
            />
          )}

          {singleMode && target && !dismissedBloatIds[target.id] && (() => {
            const fullTarget = allSessions.find((s) => s.id === target.id);
            const bloat = assessSessionBloat(fullTarget, zh);
            if (!bloat.bloated) return null;
            return (
              <span className="lh-bloat-pill-wrap">
                <button
                  type="button"
                  className="lh-bloat-pill"
                  disabled={preparingHandoff}
                  title={
                    zh
                      ? `会话偏长（${bloat.metricLabel}），点击带摘要开新会话省 Token`
                      : `Long session (${bloat.metricLabel}); click for fresh handoff`
                  }
                  onClick={() =>
                    onStartHandoff(
                      primaryClient,
                      target.id,
                      target.title ?? fullTarget?.title,
                      activeBrowseRoot || target.folder || "",
                    )
                  }
                >
                  <Sparkles size={11} />
                  <span>
                    {preparingHandoff
                      ? zh ? "提取中…" : "Preparing…"
                      : zh ? `${bloat.metricLabel} · 换新` : `${bloat.metricLabel} · Fresh`}
                  </span>
                </button>
                <button
                  type="button"
                  className="lh-bloat-pill-x"
                  onClick={() => onDismissBloat(target.id)}
                  aria-label={zh ? "忽略" : "Dismiss"}
                >
                  <X size={10} />
                </button>
              </span>
            );
          })()}

          <Button
            size="sm"
            className="lh-send"
            aria-label={
              totalRecipients > 1
                ? zh ? `发给 ${totalRecipients} 人` : `Send to ${totalRecipients}`
                : zh ? "发送" : "Send"
            }
            title={
              totalRecipients > 1
                ? zh ? `发送给 ${totalRecipients} 人` : `Send to ${totalRecipients}`
                : zh ? "发送" : "Send"
            }
            onClick={onSend}
            disabled={!canSend}
          >
            <Send size={14} />
            {sending && <span className="lh-sending-dot" />}
          </Button>
        </div>
      </div>

      <ImageLightbox
        item={lightboxItem}
        zh={zh}
        onClose={() => setLightboxItem(null)}
      />
    </div>
  );
}
