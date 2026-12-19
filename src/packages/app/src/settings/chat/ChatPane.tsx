import { lazy, Suspense } from "react";
import { AlertTriangle, FolderPlus, Sparkles, X } from "lucide-react";
import { Button } from "@agent-hud/ui/components/button";
import type { SettingsPaneProps } from "../SettingsPrimitives";
import { leafName, makeWorkspaceId, normalizePath, pathKey } from "./workspace-helpers";
import { WorkspaceSidebar, type WorktreeInfo } from "./WorkspaceSidebar";
import { SessionsWorktreeTab } from "./SessionsWorktreeTab";
import { NewSessionModal } from "./NewSessionModal";
import { NewWorkspaceModal } from "./NewWorkspaceModal";
import { MembersTab } from "./MembersTab";
import { seatDotClass } from "./chat-avatar-helpers";
import { useChatState } from "./useChatState";
import { useChatData } from "./useChatData";
import { useWorkspaceChannels } from "./useWorkspaceChannels";
import { useWorkspaceActions } from "./useWorkspaceActions";
import { useSessionActions } from "./useSessionActions";
import { useMessageDelivery } from "./useMessageDelivery";
import { useChatActions } from "./useChatActions";
import { WorkspaceHeader } from "./WorkspaceHeader";
import { WorkspaceMessages } from "./WorkspaceMessages";

import "./chat.css";
import "./workspace-ink.css";

const FilesTab=lazy(()=>import("./FilesTab").then(m=>({default:m.FilesTab})));

export function ChatPane(props: SettingsPaneProps) {
  const chatState = useChatState(props);
  const chatData = useChatData(chatState);
  const workspaceChannels = useWorkspaceChannels(chatData);
  const workspaceActions = useWorkspaceActions(workspaceChannels);
  const sessionActions = useSessionActions(workspaceActions);
  const messageDelivery = useMessageDelivery(sessionActions);
  const ctx = useChatActions(messageDelivery);
  const {
    snapshot, action, zh, mascotStyle, customMascots, agLsOn, save, chatSessions,
    startsByClient, modelsByClient, loadingModels, error, setError, newSessionReq,
    setNewSessionReq, newWorkspaceOpen, setNewWorkspaceOpen, quickStartingClient,
    selectedWsId, setSelectedWsId, activeWorktreePath, setActiveWorktreePath, activeTab,
    setActiveTab, inspectByWs, dismissTriageBanner, setDismissTriageBanner, dropZoneHover,
    setRenamingWs, setEditingNote, selectedTargets, setSendNotice, setBinding,
    forwardMenuId, setForwardMenuId, editingAlias, setEditingAlias, aliasInput,
    setAliasInput, aliasError, setAliasError, inputRef, userAvatarInputRef, setDraft,
    setChannelForWs, aliases, workspaces, mounts, ignoredPaths, localToolsUp,
    agentMessagesOn, allSessions, selectedWorkspace, workspaceHasFolder, refresh,
    loadModels, inspectOne, statsByWs, inboxSessions, scopedSessions, discovered, members,
    selectDirect, saveWorkspaces, addWorkspacePath, handleMountSession,
    handleUnmountSession, bindSeat, handleSelectSession, saveMountsAndSeatsBatch,
    handleQuickStartClient, handleCreateWorkspaceFromModal, handleStartHandoff,
    handleUserAvatarFile, handleResetUserAvatar, commitRename, handleOpenFolder,
    handleOpenTerminal, activeInspect, activeBrowseRoot,
  } = ctx;

  return (
    <div
      className="chat-page"
      onClick={() => forwardMenuId && setForwardMenuId(null)}
    >
      <input
        ref={userAvatarInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        style={{ display: "none" }}
        onChange={(e) => void handleUserAvatarFile(e.target.files?.[0])}
      />

      {ctx.refreshError && <div role="alert" className="chat-error-banner">{ctx.refreshError}</div>}
      {error && <div role="alert" className="chat-error-banner">{error}
        <button type="button" onClick={() => setError(null)} aria-label={zh ? "关闭" : "Dismiss"}>×</button>
      </div>}

      <div className="ws-hub-shell">
        <div className={`lh-sidebar-drop-wrap ${dropZoneHover === "sidebar" ? "is-dropping" : ""}`}>
          <WorkspaceSidebar
            zh={zh}
            workspaces={workspaces}
            selectedId={selectedWsId}
            activeWorktreePath={activeWorktreePath}
            statsByWs={statsByWs}
            inspectByWs={inspectByWs}
            allCount={allSessions.length}
            inboxCount={inboxSessions.length}
            discovered={discovered}
            picking={false}
            onSelect={(id) => {
              setSelectedWsId(id);
              setActiveWorktreePath(null);
              setRenamingWs(false);
              setEditingNote(false);
            }}
            onSelectWorktree={(wsId, wtPath) => {
              setSelectedWsId(wsId);
              setActiveWorktreePath(wtPath);
              setRenamingWs(false);
              setEditingNote(false);
            }}
            onPickAdd={() => setNewWorkspaceOpen(true)}
            onImportFolder={(f) => void addWorkspacePath(f.path)}
            onMergeInto={(f, targetId) => {
              const norm = normalizePath(f.path);
              void saveWorkspaces(
                workspaces.map((w) => {
                  if (w.id !== targetId) return w;
                  const extras = w.extraPaths ?? [];
                  if (extras.some((p) => pathKey(p) === pathKey(norm))) return w;
                  return { ...w, extraPaths: [...extras, norm] };
                }),
              );
            }}
            onIgnoreFolder={(f) => {
              const norm = normalizePath(f.path);
              if (!ignoredPaths.some((p) => pathKey(p) === pathKey(norm))) {
                void save("workspaceIgnoredPaths", [...ignoredPaths, norm]);
              }
            }}
            onImportAllRecommended={async () => {
              const next = [...workspaces];
              for (const folder of discovered.recommended) {
                const norm = normalizePath(folder.path);
                if (next.some((w) => w.path && pathKey(w.path) === pathKey(norm))) continue;
                next.push({
                  id: makeWorkspaceId(norm, next),
                  name: folder.name || leafName(norm) || norm,
                  path: norm,
                  extraPaths: [],
                  note: "",
                  pinned: false,
                  archived: false,
                  createdAtMs: Date.now(),
                });
              }
              await saveWorkspaces(next);
            }}
          />
          {dropZoneHover === "sidebar" && (
            <div className="lh-drop-overlay">
              <FolderPlus size={20} />
              <span>{zh ? "松开添加工作区文件夹" : "Drop folder to add workspace"}</span>
            </div>
          )}
        </div>

        {/* Center column */}
        <div className="chat-main">
          <WorkspaceHeader ctx={ctx} />
          {/* Runtime MCP / agent-to-agent diagnostic banner */}
          {activeTab === "messages" && (!agentMessagesOn || !localToolsUp) && (
            <div className="lh-collab-warn">
              <AlertTriangle size={13} />
              <span>
                {!localToolsUp
                  ? zh
                    ? "本机 MCP 协作通道未监听，AI 之间暂时看不到 send_message 工具。"
                    : "Local MCP bridge is not listening; agents cannot see send_message tools."
                  : zh
                    ? "当前所有智能体的互发消息权限已关闭，AI 无法互相调用 Lerche Hub 协作。"
                    : "Inter-agent messaging is disabled for all agents."}
              </span>
              <button
                type="button"
                className="chat-act-btn is-primary"
                onClick={() => {
                  void save("hudTools", true);
                  void save("agentMessages", true);
                  setSendNotice(
                    zh
                      ? "已尝试开启本地协作通道（如仍未生效请在「智能体」页确认各端开关并重开旧 Codex 会话）。"
                      : "Enabled local tools (check Agents tab if needed).",
                  );
                }}
              >
                {zh ? "一键开启协作通道" : "Enable MCP bridge"}
              </button>
            </div>
          )}

          {/* 1-click historical folder banner */}
          {!selectedWorkspace &&
            !dismissTriageBanner &&
            discovered.recommended.length > 0 && (
              <div className="ws-discover-banner">
                <Sparkles size={14} className="ws-discover-ico" />
                <span>
                  {zh
                    ? `发现 ${discovered.recommended.length} 个尚未收编的历史项目目录`
                    : `Found ${discovered.recommended.length} historical folder(s)`}
                </span>
                <div className="ws-discover-acts">
                  <Button
                    size="xs"
                    onClick={async () => {
                      const next = [...workspaces];
                      for (const folder of discovered.recommended) {
                        const norm = normalizePath(folder.path);
                        if (next.some((w) => w.path && pathKey(w.path) === pathKey(norm))) continue;
                        next.push({
                          id: makeWorkspaceId(norm, next),
                          name: folder.name || leafName(norm) || norm,
                          path: norm,
                          extraPaths: [],
                          note: "",
                          pinned: false,
                          archived: false,
                          createdAtMs: Date.now(),
                        });
                      }
                      await saveWorkspaces(next);
                    }}
                  >
                    {zh ? "一键全部收编" : "Import all"}
                  </Button>
                  <button
                    type="button"
                    className="ws-icon-btn"
                    onClick={() => setDismissTriageBanner(true)}
                    aria-label="Dismiss"
                  >
                    <X size={12} />
                  </button>
                </div>
              </div>
            )}

          {activeTab === "messages" && (
            <WorkspaceMessages ctx={ctx} />
          )}

          {activeTab === "sessions" && (
            <SessionsWorktreeTab
              zh={zh}
              selectedId={selectedWsId}
              workspace={selectedWorkspace}
              allWorkspaces={workspaces}
              inspect={activeInspect}
              sessions={scopedSessions}
              allSessions={allSessions}
              mounts={mounts}
              aliases={aliases}
              boundSeats={Object.fromEntries(
                members
                  .filter((m) => m.boundSession)
                  .map((m) => [m.id, m.boundSession!.id]),
              )}
              mascotStyle={mascotStyle}
              customMascots={customMascots}
              archivedRevision={snapshot.archived?.revision ?? 0}
              action={action}
              onMountSession={(wsId, sId) => void handleMountSession(wsId, sId)}
              onUnmountSession={(wsId, sId) => void handleUnmountSession(wsId, sId)}
              onSetWorkspaceSeat={(client, sId) => void bindSeat(client, sId)}
              onOpenNewSession={(folder, client) => {
                void loadModels();
                setNewSessionReq({ folder, client });
              }}
              onHandoffSession={(session, prefetched) =>
                void handleStartHandoff(
                  session.source,
                  session.id,
                  session.title,
                  session.cwd || activeBrowseRoot,
                  prefetched,
                )
              }
              onJumpToMessage={async (client, sId) => {
                setBinding(true);
                try {
                  await bindSeat(client, sId);
                  selectDirect(client);
                  setActiveTab("messages");
                  window.setTimeout(() => inputRef.current?.focus(), 60);
                } catch (e) {
                  setError(String(e));
                } finally {
                  setBinding(false);
                }
              }}
              onOpenFolder={(p) => void handleOpenFolder(p)}
              onOpenTerminal={(p) => void handleOpenTerminal(p)}
              onInspectWorktreeFiles={(wtPath) => {
                setActiveWorktreePath(wtPath);
                setActiveTab("files");
              }}
              onSendDiffToChat={(
                wt: WorktreeInfo,
                diff: { branch: string; base: string; stat: string; diff: string },
              ) => {
                const excerpt =
                  diff.diff.length > 3200
                    ? `${diff.diff.slice(0, 3200)}\n…(已截断)`
                    : diff.diff;
                setDraft(
                  zh
                    ? `请帮我审查 Worktree 分支 \`${wt.branch}\`（对比 \`${diff.base}\`）的改动：\n\n变更统计：\n${diff.stat || "(无)"}\n\nDiff：\n\`\`\`diff\n${excerpt || "(无差异)"}\n\`\`\``
                    : `Please review worktree branch \`${wt.branch}\` (vs \`${diff.base}\`):\n\n${diff.stat}\n\n\`\`\`diff\n${excerpt}\n\`\`\``,
                );
                setActiveTab("messages");
                window.setTimeout(() => inputRef.current?.focus(), 40);
              }}
              onRefreshInspect={() => {
                if (selectedWorkspace) void inspectOne(selectedWorkspace);
              }}
              onRefreshAll={() => void refresh()}
            />
          )}

          {activeTab === "files" && selectedWorkspace && workspaceHasFolder && (
            <Suspense fallback={<div role="status">{zh?"正在载入编辑器…":"Loading editor…"}</div>}>
            <FilesTab
              zh={zh}
              rootPath={activeBrowseRoot}
              onQuoteFile={(quoteText) => {
                setDraft((prev) => `${prev ? `${prev}\n` : ""}${quoteText}`);
                setActiveTab("messages");
                window.setTimeout(() => inputRef.current?.focus(), 40);
              }}
              onOpenFolder={(p) => void handleOpenFolder(p)}
              onOpenTerminal={(p) => void handleOpenTerminal(p)}
            /></Suspense>
          )}

          {activeTab === "members" && (
            <MembersTab
              zh={zh}
              selectedWorkspace={selectedWorkspace}
              members={members}
              selectedTargets={selectedTargets}
              aliases={aliases}
              mascotStyle={mascotStyle}
              customMascots={customMascots}
              agLsOn={agLsOn}
              editingAlias={editingAlias}
              aliasInput={aliasInput}
              aliasError={aliasError}
              quickStartingClient={quickStartingClient}
              seatDotClass={seatDotClass}
              onSelectSession={(c, sid, mount) =>
                void handleSelectSession(c, sid, mount)
              }
              onQuickStartClient={(c) => void handleQuickStartClient(c)}
              onOpenCustomNewSession={(c) => {
                void loadModels();
                setNewSessionReq({ folder: activeBrowseRoot, client: c });
              }}
              onStartRename={(id, val) => {
                setEditingAlias(id);
                setAliasInput(val);
                setAliasError(null);
              }}
              onAliasInputChange={setAliasInput}
              onCommitRename={(id) => void commitRename(id)}
              onCancelRename={() => {
                setEditingAlias(null);
                setAliasError(null);
              }}
              onUploadUserAvatar={() => userAvatarInputRef.current?.click()}
              onResetUserAvatar={handleResetUserAvatar}
            />
          )}
        </div>
      </div>

      {newSessionReq && (
        <NewSessionModal
          zh={zh}
          workspace={selectedWorkspace}
          targetFolder={newSessionReq.folder}
          initialClient={newSessionReq.client}
          initialPrompt={newSessionReq.initialPrompt}
          aliases={aliases}
          mascotStyle={mascotStyle}
          customMascots={customMascots}
          modelsByClient={modelsByClient}
          startsByClient={startsByClient}
          loadingModels={loadingModels}
          refresh={() => void loadModels()}
          onClose={() => setNewSessionReq(null)}
          onCreatedBatch={async ({ workspaceId, items, bindAsSeat }) => {
            await saveMountsAndSeatsBatch(
              workspaceId,
              items.flatMap((i) =>
                i.sessionId
                  ? [{ client: i.client, sessionId: i.sessionId, bindAsSeat }]
                  : [],
              ),
            );
            if (items[0]) {
              if (workspaceId) {
                setChannelForWs(workspaceId, items[0].client);
              }
              selectDirect(items[0].client);
            }
            setActiveTab("messages");
            await refresh();
          }}
        />
      )}

      {newWorkspaceOpen && (
        <NewWorkspaceModal
          zh={zh}
          workspaces={workspaces}
          chatSessions={chatSessions}
          aliases={aliases}
          mascotStyle={mascotStyle}
          customMascots={customMascots}
          onClose={() => setNewWorkspaceOpen(false)}
          onCreate={handleCreateWorkspaceFromModal}
        />
      )}
    </div>
  );
}
