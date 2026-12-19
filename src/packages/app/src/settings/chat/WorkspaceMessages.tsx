import { Sparkles } from "lucide-react";
import { buildForwardDraft, displayName } from "./chat-helpers";
import { ChatTimeline } from "./ChatTimeline";
import { ChatComposer } from "./ChatComposer";
import { ChannelBar } from "./ChannelBar";
import type { useChatActions } from "./useChatActions";
import { seatDotClass } from "./chat-avatar-helpers";

export function WorkspaceMessages({ ctx }: { ctx: ReturnType<typeof useChatActions> }) {
  const {
    zh, mascotStyle, customMascots, agLsOn, modelsByClient, loadingModels,
    activePendingBySession, stoppableIds, deleteStatus, setDeleteStatus, previews, loading,
    setNewSessionReq, dismissedBloatIds, setDismissedBloatIds, preparingHandoff,
    quickStartingClient, dropZoneHover, broadcastMode, setBroadcastMode, selectedTargets,
    setSelectedTargets, reviewTargets, setReviewTargets, autoResetMulti, setAutoResetMulti,
    casualMode, setCasualMode, includeContext, setIncludeContext, includeRoster,
    setIncludeRoster, choices, setChoices, sendNotice, setSendNotice, binding, rawView, briefView,
    rawMsgIds, setRawMsgIds, replyTo, setReplyTo, setReplyLockedSession, sending,
    forwardMenuId, setForwardMenuId, highlightId, setHighlightId, inputRef,
    userAvatarInputRef, selectedWsIdRef, activeChannel, savedSeatsForDraft, draftKey, draft,
    attachments, setDraftForKey, setDraft, aliases, allSessions, selectedWorkspace,
    loadModels, members, pendingIdSet, sessionStateById, selectDirect, selectFeed,
    workspaceMessages, visibleMessages, byId, handleSelectSession, handleQuickStartClient,
    handleQuickFillMissing, handleStartHandoff, handleSend, handleStopSession,
    handleSlashCommand, handlePickFiles, handlePickFolderAttachment, handlePasteImage,
    handleRemoveAttachment, handleDeleteMsgs, handleOpenAttachmentPath, activeBrowseRoot,
    handleToggleBroadcastTarget, handleSelectAllTargets, pickMention,
  } = ctx;
  return (
            <div
              className={`lh-messages-pane ${dropZoneHover === "chat" ? "is-dropping" : ""}`}
              data-drop-zone="chat-composer"
            >
              <ChannelBar
                zh={zh}
                selectedWorkspace={selectedWorkspace}
                activeChannel={activeChannel}
                members={members}
                allSessions={allSessions}
                binding={binding}
                quickStartingClient={quickStartingClient}
                agLsOn={agLsOn}
                mascotStyle={mascotStyle}
                customMascots={customMascots}
                seatDotClass={seatDotClass}
                onSelectFeed={selectFeed}
                onSelectDirect={(clientId) => {
                  selectDirect(clientId);
                  inputRef.current?.focus();
                }}
                onSelectSession={(c, sid, mount) =>
                  void handleSelectSession(c, sid, mount)
                }
                onQuickStartClient={(c) => void handleQuickStartClient(c)}
                onQuickFillMissing={() => void handleQuickFillMissing()}
                onOpenCustomNewSession={(c) => {
                  void loadModels();
                  setNewSessionReq({ folder: activeBrowseRoot, client: c });
                }}
              />

              {deleteStatus && <div role="status" className="lh-delete-status">{deleteStatus}
                <button type="button" onClick={()=>setDeleteStatus("")} aria-label={zh?"关闭":"Dismiss"}>×</button>
              </div>}
              <ChatTimeline key={draftKey} stoppableIds={stoppableIds}
                zh={zh}
                loading={loading}
                workspaceName={selectedWorkspace?.name ?? null}
                visibleMessages={visibleMessages}
                byId={byId}
                members={members}
                aliases={aliases}
                mascotStyle={mascotStyle}
                customMascots={customMascots}
                pendingIdSet={pendingIdSet}
                activePendingBySession={activePendingBySession}
                previews={previews}
                sessionStateById={sessionStateById}
                rawView={rawView}
                briefView={briefView}
                rawMsgIds={rawMsgIds}
                feedCount={activeChannel === "feed" ? 0 : workspaceMessages.length}
                onJumpToFeed={selectFeed}
                highlightId={highlightId}
                forwardMenuId={forwardMenuId}
                onToggleRawMsg={(id) =>
                  setRawMsgIds((prev) => ({ ...prev, [id]: !prev[id] }))
                }
                onSetForwardMenuId={setForwardMenuId}
                onJumpToMessage={(id) => {
                  const el = document.getElementById(`chat-msg-${id}`);
                  if (!el) return;
                  el.scrollIntoView({ behavior: "smooth", block: "center" });
                  setHighlightId(id);
                  window.setTimeout(
                    () => setHighlightId((cur) => (cur === id ? null : cur)),
                    1600,
                  );
                }}
                onStartReply={(msg) => {
                  const who =
                    msg.fromClient !== "user"
                      ? msg.fromClient
                      : msg.toClient && msg.toClient !== "user"
                        ? msg.toClient
                        : null;
                  const origSessionId =
                    msg.fromClient !== "user"
                      ? msg.fromSessionId
                      : msg.toSessionId;
                  if (who) {
                    selectDirect(who, { keepReply: true });
                    setReplyLockedSession(
                      origSessionId ? { client: who, sessionId: origSessionId } : null,
                    );
                  } else {
                    setReplyLockedSession(null);
                  }
                  setReplyTo(msg);
                  setForwardMenuId(null);
                  inputRef.current?.focus();
                }}
                onStartForward={(msg, dest) => {
                  const fromName = displayName(msg.fromClient, aliases, zh);
                  const targetKey = JSON.stringify([selectedWsIdRef.current,dest.id,savedSeatsForDraft[dest.id]??null]);
                  const excerpt = buildForwardDraft(msg, fromName);
                  selectDirect(dest.id);
                  // Keep only sanitized excerpt in destination draft (never cross-channel replyTo raw text)
                  // and preserve any existing draft already typed for that channel.
                  setDraftForKey(targetKey, (prev) =>
                    prev.trim() ? `${prev.trimEnd()}\n\n${excerpt}` : excerpt,
                  );
                  setForwardMenuId(null);
                  inputRef.current?.focus();
                }}
                onDeleteMsg={(ids) => void handleDeleteMsgs(ids)}
                onStopSession={(client, sid, mid) =>
                  void handleStopSession(client, sid, mid)
                }
                onClickUserAvatar={() => userAvatarInputRef.current?.click()}
                onClickAgentAvatar={(clientId) => {
                  selectDirect(clientId);
                  inputRef.current?.focus();
                }}
                onOpenAttachmentPath={handleOpenAttachmentPath}
              />

              <ChatComposer
                zh={zh}
                selectedWorkspace={selectedWorkspace}
                activeBrowseRoot={activeBrowseRoot}
                activeChannel={activeChannel}
                broadcastMode={broadcastMode}
                members={members}
                allSessions={allSessions}
                selectedTargets={selectedTargets}
                reviewTargets={reviewTargets}
                autoResetMulti={autoResetMulti}
                casualMode={casualMode}
                includeContext={includeContext}
                includeRoster={includeRoster}
                draft={draft}
                attachments={attachments}
                replyTo={replyTo}
                choices={choices}
                modelsByClient={modelsByClient}
                loadingModels={loadingModels}
                sending={sending}
                binding={binding}
                quickStartingClient={quickStartingClient}
                sendNotice={sendNotice}
                agLsOn={agLsOn}
                aliases={aliases}
                mascotStyle={mascotStyle}
                customMascots={customMascots}
                dismissedBloatIds={dismissedBloatIds}
                preparingHandoff={preparingHandoff}
                inputRef={inputRef}
                seatDotClass={seatDotClass}
                onSetBroadcastMode={(v) => {
                  setBroadcastMode(v);
                  if (v) {
                    // Exiting 1:1 into broadcast drops any single-session reply lock.
                    setReplyTo(null);
                    setReplyLockedSession(null);
                  } else if (activeChannel !== "feed") {
                    setSelectedTargets([activeChannel]);
                    setReviewTargets([]);
                  }
                }}
                onToggleBroadcastTarget={handleToggleBroadcastTarget}
                onSelectAllTargets={handleSelectAllTargets}
                onToggleReviewTarget={(id) =>
                  setReviewTargets((prev) =>
                    prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
                  )
                }
                onClearReviewTargets={() => setReviewTargets([])}
                onSetAutoResetMulti={setAutoResetMulti}
                onSetCasualMode={setCasualMode}
                onSetIncludeContext={setIncludeContext}
                onSetIncludeRoster={setIncludeRoster}
                onDraftChange={setDraft}
                onPickMention={pickMention}
                onSlashCommand={handleSlashCommand}
                onRemoveAttachment={handleRemoveAttachment}
                onPickFiles={() => void handlePickFiles()}
                onPickFolderAttachment={() => void handlePickFolderAttachment()}
                onPasteImage={handlePasteImage}
                onCancelReply={() => {
                  setReplyTo(null);
                  setReplyLockedSession(null);
                }}
                onChangeChoice={(key, val) =>
                  setChoices((prev) => ({ ...prev, [key]: val }))
                }
                onRefreshModels={() => void loadModels()}
                onQuickStartClient={(c) => void handleQuickStartClient(c)}
                onOpenCustomNewSession={(c) => {
                  void loadModels();
                  setNewSessionReq({ folder: activeBrowseRoot, client: c });
                }}
                onStartHandoff={(c, sid, title, folder) =>
                  void handleStartHandoff(c, sid, title, folder ?? activeBrowseRoot)
                }
                onDismissBloat={(sid) =>
                  setDismissedBloatIds((prev) => ({ ...prev, [sid]: true }))
                }
                onDismissNotice={() => setSendNotice("")}
                onSend={() => void handleSend()}
              />

              {dropZoneHover === "chat" && (
                <div className="lh-drop-overlay">
                  <Sparkles size={22} />
                  <span>
                    {zh
                      ? "松开即可添加文件 / 图片 / 文件夹作为附件"
                      : "Drop files, images, or folders to attach"}
                  </span>
                </div>
              )}
            </div>
  );
}
