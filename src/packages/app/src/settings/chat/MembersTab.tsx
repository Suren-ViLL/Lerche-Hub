import { Pencil, RotateCcw, Upload, Zap } from "lucide-react";
import type { WorkspaceItem } from "@agent-hud/protocol";
import type { MascotStyle } from "@agent-hud/hud/bots/mascots";
import { AgentAvatar } from "./AgentAvatar";
import type { ComposerMember } from "./ChatComposer";
import { displayName, type ChatMember } from "./chat-helpers";
import { leafName } from "./workspace-helpers";

export function MembersTab({
  zh,
  selectedWorkspace,
  members,
  selectedTargets,
  aliases,
  mascotStyle,
  customMascots,
  agLsOn,
  editingAlias,
  aliasInput,
  aliasError,
  quickStartingClient,
  seatDotClass,
  onSelectSession,
  onQuickStartClient,
  onOpenCustomNewSession,
  onStartRename,
  onAliasInputChange,
  onCommitRename,
  onCancelRename,
  onUploadUserAvatar,
  onResetUserAvatar,
}: {
  zh: boolean;
  selectedWorkspace: WorkspaceItem | null;
  members: readonly ComposerMember[];
  selectedTargets: readonly string[];
  aliases: Record<string, string>;
  mascotStyle: MascotStyle;
  customMascots?: Record<string, string> | null;
  agLsOn: boolean;
  editingAlias: string | null;
  aliasInput: string;
  aliasError: string | null;
  quickStartingClient: string | null;
  seatDotClass: (member: ChatMember, agLsOn?: boolean) => string;
  onSelectSession: (clientId: string, sessionId: string, needsMount: boolean) => void;
  onQuickStartClient: (clientId: string) => void;
  onOpenCustomNewSession: (clientId: string) => void;
  onStartRename: (id: string, currentVal: string) => void;
  onAliasInputChange: (v: string) => void;
  onCommitRename: (id: string) => void;
  onCancelRename: () => void;
  onUploadUserAvatar: () => void;
  onResetUserAvatar: () => void;
}) {
  const userName = displayName("user", aliases, zh);
  const hasCustomUserAvatar = Boolean(customMascots?.user?.startsWith("data:image/"));

  return (
    <div className="ws-members-tab">
      {/* Section 1: Workspace-scoped seats (unified local + pull-in + quick-start) */}
      <div className="ws-members-section">
        <div className="ws-members-intro">
          <strong>
            {selectedWorkspace
              ? zh
                ? `本空间成员席位 · 「${selectedWorkspace.name}」`
                : `Workspace Seats · "${selectedWorkspace.name}"`
              : zh
                ? "全局默认席位（全部工作区视图）"
                : "Default Global Seats"}
          </strong>
          <span>
            {selectedWorkspace
              ? zh
                ? "可直接选择本空间会话、一键拉入其他任意最近会话（无视目录），或点「⚡ 极速新开」免弹窗秒建。"
                : "Pick a local session, pull in any recent session regardless of folder, or click Quick New."
              : zh
                ? "在「全部工作区」视图发消息时使用的默认会话。"
                : "Default sessions used when messaging from All Workspaces."}
          </span>
        </div>

        <div className="ws-members-grid">
          {members.map((m) => {
            const seatBadge = !selectedWorkspace
              ? null
              : m.boundSession
                ? { text: zh ? "已就位" : "Ready", cls: "is-local" }
                : { text: zh ? "未绑定" : "Unbound", cls: "is-none" };

            return (
              <div
                key={m.id}
                className={`chat-member-card ${
                  selectedTargets.includes(m.id) ? "is-selected" : ""
                }`}
              >
                <div className="chat-member-top">
                  <AgentAvatar
                    source={m.id}
                    size={30}
                    mascotStyle={mascotStyle}
                    customMascots={customMascots}
                  />
                  <div className="chat-member-name-wrap">
                    <div className="chat-member-name">{m.alias}</div>
                    {m.hasAlias && (
                      <div className="chat-member-base">{m.baseName}</div>
                    )}
                  </div>
                  {seatBadge && (
                    <span className={`ws-seat-badge ${seatBadge.cls}`}>
                      {seatBadge.text}
                    </span>
                  )}
                  <span
                    className={`chat-dot ${seatDotClass(m, agLsOn)}`}
                    title={m.boundSession?.reason ?? undefined}
                  />
                </div>

                <div className="chat-member-seat">
                  <select
                    aria-label={`${m.alias} session`}
                    value={m.boundSession?.id ?? ""}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (!raw) return;
                      if (raw.startsWith("mount:")) {
                        onSelectSession(m.id, raw.slice(6), true);
                      } else {
                        onSelectSession(m.id, raw, false);
                      }
                    }}
                  >
                    <option value="">
                      {zh ? "— 选择会话或下方极速新开 —" : "— Select or Quick New —"}
                    </option>
                    {m.inWorkspaceSessions.length > 0 && (
                      <optgroup label={zh ? "本空间会话" : "In this space"}>
                        {m.inWorkspaceSessions.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.reachable === true
                              ? "● "
                              : s.reachable === null
                                ? "◐ "
                                : "○ "}
                            {s.title || s.id.slice(0, 14)}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {selectedWorkspace && m.crossWorkspaceSessions.length > 0 && (
                      <optgroup
                        label={
                          zh
                            ? "其他最近会话（选中即拉入本空间）"
                            : "Other recent sessions (pull into space)"
                        }
                      >
                        {m.crossWorkspaceSessions.slice(0, 14).map((s) => (
                          <option key={s.id} value={`mount:${s.id}`}>
                            {s.reachable === true
                              ? "● "
                              : s.reachable === null
                                ? "◐ "
                                : "○ "}
                            {s.title || s.id.slice(0, 14)}
                            {s.folder
                              ? ` · ${leafName(s.folder)}`
                              : zh
                                ? " · 无目录"
                                : " · no cwd"}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>

                <div className="chat-member-hint-row">
                  <button
                    type="button"
                    className="chat-act-btn is-primary"
                    disabled={Boolean(quickStartingClient)}
                    onClick={() => onQuickStartClient(m.id)}
                  >
                    <Zap size={11} />
                    {quickStartingClient === m.id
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
                    onClick={() => onOpenCustomNewSession(m.id)}
                  >
                    {zh ? "自定义新建…" : "Custom…"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Section 2: My Avatar & Global Aliases */}
      <div className="ws-members-section">
        <div className="ws-members-intro">
          <strong>
            {zh ? "我的头像与全局成员简称" : "My Avatar & Global Aliases"}
          </strong>
          <span>
            {zh
              ? "自定义你的聊天头像与昵称，或给各 AI 设全局简称（留空恢复原名）。"
              : "Customize your own avatar/nickname and short names for agents."}
          </span>
        </div>

        <div className="ws-alias-grid">
          {/* User row */}
          <div className="ws-alias-row lh-user-profile-row">
            <AgentAvatar
              source="user"
              size={28}
              mascotStyle={mascotStyle}
              customMascots={customMascots}
            />
            <div className="chat-member-name-wrap">
              {editingAlias === "user" ? (
                <div className="chat-rename-row">
                  <input
                    autoFocus
                    value={aliasInput}
                    maxLength={16}
                    placeholder={zh ? "我" : "Me"}
                    onChange={(e) => onAliasInputChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") onCommitRename("user");
                      if (e.key === "Escape") onCancelRename();
                    }}
                  />
                  <button
                    type="button"
                    className="chat-act-btn is-primary"
                    onClick={() => onCommitRename("user")}
                  >
                    {zh ? "保存" : "Save"}
                  </button>
                </div>
              ) : (
                <div className="ws-alias-labels">
                  <span className="chat-member-name">{userName}</span>
                  <span className="chat-member-base">
                    {zh ? "（我）" : "(Me)"}
                  </span>
                </div>
              )}
              {editingAlias === "user" && aliasError && (
                <div
                  className="chat-member-hint"
                  style={{ color: "var(--destructive)" }}
                >
                  {aliasError}
                </div>
              )}
            </div>
            <div className="lh-user-profile-acts">
              <button
                type="button"
                className="chat-act-btn"
                onClick={onUploadUserAvatar}
              >
                <Upload size={11} /> {zh ? "换头像" : "Avatar"}
              </button>
              {hasCustomUserAvatar && (
                <button
                  type="button"
                  className="chat-act-btn"
                  onClick={onResetUserAvatar}
                  title={zh ? "恢复内置头像" : "Reset avatar"}
                >
                  <RotateCcw size={11} />
                </button>
              )}
              {editingAlias !== "user" && (
                <button
                  type="button"
                  className="chat-act-btn"
                  onClick={() => onStartRename("user", aliases.user ?? "")}
                >
                  <Pencil size={11} /> {zh ? "改名" : "Rename"}
                </button>
              )}
            </div>
          </div>

          {members.map((m) => {
            const editing = editingAlias === m.id;
            return (
              <div key={`alias-${m.id}`} className="ws-alias-row">
                <AgentAvatar
                  source={m.id}
                  size={24}
                  mascotStyle={mascotStyle}
                  customMascots={customMascots}
                />
                <div className="chat-member-name-wrap">
                  {editing ? (
                    <div className="chat-rename-row">
                      <input
                        autoFocus
                        value={aliasInput}
                        maxLength={16}
                        placeholder={m.baseName}
                        onChange={(e) => onAliasInputChange(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") onCommitRename(m.id);
                          if (e.key === "Escape") onCancelRename();
                        }}
                      />
                      <button
                        type="button"
                        className="chat-act-btn is-primary"
                        onClick={() => onCommitRename(m.id)}
                      >
                        {zh ? "保存" : "Save"}
                      </button>
                    </div>
                  ) : (
                    <div className="ws-alias-labels">
                      <span className="chat-member-name">{m.alias}</span>
                      {m.hasAlias && (
                        <span className="chat-member-base">({m.baseName})</span>
                      )}
                    </div>
                  )}
                  {editing && aliasError && (
                    <div
                      className="chat-member-hint"
                      style={{ color: "var(--destructive)" }}
                    >
                      {aliasError}
                    </div>
                  )}
                </div>
                {!editing && (
                  <button
                    type="button"
                    className="chat-act-btn"
                    onClick={() => onStartRename(m.id, aliases[m.id] ?? "")}
                  >
                    <Pencil size={11} /> {zh ? "改名" : "Rename"}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
