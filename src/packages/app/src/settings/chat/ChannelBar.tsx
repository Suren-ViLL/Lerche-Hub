import {
  AlertTriangle,
  Check,
  ChevronDown,
  MessageSquare,
  Plus,
  Search,
  Sparkles,
  Zap,
} from "lucide-react";
import { AgentAvatar } from "./AgentAvatar";
import { leafName } from "./workspace-helpers";
import { useChannelMenu } from "./useChannelMenu";
import { shortMemberLabel } from "./useChannelMenu";

export function ChannelBar(props: Parameters<typeof useChannelMenu>[0]) {
  const ctx = useChannelMenu(props);
  const {
    zh, selectedWorkspace, activeChannel, binding, quickStartingClient, agLsOn, mascotStyle,
    customMascots, seatDotClass, onSelectFeed, onSelectDirect, onSelectSession,
    onQuickStartClient, onQuickFillMissing, onOpenCustomNewSession, sessionMenuClient,
    setSessionMenuClient, addMenuOpen, setAddMenuOpen, sessionQuery, setSessionQuery,
    barRef, visibleMembers, hiddenMembers, unboundCoreCount, sessionModel,
    openSessionPicker, filterSessionList, activeMenuMember,
  } = ctx;
  return (
    <div className="lh-channel-bar" ref={barRef} onKeyDown={e=>{if(e.key==="Escape"){setSessionMenuClient(null);setAddMenuOpen(false)}}}>
      <button
        type="button"
        className={`lh-ch-tab ${activeChannel === "feed" ? "is-active" : ""}`}
        onClick={() => {
          setSessionMenuClient(null);
          setAddMenuOpen(false);
          onSelectFeed();
        }}
        title={
          zh
            ? "汇总查看本空间全部消息、群发与 AI 互发动态"
            : "All messages, broadcasts, and agent exchanges in this workspace"
        }
      >
        <MessageSquare size={13} />
        <span>{zh ? "动态" : "Feed"}</span>
      </button>

      <div className="lh-ch-divider" aria-hidden="true" />

      <div className="lh-channel-scroll">
      {visibleMembers.map((m) => {
        const isActive = activeChannel === m.id;
        const isStale = Boolean(m.staleSavedSeatId && !m.boundSession);
        const isUnbound = !m.boundSession;
        const isRunning = m.boundSession?.state === "running";
        return (
          <div
            key={m.id}
            className={`lh-ch-pill ${isActive ? "is-active" : ""} ${
              isStale ? "is-stale" : isUnbound ? "is-unbound" : ""
            }`}
          >
            <button
              type="button"
              className="lh-ch-pill-main"
              onClick={() => {
                setAddMenuOpen(false);
                if (!isActive) {
                  setSessionMenuClient(null);
                  onSelectDirect(m.id);
                } else {
                  openSessionPicker(m.id);
                }
              }}
              title={
                m.boundSession
                  ? `${m.alias} · ${m.boundSession.title || m.boundSession.id}`
                  : isStale
                    ? zh
                      ? `${m.alias} 原绑定会话已失效，请点 ▾ 重选或极速新开`
                      : `${m.alias} bound session offline; pick or quick-start`
                    : zh
                      ? `未绑定 ${m.alias} 会话，点 ▾ 选已有或极速新开`
                      : `No ${m.alias} session bound`
              }
            >
              <AgentAvatar
                source={m.id}
                size={18}
                mascotStyle={mascotStyle}
                customMascots={customMascots}
              />
              <span className="lh-ch-name">{shortMemberLabel(m)}</span>
              {isStale ? (
                <AlertTriangle size={11} className="lh-ch-warn-ico" />
              ) : (
                <span
                  className={`chat-dot ${seatDotClass(m, agLsOn)} ${
                    isRunning ? "is-pulse" : ""
                  }`}
                />
              )}
            </button>
            <button
              type="button"
              className={`lh-ch-caret ${sessionMenuClient === m.id ? "is-open" : ""}`}
              aria-label={zh ? `切换 ${m.alias} 会话` : `Switch ${m.alias} session`}
              title={zh ? `切换 / 新建 ${m.alias} 会话` : `Switch / start ${m.alias} session`}
              onClick={(e) => {
                e.stopPropagation();
                if (!isActive) onSelectDirect(m.id);
                openSessionPicker(m.id);
              }}
            >
              <ChevronDown size={12} />
            </button>
          </div>
        );
      })}

      </div>
      {/* ＋ button for unbound / other agents and quick fill */}
      <div className="lh-ch-add-wrap">
        <button
          type="button"
          className={`lh-ch-add-btn ${addMenuOpen ? "is-open" : ""}`}
          onClick={() => {
            setSessionMenuClient(null);
            setAddMenuOpen((v) => !v);
          }}
          title={
            zh
              ? "添加本空间成员、拉入已有会话或新建会话"
              : "Add agent seat, attach session, or create new"
          }
        >
          <Plus size={13} />
          {visibleMembers.length === 0 && (
            <span>{zh ? "添加成员" : "Add"}</span>
          )}
        </button>

        {addMenuOpen && (
          <div className="lh-ch-pop lh-ch-add-pop">
            <div className="lh-ch-pop-head">
              <span>{zh ? "添加成员到本空间" : "Add agent to space"}</span>
            </div>
            {hiddenMembers.length > 0 ? (
              <div className="lh-ch-add-list">
                {hiddenMembers.map((m) => (
                  <div key={m.id} className="lh-ch-add-row">
                    <button
                      type="button"
                      className="lh-ch-add-pick"
                      onClick={() => {
                        setAddMenuOpen(false);
                        onSelectDirect(m.id);
                        setSessionQuery("");
                        setSessionMenuClient(m.id);
                      }}
                    >
                      <AgentAvatar
                        source={m.id}
                        size={18}
                        mascotStyle={mascotStyle}
                        customMascots={customMascots}
                      />
                      <span>{shortMemberLabel(m)}</span>
                      {m.sessions.length > 0 && (
                        <em>
                          {zh
                            ? `${m.sessions.length} 个已有`
                            : `${m.sessions.length} avail`}
                        </em>
                      )}
                    </button>
                    <button
                      type="button"
                      className="chat-act-btn is-primary"
                      disabled={Boolean(quickStartingClient) || binding}
                      onClick={() => {
                        setAddMenuOpen(false);
                        onSelectDirect(m.id);
                        onQuickStartClient(m.id);
                      }}
                      title={zh ? `极速新开 ${m.alias}` : `Quick-start ${m.alias}`}
                    >
                      <Zap size={11} />
                      {quickStartingClient === m.id
                        ? zh
                          ? "新开中…"
                          : "Starting…"
                        : zh
                          ? "极速新开"
                          : "Quick"}
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="lh-ch-pop-empty">
                {zh ? "主要成员均已在上方频道栏" : "All primary agents are shown above"}
              </div>
            )}

            <div className="lh-ch-pop-foot">
              {selectedWorkspace && unboundCoreCount > 0 && (
                <button
                  type="button"
                  className="chat-act-btn is-primary"
                  disabled={Boolean(quickStartingClient) || binding}
                  onClick={() => {
                    setAddMenuOpen(false);
                    onQuickFillMissing();
                  }}
                >
                  <Zap size={11} />
                  {quickStartingClient === "__all__"
                    ? zh
                      ? "拉起中…"
                      : "Starting…"
                    : zh
                      ? `一键补齐 (${unboundCoreCount})`
                      : `Fill (${unboundCoreCount})`}
                </button>
              )}
              <button
                type="button"
                className="chat-act-btn"
                disabled={binding}
                onClick={() => {
                  setAddMenuOpen(false);
                  onOpenCustomNewSession();
                }}
              >
                <Sparkles size={11} />
                {zh ? "自定义新建…" : "Custom new…"}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Searchable session switcher popover for the clicked member */}
      {activeMenuMember && (
        <div className="lh-ch-pop lh-ch-session-pop">
          <div className="lh-ch-pop-head">
            <span>
              {zh
                ? `选择 ${activeMenuMember.alias} 会话`
                : `Select ${activeMenuMember.alias} session`}
            </span>
          </div>

          {activeMenuMember.staleSavedSeatId && !activeMenuMember.boundSession && (
            <div className="lh-ch-stale-note">
              <AlertTriangle size={12} />
              <span>
                {zh
                  ? "原绑定会话已离线或关闭，请重新选择或新开，不会静默改投。"
                  : "Previously bound session is offline. Pick another or start a new one."}
              </span>
            </div>
          )}

          <div className="lh-ch-search">
            <Search size={12} />
            <input
              type="text"
              value={sessionQuery}
              onChange={(e) => setSessionQuery(e.target.value)}
              placeholder={zh ? "搜索会话标题或目录…" : "Search sessions…"}
              autoFocus
            />
          </div>

          <div className="lh-ch-session-scroll">
            {(() => {
              const localList = filterSessionList(activeMenuMember.inWorkspaceSessions);
              const crossList = selectedWorkspace
                ? filterSessionList(activeMenuMember.crossWorkspaceSessions).slice(0, 16)
                : [];
              if (localList.length === 0 && crossList.length === 0) {
                return (
                  <div className="lh-ch-pop-empty">
                    {zh ? "没有匹配的会话，可直接点下方极速新开" : "No matching sessions"}
                  </div>
                );
              }
              return (
                <>
                  {localList.length > 0 && (
                    <div className="lh-ch-session-group">
                      <div className="lh-ch-group-label">
                        {zh ? "本空间会话" : "In this workspace"}
                      </div>
                      {localList.map((s) => {
                        const selected = activeMenuMember.boundSession?.id === s.id;
                        const unreachable = s.reachable === false;
                        const model = sessionModel(s.id);
                        return (
                          <button
                            key={s.id}
                            type="button"
                            className={`lh-ch-session-opt ${selected ? "is-selected" : ""}`}
                            disabled={unreachable || binding}
                            onClick={() => {
                              setSessionMenuClient(null);
                              onSelectSession(activeMenuMember.id, s.id, false);
                            }}
                          >
                            <span className="lh-ch-session-title">
                              {s.title || s.id}
                            </span>
                            <span className="lh-ch-session-meta">
                              {model ? model : unreachable ? (zh ? "离线" : "Offline") : ""}
                              {selected && <Check size={12} />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {crossList.length > 0 && (
                    <div className="lh-ch-session-group">
                      <div className="lh-ch-group-label">
                        {zh ? "其他最近会话（选中即拉入本空间）" : "Other recent (mount here)"}
                      </div>
                      {crossList.map((s) => {
                        const unreachable = s.reachable === false;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            className="lh-ch-session-opt"
                            disabled={unreachable || binding}
                            onClick={() => {
                              setSessionMenuClient(null);
                              onSelectSession(activeMenuMember.id, s.id, true);
                            }}
                          >
                            <span className="lh-ch-session-title">
                              {s.title || s.id.slice(0, 16)}
                            </span>
                            <span className="lh-ch-session-meta">
                              {s.folder ? leafName(s.folder) : zh ? "无目录" : "No folder"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              );
            })()}
          </div>

          <div className="lh-ch-pop-foot">
            <button
              type="button"
              className="chat-act-btn is-primary"
              disabled={Boolean(quickStartingClient) || binding}
              onClick={() => {
                setSessionMenuClient(null);
                onQuickStartClient(activeMenuMember.id);
              }}
            >
              <Zap size={11} />
              {quickStartingClient === activeMenuMember.id
                ? zh
                  ? "新开中…"
                  : "Starting…"
                : zh
                  ? "极速新开"
                  : "Quick New"}
            </button>
            <button
              type="button"
              className="chat-act-btn"
              disabled={binding}
              onClick={() => {
                setSessionMenuClient(null);
                onOpenCustomNewSession(activeMenuMember.id);
              }}
            >
              {zh ? "自定义新建…" : "Custom…"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
