import { useMemo, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { FolderOpen, FolderPlus, MessageSquarePlus, Sparkles, X, Zap } from "lucide-react";
import type { WorkspaceItem } from "@agent-hud/protocol";
import { Button } from "@agent-hud/ui/components/button";
import type { MascotStyle } from "@agent-hud/hud/bots/mascots";
import { AgentAvatar } from "./AgentAvatar";
import { displayName, type ChatSessionRow } from "./chat-helpers";
import { inferDefaultParentDir, leafName, normalizePath } from "./workspace-helpers";

const TEAM_CLIENTS = ["antigravity", "deepseek", "codex"] as const;

export interface TeamInitChoice {
  client: string;
  mode: "skip" | "quick_new" | "mount";
  sessionId?: string;
}

export function NewWorkspaceModal({
  zh,
  workspaces,
  chatSessions,
  aliases,
  mascotStyle,
  customMascots,
  onClose,
  onCreate,
}: {
  zh: boolean;
  workspaces: readonly WorkspaceItem[];
  chatSessions: readonly ChatSessionRow[];
  aliases: Record<string, string>;
  mascotStyle: MascotStyle;
  customMascots?: Record<string, string> | null;
  onClose: () => void;
  onCreate: (req: {
    name: string;
    path: string;
    note: string;
    team: TeamInitChoice[];
  }) => Promise<void>;
}) {
  const defaultParent = useMemo(() => inferDefaultParentDir(workspaces), [workspaces]);
  const [name, setName] = useState("");
  const [folderMode, setFolderMode] = useState<"none" | "new_sub" | "existing">("none");
  const [parentDir, setParentDir] = useState(defaultParent);
  const [existingPath, setExistingPath] = useState("");
  const [note, setNote] = useState("");
  const [teamChoice, setTeamChoice] = useState<Record<string, string>>({
    antigravity: "skip",
    deepseek: "skip",
    codex: "skip",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sessionsByClient = useMemo(() => {
    const map: Record<string, ChatSessionRow[]> = {};
    for (const c of TEAM_CLIENTS) {
      map[c] = chatSessions.filter(
        (s) =>
          s.client === c &&
          !(c === "antigravity" && (s.clientId === "antigravity-cli" || s.clientLabel === "Antigravity CLI")),
      );
    }
    return map;
  }, [chatSessions]);

  const pickDir = async (target: "parent" | "existing") => {
    if (!isTauri()) return;
    try {
      const res = await invoke<{ path?: string | null }>("native_workspace", {
        action: "pick_folder",
        params: {
          title:
            target === "parent"
              ? zh
                ? "选择新建项目的父目录"
                : "Choose parent directory"
              : zh
                ? "选择工作区目录"
                : "Choose workspace folder",
          initialDir: target === "parent" ? parentDir || undefined : existingPath || parentDir || undefined,
        },
      });
      if (!res?.path) return;
      const norm = normalizePath(res.path);
      if (target === "parent") {
        setParentDir(norm);
      } else {
        setExistingPath(norm);
        if (!name.trim()) setName(leafName(norm));
      }
    } catch (e) {
      setError(String(e));
    }
  };

  const handleSubmit = async () => {
    const cleanName = name.trim();
    if (!cleanName) {
      setError(zh ? "请先填写工作区或协作空间名称。" : "Please enter a workspace name.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      let finalPath = "";
      if (folderMode === "existing") {
        finalPath = normalizePath(existingPath);
        if (!finalPath) {
          setError(zh ? "请选择或粘贴一个已有文件夹路径。" : "Please pick a folder path.");
          setBusy(false);
          return;
        }
      } else if (folderMode === "new_sub") {
        const base = normalizePath(parentDir);
        if (!base) {
          setError(zh ? "请先选择父目录。" : "Please pick a parent folder.");
          setBusy(false);
          return;
        }
        const created = await invoke<{ path: string }>("native_workspace", {
          action: "create_folder",
          params: { parent: base, name: cleanName },
        });
        finalPath = normalizePath(created.path);
      }

      const team: TeamInitChoice[] = TEAM_CLIENTS.map((client) => {
        const val = teamChoice[client] || "skip";
        if (val === "quick_new") return { client, mode: "quick_new" };
        if (val.startsWith("mount:")) {
          return { client, mode: "mount", sessionId: val.slice(6) };
        }
        return { client, mode: "skip" };
      });

      await onCreate({
        name: cleanName.slice(0, 64),
        path: finalPath,
        note: note.trim().slice(0, 400),
        team,
      });
      onClose();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="ws-modal-backdrop"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="ws-modal-card lh-new-ws-modal">
        <div className="ws-modal-head">
          <div className="ws-modal-title">
            <Sparkles size={14} />
            <strong>{zh ? "新建工作区 / 协作空间" : "New Workspace / Space"}</strong>
          </div>
          <button
            type="button"
            className="ws-icon-btn"
            disabled={busy}
            onClick={onClose}
            aria-label="Close"
          >
            <X size={14} />
          </button>
        </div>

        <div className="ws-modal-body">
          <div className="ws-modal-field">
            <label>{zh ? "空间名称" : "Name"}</label>
            <input
              autoFocus
              className="lh-modal-input"
              value={name}
              maxLength={64}
              placeholder={zh ? "例如：日常讨论、AI写作、某代码项目…" : "e.g. Brainstorm, Writing, MyApp…"}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void handleSubmit();
                }
              }}
            />
          </div>

          <div className="ws-modal-field">
            <label>{zh ? "本地文件夹（可选）" : "Local Folder (Optional)"}</label>
            <div className="lh-ws-mode-row">
              <button
                type="button"
                className={`lh-ws-mode-btn ${folderMode === "none" ? "is-active" : ""}`}
                onClick={() => setFolderMode("none")}
              >
                <MessageSquarePlus size={12} />
                {zh ? "纯协作空间（不绑目录）" : "Pure space (no folder)"}
              </button>
              <button
                type="button"
                className={`lh-ws-mode-btn ${folderMode === "new_sub" ? "is-active" : ""}`}
                onClick={() => setFolderMode("new_sub")}
              >
                <FolderPlus size={12} />
                {zh ? "输名自动建目录" : "Auto-create subfolder"}
              </button>
              <button
                type="button"
                className={`lh-ws-mode-btn ${folderMode === "existing" ? "is-active" : ""}`}
                onClick={() => setFolderMode("existing")}
              >
                <FolderOpen size={12} />
                {zh ? "选已有文件夹" : "Existing folder"}
              </button>
            </div>

            {folderMode === "new_sub" && (
              <div className="lh-path-picker-row">
                <input
                  className="lh-modal-input"
                  value={parentDir}
                  placeholder={zh ? "父目录路径（如 Desktop\\Projects）" : "Parent directory"}
                  onChange={(e) => setParentDir(e.target.value)}
                />
                <button
                  type="button"
                  className="chat-act-btn"
                  onClick={() => void pickDir("parent")}
                >
                  {zh ? "浏览…" : "Browse…"}
                </button>
              </div>
            )}

            {folderMode === "existing" && (
              <div className="lh-path-picker-row">
                <input
                  className="lh-modal-input"
                  value={existingPath}
                  placeholder={zh ? "粘贴文件夹路径或点右侧浏览…" : "Paste path or browse…"}
                  onChange={(e) => {
                    setExistingPath(e.target.value);
                    if (!name.trim()) {
                      const leaf = leafName(e.target.value);
                      if (leaf) setName(leaf);
                    }
                  }}
                />
                <button
                  type="button"
                  className="chat-act-btn"
                  onClick={() => void pickDir("existing")}
                >
                  {zh ? "浏览…" : "Browse…"}
                </button>
              </div>
            )}
          </div>

          <div className="ws-modal-field">
            <label>{zh ? "顺手编入 AI 成员（可选 · 无视原目录）" : "Attach AI Members (Optional)"}</label>
            <div className="lh-team-init-list">
              {TEAM_CLIENTS.map((c) => {
                const list = sessionsByClient[c] ?? [];
                const label = c === "codex" && !aliases[c] ? "Codex · GPT" : displayName(c, aliases, zh);
                return (
                  <div key={c} className="lh-team-init-row">
                    <div className="lh-team-init-who">
                      <AgentAvatar
                        source={c}
                        size={20}
                        mascotStyle={mascotStyle}
                        customMascots={customMascots}
                      />
                      <span>{label}</span>
                    </div>
                    <select
                      className="ws-select"
                      value={teamChoice[c] ?? "skip"}
                      onChange={(e) =>
                        setTeamChoice((prev) => ({ ...prev, [c]: e.target.value }))
                      }
                    >
                      <option value="skip">{zh ? "暂不绑定" : "Skip"}</option>
                      <option value="quick_new">
                        {zh ? "⚡ 极速新开会话并绑定" : "⚡ Instant new session"}
                      </option>
                      {list.length > 0 && (
                        <optgroup label={zh ? "拉入最近已有会话（无视目录）" : "Pull in existing session"}>
                          {list.slice(0, 12).map((s) => (
                            <option key={s.id} value={`mount:${s.id}`}>
                              {s.reachable === false ? "○ " : "● "}
                              {s.title || s.id.slice(0, 16)}
                              {s.folder ? ` · ${leafName(s.folder)}` : ""}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="ws-modal-field">
            <label>{zh ? "简短备注（可选）" : "Note (Optional)"}</label>
            <input
              className="lh-modal-input"
              value={note}
              maxLength={400}
              placeholder={zh ? "例如：论文润色、前端重构…" : "Optional project note…"}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          {error && <div className="chat-error-banner">{error}</div>}
        </div>

        <div className="ws-modal-foot">
          <Button size="sm" variant="outline" disabled={busy} onClick={onClose}>
            {zh ? "取消" : "Cancel"}
          </Button>
          <Button size="sm" variant="default" disabled={busy} onClick={() => void handleSubmit()}>
            <Zap size={12} />
            {busy ? (zh ? "创建中…" : "Creating…") : zh ? "创建并进入" : "Create"}
          </Button>
        </div>
      </div>
    </div>
  );
}
