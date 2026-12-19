import { isTauri } from "@tauri-apps/api/core";
import {
  Archive,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  GitBranch,
  Link2,
  MessageSquareText,
  Plus,
  RotateCcw,
  Star,
  Trash2,
  Unlink,
} from "lucide-react";
import type { Session } from "@agent-hud/protocol";
import { Button } from "@agent-hud/ui/components/button";
import { displayName, folderLabel } from "./chat-helpers";
import { AgentAvatar } from "./AgentAvatar";
import {
  ALL_WORKSPACES_ID,
  INBOX_WORKSPACE_ID,
  formatTokenShort,
  pathStartsWith,
  sessionMatchKind,
} from "./workspace-helpers";
import { SessionTranscriptDrawer } from "./SessionTranscriptDrawer";
import { useSessions } from "./useSessions";
import { WorktreeSection } from "./WorktreeSection";

export function SessionsWorktreeTab(props: Parameters<typeof useSessions>[0]) {
  const ctx = useSessions(props);
  const {
    zh, selectedId, workspace, allWorkspaces, sessions, mounts, aliases, boundSeats,
    mascotStyle, customMascots, action, onMountSession, onUnmountSession,
    onSetWorkspaceSeat, onOpenNewSession, onHandoffSession, onJumpToMessage, filter,
    setFilter, search, setSearch, busyId, notice, setNotice, archivedLoading,
    inspectSessionId, setInspectSessionId, showZeroHistory, setShowZeroHistory,
    inspectedSession, worktreePaths, visibleSessions, visibleArchived, mountableSessions,
    zeroTokenSessions, stratifiedSessions, handleOpen, handleArchive, handleRestore,
    handleDelete, runningCount, extraWorktrees,
  } = ctx;
  return (
    <div className="ws-sessions-tab">
      {notice && (
        <div className={notice.isError ? "chat-error-banner" : "ws-notice-banner"}>
          <span>{notice.text}</span>
          <button
            type="button"
            className="chat-act-btn"
            onClick={() => setNotice(null)}
          >
            {zh ? "知道了" : "OK"}
          </button>
        </div>
      )}

      {/* Sessions controls */}
      <div className="ws-filter-bar">
        <div className="ws-pill-group">
          {(
            [
              ["all", zh ? `全部 (${sessions.length})` : `All (${sessions.length})`],
              ["running", zh ? `运行中 (${runningCount})` : `Live (${runningCount})`],
              [
                "zero",
                zh
                  ? `0-token (${zeroTokenSessions.length})`
                  : `0-tok (${zeroTokenSessions.length})`,
              ],
              ["archived", zh ? "已归档" : "Archived"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`ws-filter-pill ${filter === id ? "is-active" : ""}`}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <input
          type="search"
          className="ws-search-input"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={zh ? "筛选会话标题或目录…" : "Filter sessions…"}
        />

        {filter === "zero" && zeroTokenSessions.length > 0 && (
          <Button
            size="sm"
            variant="outline"
            disabled={busyId === "__batch__"}
            onClick={() =>
              void handleArchive(
                zeroTokenSessions.map((s) => ({ source: s.source, id: s.id })),
              )
            }
          >
            <Archive size={12} />
            {zh
              ? `一键归档 (${zeroTokenSessions.length})`
              : `Archive all (${zeroTokenSessions.length})`}
          </Button>
        )}

        {workspace && onOpenNewSession && isTauri() && (
          <Button
            size="sm"
            variant="default"
            onClick={() => onOpenNewSession(workspace.path)}
          >
            <Plus size={12} /> {zh ? "新建会话" : "New Session"}
          </Button>
        )}

        {workspace && mountableSessions.length > 0 && (
          <select
            className="ws-mount-select"
            value=""
            onChange={(e) => {
              if (e.target.value) onMountSession(workspace.id, e.target.value);
            }}
            title={zh ? "手动把已有会话（如无目录的桌面会话）挂载到当前工作区" : "Mount existing session"}
          >
            <option value="">{zh ? "+ 挂载已有会话…" : "+ Mount session…"}</option>
            {mountableSessions.map((s) => (
              <option key={s.id} value={s.id}>
                [{displayName(s.source, aliases, zh)}] {s.title || s.id.slice(0, 14)}
                {!s.cwd ? (zh ? " (无目录)" : " (no cwd)") : ""}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Session list + optional right transcript drawer */}
      <div className={`ws-sessions-split ${inspectedSession ? "has-drawer" : ""}`}>
      <div className="ws-session-list">
        {filter === "archived" ? (
          archivedLoading ? (
            <div className="ws-sub-empty">{zh ? "正在加载已归档会话…" : "Loading archived…"}</div>
          ) : visibleArchived.length === 0 ? (
            <div className="ws-sub-empty">
              {zh ? "当前范围内没有已归档会话。" : "No archived sessions in this scope."}
            </div>
          ) : (
            visibleArchived.map((s) => (
              <div key={`${s.source}:${s.id}`} className="ws-session-row is-dim">
                <AgentAvatar
                  source={s.source}
                  size={24}
                  mascotStyle={mascotStyle}
                  customMascots={customMascots}
                />
                <div className="ws-session-info">
                  <div className="ws-session-title">
                    <span>{s.title || s.id}</span>
                    <span className="chat-sub-type">
                      {displayName(s.source, aliases, zh)}
                    </span>
                  </div>
                  <div className="ws-session-sub">
                    {s.cwd || (zh ? "无绑定目录" : "No folder")}
                  </div>
                </div>
                <div className="ws-session-acts">
                  {s.restores && (
                    <button
                      type="button"
                      className="chat-act-btn"
                      disabled={busyId === s.id}
                      onClick={() => void handleRestore(s)}
                    >
                      <RotateCcw size={11} /> {zh ? "恢复" : "Restore"}
                    </button>
                  )}
                </div>
              </div>
            ))
          )
        ) : visibleSessions.length === 0 ? (
          <div className="ws-sub-empty">
            {selectedId === INBOX_WORKSPACE_ID
              ? zh
                ? "所有会话都已归类到对应工作区啦。"
                : "Every session is assigned to a workspace."
              : selectedId === ALL_WORKSPACES_ID
                ? zh
                  ? "没有匹配的会话。"
                  : "No matching sessions."
                : zh
                  ? "这个工作区下暂时没有匹配的会话。你可以从右上角「+ 挂载已有会话」把 Antigravity 桌面会话挂进来。"
                  : "No sessions in this workspace yet. Mount an existing session above."}
          </div>
        ) : (
          (() => {
            const renderRow = (s: Session) => {
              const matchKind = workspace
                ? sessionMatchKind(s, workspace, mounts, worktreePaths)
                : null;
              const isRunning = s.state === "running";
              const isWaiting = s.state === "waiting";
              const dotClass = isRunning ? "is-on" : isWaiting ? "is-maybe" : "";
              const inWt = extraWorktrees.find((wt) => pathStartsWith(s.cwd, wt.path));

              const costVal = s.cost ?? s.pricedCost ?? null;
              const costStr =
                typeof costVal === "number" && costVal > 0
                  ? `${s.currency === "CNY" ? "¥" : "$"}${costVal < 0.01 ? "<0.01" : costVal.toFixed(2)}`
                  : null;
              const activeTargetWorkspaces = !workspace
                ? allWorkspaces.filter((w) => !w.archived)
                : [];

              return (
                <div
                  key={s.id}
                  className={`ws-session-row ${inspectSessionId === s.id ? "is-selected" : ""}`}
                  onClick={() =>
                    setInspectSessionId((cur) => (cur === s.id ? null : s.id))
                  }
                >
                  <AgentAvatar
                    source={s.source}
                    size={26}
                    mascotStyle={mascotStyle}
                    customMascots={customMascots}
                  />
                  <div className="ws-session-info">
                    <div className="ws-session-title">
                      <span className={`chat-dot ${dotClass}`} />
                      <span className="ws-session-name" title={s.title || s.id}>
                        {s.title || s.id}
                      </span>
                      <span className="chat-sub-type">
                        {displayName(s.source, aliases, zh)}
                      </span>
                      {matchKind === "mounted" && (
                        <span className="ws-mount-pill">
                          <Link2 size={10} /> {zh ? "已挂载" : "Mounted"}
                        </span>
                      )}
                      {inWt && (
                        <span className="ws-wt-pill">
                          <GitBranch size={10} /> {inWt.branch}
                        </span>
                      )}
                    </div>
                    <div className="ws-session-sub">
                      <span>{formatTokenShort(s.tokens)}</span>
                      {costStr && <span>· ≈ {costStr}</span>}
                      {s.modelName || s.model ? <span>· {s.modelName || s.model}</span> : null}
                      {s.cwd ? (
                        <span title={s.cwd}>· {folderLabel(s.cwd)}</span>
                      ) : (
                        <span>· {zh ? "无目录" : "No folder"}</span>
                      )}
                    </div>
                  </div>

                  <div
                    className="ws-session-acts"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      className={`chat-act-btn ${inspectSessionId === s.id ? "is-primary" : ""}`}
                      title={zh ? "在右侧只读回看此会话的对话记录" : "View conversation"}
                      onClick={() =>
                        setInspectSessionId((cur) => (cur === s.id ? null : s.id))
                      }
                    >
                      <MessageSquareText size={11} /> {zh ? "对话" : "Chat"}
                    </button>
                    {workspace && onSetWorkspaceSeat && (
                      <button
                        type="button"
                        className={`chat-act-btn ${
                          boundSeats?.[s.source] === s.id ? "is-primary" : ""
                        }`}
                        title={
                          boundSeats?.[s.source] === s.id
                            ? zh
                              ? "当前已是本区发消息的主力席位"
                              : "Current workspace seat"
                            : zh
                              ? "设为本工作区发消息的默认席位"
                              : "Set as this workspace's active seat"
                        }
                        onClick={() => onSetWorkspaceSeat(s.source, s.id)}
                      >
                        <Star size={11} />
                        {boundSeats?.[s.source] === s.id
                          ? zh
                            ? "本区席位"
                            : "Seat"
                          : zh
                            ? "设为席位"
                            : "Use"}
                      </button>
                    )}
                    {activeTargetWorkspaces.length > 0 && (
                      <select
                        className="ws-assign-select"
                        value=""
                        title={zh ? "把此会话一键归入某个工作区" : "Assign to workspace"}
                        onChange={(e) => {
                          if (e.target.value) {
                            onMountSession(e.target.value, s.id);
                          }
                        }}
                      >
                        <option value="">{zh ? "归入…" : "Assign…"}</option>
                        {activeTargetWorkspaces.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name}
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      type="button"
                      className="chat-act-btn"
                      title={zh ? "在原客户端打开" : "Open in client"}
                      onClick={() => void handleOpen(s)}
                    >
                      <ExternalLink size={11} /> {zh ? "打开" : "Open"}
                    </button>
                    {workspace && matchKind === "mounted" && (
                      <button
                        type="button"
                        className="chat-act-btn"
                        title={zh ? "取消挂载（不删除会话）" : "Unmount"}
                        onClick={() => onUnmountSession(workspace.id, s.id)}
                      >
                        <Unlink size={11} />
                      </button>
                    )}
                    <button
                      type="button"
                      className="chat-act-btn"
                      disabled={busyId === s.id}
                      title={zh ? "归档会话" : "Archive"}
                      onClick={() =>
                        void handleArchive([{ source: s.source, id: s.id }])
                      }
                    >
                      <Archive size={11} />
                    </button>
                    {isTauri() && (
                      <button
                        type="button"
                        className="chat-act-btn is-danger"
                        disabled={busyId === s.id || isRunning}
                        title={
                          isRunning
                            ? zh
                              ? "运行中不可删除"
                              : "Cannot delete while running"
                            : zh
                              ? "删除会话（日志安全移入回收目录）"
                              : "Delete session (move log to trash)"
                        }
                        onClick={() => void handleDelete(s)}
                      >
                        <Trash2 size={11} />
                      </button>
                    )}
                  </div>
                </div>
              );
            };

            const flatMode = filter !== "all" || Boolean(search.trim());
            if (flatMode) {
              return visibleSessions.map(renderRow);
            }

            const { pinned, active, idleEmpty } = stratifiedSessions;
            return (
              <>
                {pinned.length > 0 && (
                  <div className="lh-session-section">
                    <div className="lh-session-section-head">
                      <Star size={11} />
                      <span>
                        {zh
                          ? `当前本区席位 (${pinned.length})`
                          : `Active Seats (${pinned.length})`}
                      </span>
                    </div>
                    {pinned.map(renderRow)}
                  </div>
                )}

                {active.length > 0 && (
                  <div className="lh-session-section">
                    <div className="lh-session-section-head">
                      <span>
                        {zh
                          ? `最近活跃会话 (${active.length})`
                          : `Recent Active (${active.length})`}
                      </span>
                    </div>
                    {active.map(renderRow)}
                  </div>
                )}

                {idleEmpty.length > 0 && (
                  <div className="lh-session-section">
                    <button
                      type="button"
                      className="lh-session-section-toggle"
                      onClick={() => setShowZeroHistory((v) => !v)}
                    >
                      {showZeroHistory ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                      <span>
                        {zh
                          ? `空会话 / 其他历史 (${idleEmpty.length})`
                          : `Empty / Other History (${idleEmpty.length})`}
                      </span>
                    </button>
                    {showZeroHistory && idleEmpty.map(renderRow)}
                  </div>
                )}
              </>
            );
          })()
        )}
      </div>
      {inspectedSession && (
        <SessionTranscriptDrawer
          zh={zh}
          session={inspectedSession}
          aliases={aliases}
          isBoundSeat={boundSeats?.[inspectedSession.source] === inspectedSession.id}
          mascotStyle={mascotStyle}
          customMascots={customMascots}
          action={action}
          onClose={() => setInspectSessionId(null)}
          onSetSeat={
            workspace && onSetWorkspaceSeat
              ? () => onSetWorkspaceSeat(inspectedSession.source, inspectedSession.id)
              : undefined
          }
          onJumpToMessage={
            onJumpToMessage
              ? () => onJumpToMessage(inspectedSession.source, inspectedSession.id)
              : undefined
          }
          onHandoffNewSession={
            onHandoffSession && isTauri()
              ? (prefetched) => onHandoffSession(inspectedSession, prefetched)
              : undefined
          }
          onOpenNative={() => void handleOpen(inspectedSession)}
        />
      )}
      </div>

      <WorktreeSection ctx={ctx} />
    </div>
  );
}
