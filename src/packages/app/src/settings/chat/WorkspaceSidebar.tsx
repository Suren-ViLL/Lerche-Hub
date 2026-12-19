import { useState } from "react";
import {
  Archive,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderPlus,
  GitBranch,
  Inbox,
  Layers,
  MessageSquare,
  Pin,
  Sparkles,
  X,
} from "lucide-react";
import type { WorkspaceItem } from "@agent-hud/protocol";
import { Button } from "@agent-hud/ui/components/button";
import {
  ALL_WORKSPACES_ID,
  INBOX_WORKSPACE_ID,
  type DiscoveredFolder,
} from "./workspace-helpers";

export interface WorktreeInfo {
  path: string;
  branch: string;
  head: string;
  isMain: boolean;
  dirtyCount: number;
}

export interface WorkspaceInspect {
  exists: boolean;
  path: string;
  isGit: boolean;
  repoRoot?: string | null;
  branch?: string | null;
  worktrees?: WorktreeInfo[];
}

export interface WorkspaceStats {
  total: number;
  running: number;
  reachable: number;
}

export function WorkspaceSidebar({
  zh,
  workspaces,
  selectedId,
  activeWorktreePath,
  statsByWs,
  inspectByWs,
  allCount,
  inboxCount,
  discovered,
  picking,
  onSelect,
  onSelectWorktree,
  onPickAdd,
  onImportFolder,
  onMergeInto,
  onIgnoreFolder,
  onImportAllRecommended,
}: {
  zh: boolean;
  workspaces: WorkspaceItem[];
  selectedId: string;
  activeWorktreePath: string | null;
  statsByWs: Record<string, WorkspaceStats>;
  inspectByWs: Record<string, WorkspaceInspect>;
  allCount: number;
  inboxCount: number;
  discovered: { recommended: DiscoveredFolder[]; systemJunk: DiscoveredFolder[] };
  picking: boolean;
  onSelect: (id: string) => void;
  onSelectWorktree: (wsId: string, wtPath: string | null) => void;
  onPickAdd: () => void;
  onImportFolder: (folder: DiscoveredFolder) => void;
  onMergeInto: (folder: DiscoveredFolder, targetWsId: string) => void;
  onIgnoreFolder: (folder: DiscoveredFolder) => void;
  onImportAllRecommended: () => void;
}) {
  const [showArchived, setShowArchived] = useState(false);
  const [showTriage, setShowTriage] = useState(false);
  const [showJunk, setShowJunk] = useState(false);
  const [expandedWt, setExpandedWt] = useState<Record<string, boolean>>({});
  const [mergeTarget, setMergeTarget] = useState<Record<string, string>>({});

  const activeList = workspaces
    .filter((w) => !w.archived)
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
  const archivedList = workspaces.filter((w) => w.archived);
  const recCount = discovered.recommended.length;

  return (
    <>
      <aside className="ws-sidebar" data-drop-zone="workspace-sidebar">
        <div className="ws-sidebar-head">
          <span>{zh ? "工作区" : "Workspaces"}</span>
          <div className="ws-sidebar-head-actions">
            <button
              type="button"
              className={`ws-icon-btn ${recCount > 0 ? "is-accent" : ""}`}
              title={
                zh
                  ? `盘点历史文件夹 (${recCount} 个待收编)`
                  : `Discover folders (${recCount})`
              }
              onClick={() => setShowTriage(true)}
            >
              <Sparkles size={13} />
              {recCount > 0 && <span className="ws-badge-mini">{recCount}</span>}
            </button>
            <button
              type="button"
              className="ws-icon-btn"
              disabled={picking}
              title={zh ? "新建工作区 / 协作空间（也可直接拖文件夹到此栏）" : "New workspace / space (or drop folder here)"}
              onClick={onPickAdd}
            >
              <FolderPlus size={14} />
            </button>
          </div>
        </div>

        <div className="ws-sidebar-list">
          <button
            type="button"
            className={`ws-item ${selectedId === ALL_WORKSPACES_ID ? "is-active" : ""}`}
            onClick={() => onSelect(ALL_WORKSPACES_ID)}
          >
            <Layers size={14} className="ws-item-icon" />
            <span className="ws-item-name">{zh ? "全部工作区" : "All Workspaces"}</span>
            <span className="ws-item-count">{allCount}</span>
          </button>

          <button
            type="button"
            className={`ws-item ${selectedId === INBOX_WORKSPACE_ID ? "is-active" : ""}`}
            onClick={() => onSelect(INBOX_WORKSPACE_ID)}
          >
            <Inbox size={14} className="ws-item-icon" />
            <span className="ws-item-name">{zh ? "未归类会话" : "Inbox"}</span>
            {inboxCount > 0 && <span className="ws-item-count">{inboxCount}</span>}
          </button>

          <div className="ws-divider" />

          {activeList.length === 0 ? (
            <div className="ws-empty-side">
              <div>{zh ? "还没有添加工作区" : "No workspaces yet"}</div>
              <div className="ws-empty-side-actions">
                <button type="button" className="chat-act-btn" onClick={onPickAdd}>
                  {zh ? "+ 选文件夹" : "+ Add folder"}
                </button>
                {recCount > 0 && (
                  <button
                    type="button"
                    className="chat-act-btn is-primary"
                    onClick={() => setShowTriage(true)}
                  >
                    {zh ? `一键收编 (${recCount})` : `Import (${recCount})`}
                  </button>
                )}
              </div>
            </div>
          ) : (
            activeList.map((ws) => {
              const stats = statsByWs[ws.id] ?? { total: 0, running: 0, reachable: 0 };
              const info = inspectByWs[ws.id];
              const extraWorktrees = (info?.worktrees ?? []).filter((wt) => !wt.isMain);
              const isSelected = selectedId === ws.id && !activeWorktreePath;
              const isExpanded = expandedWt[ws.id] ?? selectedId === ws.id;
              const dotClass =
                stats.running > 0
                  ? "is-on"
                  : stats.reachable > 0
                    ? "is-maybe"
                    : "";

              return (
                <div key={ws.id} className="ws-group">
                  <div
                    className={`ws-item ${isSelected ? "is-active" : ""}`}
                    onClick={() => onSelectWorktree(ws.id, null)}
                    title={ws.path}
                  >
                    {extraWorktrees.length > 0 ? (
                      <button
                        type="button"
                        className="ws-expand-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          setExpandedWt((prev) => ({ ...prev, [ws.id]: !isExpanded }));
                        }}
                        aria-label="Toggle worktrees"
                      >
                        {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                      </button>
                    ) : (
                      <span className={`chat-dot ${dotClass}`} />
                    )}
                    {ws.path ? (
                      <Folder size={13} className="ws-item-icon" />
                    ) : (
                      <MessageSquare size={13} className="ws-item-icon" />
                    )}
                    <span className="ws-item-name">
                      {ws.pinned && <Pin size={10} className="ws-pin-ico" />}
                      {ws.name}
                    </span>
                    {ws.path && info && !info.exists && (
                      <span className="ws-missing-dot" title={zh ? "目录不存在" : "Missing"}>
                        !
                      </span>
                    )}
                    {stats.total > 0 && <span className="ws-item-count">{stats.total}</span>}
                  </div>

                  {extraWorktrees.length > 0 && isExpanded && (
                    <div className="ws-wt-children">
                      {extraWorktrees.map((wt) => {
                        const wtActive =
                          selectedId === ws.id && activeWorktreePath === wt.path;
                        return (
                          <button
                            key={wt.path}
                            type="button"
                            className={`ws-wt-item ${wtActive ? "is-active" : ""}`}
                            onClick={() => onSelectWorktree(ws.id, wt.path)}
                            title={wt.path}
                          >
                            <GitBranch size={11} />
                            <span className="ws-item-name">{wt.branch || "(detached)"}</span>
                            {wt.dirtyCount > 0 && (
                              <span className="ws-dirty-pill">{wt.dirtyCount}</span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}

          {archivedList.length > 0 && (
            <div className="ws-archived-box">
              <button
                type="button"
                className="ws-archived-toggle"
                onClick={() => setShowArchived((v) => !v)}
              >
                {showArchived ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                <Archive size={12} />
                <span>
                  {zh
                    ? `已归档工作区 (${archivedList.length})`
                    : `Archived (${archivedList.length})`}
                </span>
              </button>
              {showArchived &&
                archivedList.map((ws) => (
                  <button
                    key={ws.id}
                    type="button"
                    className={`ws-item is-archived ${selectedId === ws.id ? "is-active" : ""}`}
                    onClick={() => onSelectWorktree(ws.id, null)}
                    title={ws.path}
                  >
                    <Folder size={13} className="ws-item-icon" />
                    <span className="ws-item-name">{ws.name}</span>
                  </button>
                ))}
            </div>
          )}
        </div>
      </aside>

      {showTriage && (
        <div className="ws-modal-backdrop" onClick={() => setShowTriage(false)}>
          <div className="ws-modal" onClick={(e) => e.stopPropagation()}>
            <div className="ws-modal-head">
              <div>
                <h3>{zh ? "盘点并收编历史工作区" : "Discover & Consolidate Workspaces"}</h3>
                <p>
                  {zh
                    ? "自动扫描各 AI 历史会话里出现过的本地目录，已去重并过滤系统目录。收编或移除都不会改动磁盘文件。"
                    : "Discovered folders from agent history, deduplicated and filtered. Nothing on disk is modified."}
                </p>
              </div>
              <button
                type="button"
                className="ws-icon-btn"
                onClick={() => setShowTriage(false)}
                aria-label="Close"
              >
                <X size={15} />
              </button>
            </div>

            <div className="ws-modal-body">
              <div className="ws-triage-bar">
                <strong>
                  {zh
                    ? `推荐收编的项目目录 (${discovered.recommended.length})`
                    : `Recommended folders (${discovered.recommended.length})`}
                </strong>
                {discovered.recommended.length > 0 && (
                  <Button size="sm" onClick={onImportAllRecommended}>
                    {zh ? "一键全部收编" : "Import all"}
                  </Button>
                )}
              </div>

              {discovered.recommended.length === 0 ? (
                <div className="ws-triage-empty">
                  {zh
                    ? "所有活跃项目目录都已整理完毕，没有待收编的分散目录。"
                    : "All active project folders are already organized."}
                </div>
              ) : (
                <div className="ws-triage-list">
                  {discovered.recommended.map((item) => (
                    <div key={item.key} className="ws-triage-row">
                      <div className="ws-triage-info">
                        <div className="ws-triage-name">
                          <Folder size={13} />
                          <span>{item.name}</span>
                          <span className="ws-item-count">
                            {zh ? `${item.sessionCount} 会话` : `${item.sessionCount} sess`}
                          </span>
                          {item.runningCount > 0 && (
                            <span className="ws-live-pill">
                              {zh ? `${item.runningCount} 运行中` : `${item.runningCount} live`}
                            </span>
                          )}
                        </div>
                        <div className="ws-triage-path" title={item.path}>
                          {item.path}
                        </div>
                      </div>
                      <div className="ws-triage-actions">
                        <button
                          type="button"
                          className="chat-act-btn is-primary"
                          onClick={() => onImportFolder(item)}
                        >
                          {zh ? "收编" : "Add"}
                        </button>
                        {activeList.length > 0 && (
                          <div className="ws-merge-inline">
                            <select
                              value={mergeTarget[item.key] ?? ""}
                              onChange={(e) => {
                                const targetId = e.target.value;
                                if (!targetId) return;
                                onMergeInto(item, targetId);
                                setMergeTarget((prev) => ({ ...prev, [item.key]: "" }));
                              }}
                            >
                              <option value="">{zh ? "合并到…" : "Merge into…"}</option>
                              {activeList.map((w) => (
                                <option key={w.id} value={w.id}>
                                  {w.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                        <button
                          type="button"
                          className="chat-act-btn"
                          onClick={() => onIgnoreFolder(item)}
                        >
                          {zh ? "忽略" : "Ignore"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {discovered.systemJunk.length > 0 && (
                <div className="ws-junk-section">
                  <button
                    type="button"
                    className="ws-archived-toggle"
                    onClick={() => setShowJunk((v) => !v)}
                  >
                    {showJunk ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                    <span>
                      {zh
                        ? `系统/临时目录（默认跳过 ${discovered.systemJunk.length} 个）`
                        : `System / temp folders (${discovered.systemJunk.length} skipped)`}
                    </span>
                  </button>
                  {showJunk && (
                    <div className="ws-triage-list">
                      {discovered.systemJunk.map((item) => (
                        <div key={item.key} className="ws-triage-row is-dim">
                          <div className="ws-triage-info">
                            <div className="ws-triage-name">
                              <span>{item.name}</span>
                              <span className="ws-item-count">{item.sessionCount}</span>
                            </div>
                            <div className="ws-triage-path">{item.path}</div>
                          </div>
                          <div className="ws-triage-actions">
                            <button
                              type="button"
                              className="chat-act-btn"
                              onClick={() => onImportFolder(item)}
                            >
                              {zh ? "仍要收编" : "Add anyway"}
                            </button>
                            <button
                              type="button"
                              className="chat-act-btn"
                              onClick={() => onIgnoreFolder(item)}
                            >
                              {zh ? "永久忽略" : "Ignore"}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
