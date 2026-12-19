import { isTauri } from "@tauri-apps/api/core";
import { FileCode2, FolderOpen, GitBranch, GitMerge, Plus, Send, Terminal, Trash2 } from "lucide-react";
import { Button } from "@agent-hud/ui/components/button";
import type { useSessions } from "./useSessions";

export function WorktreeSection({ ctx }: { ctx: ReturnType<typeof useSessions> }) {
  const {
    zh, workspace, inspect, onOpenNewSession, onOpenFolder, onOpenTerminal,
    onInspectWorktreeFiles, newBranch, setNewBranch, copyEnv, setCopyEnv, wtBusy,
    diffOpenPath, setDiffOpenPath, diffData, setDiffData, mergeMenuPath, setMergeMenuPath,
    handleCreateWorktree, handleLoadDiff, handleMergeWorktree, handleRemoveWorktree,
    extraWorktrees,
  } = ctx;
  return (
    <>
      {/* Git Worktree Section — shown only for Git repo workspaces */}
      {workspace && inspect?.isGit && (
        <div className="ws-wt-section">
          <div className="ws-wt-head">
            <div className="ws-wt-title">
              <GitBranch size={14} />
              <strong>{zh ? "Git Worktree 并行分支" : "Git Worktrees"}</strong>
              {inspect.branch && (
                <span className="chat-sub-type">
                  {zh ? `主分支: ${inspect.branch}` : `Main: ${inspect.branch}`}
                </span>
              )}
            </div>
            <div className="ws-wt-create">
              <input
                value={newBranch}
                onChange={(e) => setNewBranch(e.target.value)}
                placeholder={zh ? "新分支名，如 feat/ui" : "Branch name, e.g. feat/ui"}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void handleCreateWorktree();
                }}
              />
              <label className="chat-toggle-label" title={zh ? "把主目录的 .env 及 .worktreeinclude 同步到新 worktree" : "Copy .env files"}>
                <input
                  type="checkbox"
                  checked={copyEnv}
                  onChange={(e) => setCopyEnv(e.target.checked)}
                />
                {zh ? "同步 .env" : "Sync .env"}
              </label>
              <Button
                size="sm"
                disabled={wtBusy || !newBranch.trim()}
                onClick={() => void handleCreateWorktree()}
              >
                <Plus size={12} /> {zh ? "新建" : "Create"}
              </Button>
            </div>
          </div>

          {extraWorktrees.length === 0 ? (
            <div className="ws-wt-empty">
              {zh
                ? "当前仓库暂无额外 Worktree。新建后会在同级 *-worktrees/ 目录创建隔离副本，方便不同 AI 并行改代码互不打架。"
                : "No extra worktrees yet. Create one to run parallel AI branches cleanly."}
            </div>
          ) : (
            <div className="ws-wt-list">
              {extraWorktrees.map((wt) => (
                <div key={wt.path} className="ws-wt-card">
                  <div className="ws-wt-card-main">
                    <div className="ws-wt-card-top">
                      <GitBranch size={13} />
                      <strong>{wt.branch || "(detached)"}</strong>
                      {wt.head && <span className="chat-sub-type">{wt.head}</span>}
                      {wt.dirtyCount > 0 ? (
                        <span className="ws-dirty-pill">
                          {zh ? `${wt.dirtyCount} 处未提交` : `${wt.dirtyCount} dirty`}
                        </span>
                      ) : (
                        <span className="chat-sub-type">{zh ? "干净" : "Clean"}</span>
                      )}
                    </div>
                    <div className="ws-wt-card-path" title={wt.path}>
                      {wt.path}
                    </div>
                  </div>
                  <div className="ws-wt-card-acts">
                    {onOpenNewSession && isTauri() && (
                      <button
                        type="button"
                        className="chat-act-btn is-primary"
                        onClick={() => onOpenNewSession(wt.path)}
                        title={zh ? "直接在这个 Worktree 目录里新建 AI 会话" : "New session in this worktree"}
                      >
                        <Plus size={11} /> {zh ? "新建会话" : "New"}
                      </button>
                    )}
                    <button
                      type="button"
                      className="chat-act-btn"
                      onClick={() => onInspectWorktreeFiles(wt.path)}
                    >
                      <FileCode2 size={11} /> {zh ? "文件" : "Files"}
                    </button>
                    <button
                      type="button"
                      className="chat-act-btn"
                      onClick={() => onOpenFolder(wt.path)}
                      title={zh ? "资源管理器打开" : "Open folder"}
                    >
                      <FolderOpen size={11} />
                    </button>
                    <button
                      type="button"
                      className="chat-act-btn"
                      onClick={() => onOpenTerminal(wt.path)}
                      title={zh ? "在此打开终端" : "Open terminal"}
                    >
                      <Terminal size={11} />
                    </button>
                    <button
                      type="button"
                      className="chat-act-btn"
                      disabled={wtBusy}
                      onClick={() => void handleLoadDiff(wt, false)}
                    >
                      Diff
                    </button>
                    <button
                      type="button"
                      className="chat-act-btn is-primary"
                      disabled={wtBusy}
                      onClick={() => void handleLoadDiff(wt, true)}
                    >
                      <Send size={11} /> {zh ? "发给 AI 审查" : "AI Review"}
                    </button>
                    <div className="chat-forward-menu">
                      <button
                        type="button"
                        className="chat-act-btn"
                        disabled={wtBusy || !wt.branch}
                        onClick={() =>
                          setMergeMenuPath((cur) => (cur === wt.path ? null : wt.path))
                        }
                      >
                        <GitMerge size={11} /> {zh ? "合并…" : "Merge…"}
                      </button>
                      {mergeMenuPath === wt.path && (
                        <div className="chat-forward-pop">
                          <button
                            type="button"
                            onClick={() => void handleMergeWorktree(wt, false)}
                          >
                            {zh ? "普通合并 (--no-ff)" : "Merge (--no-ff)"}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleMergeWorktree(wt, true)}
                          >
                            {zh ? "压缩合并 (--squash)" : "Squash merge"}
                          </button>
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      className="chat-act-btn is-danger"
                      disabled={wtBusy}
                      onClick={() => void handleRemoveWorktree(wt)}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {diffOpenPath && diffData && (
            <div className="ws-diff-drawer">
              <div className="ws-diff-head">
                <strong>
                  Diff · {diffData.branch} (vs {diffData.base})
                </strong>
                <button
                  type="button"
                  className="chat-act-btn"
                  onClick={() => {
                    setDiffOpenPath(null);
                    setDiffData(null);
                  }}
                >
                  {zh ? "收起" : "Close"}
                </button>
              </div>
              {diffData.status && <pre className="ws-diff-pre">{diffData.status}</pre>}
              {diffData.stat && <pre className="ws-diff-pre">{diffData.stat}</pre>}
              <pre className="ws-diff-pre">
                {diffData.diff || (zh ? "暂无代码差异。" : "No diff.")}
              </pre>
            </div>
          )}
        </div>
      )}
    </>
  );
}
