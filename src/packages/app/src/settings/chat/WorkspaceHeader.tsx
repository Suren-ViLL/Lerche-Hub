import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Archive,
  Check,
  Copy,
  FileCode2,
  FolderOpen,
  FolderPlus,
  GitBranch,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Pin,
  RefreshCw,
  RotateCcw,
  Search,
  StickyNote,
  Terminal,
  Trash2,
  UserCog,
  Users,
  X,
} from "lucide-react";
import { ALL_WORKSPACES_ID, INBOX_WORKSPACE_ID, leafName } from "./workspace-helpers";
import type { useChatActions } from "./useChatActions";

export function WorkspaceHeader({ ctx }: { ctx: ReturnType<typeof useChatActions> }) {
  const {
    zh, save, messages, selectedWsId, setSelectedWsId, activeWorktreePath,
    setActiveWorktreePath, activeTab, setActiveTab, renamingWs, setRenamingWs, wsNameDraft,
    setWsNameDraft, editingNote, setEditingNote, noteDraft, setNoteDraft, copiedPath,
    setCopiedPath, query, setQuery, rawView, setRawView, briefView, setBriefView,
    recordWords, workspaces, selectedWorkspace, workspaceHasFolder, refresh, inspectAll,
    scopedSessions, visibleMessages, saveWorkspaces, handleClearMsgs,
    handleRelocateWorkspace, handleOpenFolder, handleOpenTerminal, activeInspect,
    activeBrowseRoot,
  } = ctx;

  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [menuOpen]);

  const titleText = selectedWorkspace
    ? selectedWorkspace.name
    : selectedWsId === INBOX_WORKSPACE_ID
      ? zh ? "未归类会话" : "Unassigned"
      : zh ? "全部工作区" : "All Workspaces";

  return (
    <div className="ws-center-head lh-compact-head">
      <div className="lh-head-row" data-tauri-drag-region>
        {/* Left: Workspace Title + Inline Meta */}
        <div className="lh-head-left">
          {selectedWorkspace && renamingWs ? (
            <div className="chat-rename-row">
              <input
                autoFocus
                value={wsNameDraft}
                maxLength={64}
                onChange={(e) => setWsNameDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    const t = wsNameDraft.trim();
                    if (t) {
                      void saveWorkspaces(
                        workspaces.map((w) =>
                          w.id === selectedWorkspace.id ? { ...w, name: t.slice(0, 64) } : w,
                        ),
                      );
                    }
                    setRenamingWs(false);
                  }
                  if (e.key === "Escape") setRenamingWs(false);
                }}
              />
              <button
                type="button"
                className="chat-act-btn is-primary"
                onClick={() => {
                  const t = wsNameDraft.trim();
                  if (t) {
                    void saveWorkspaces(
                      workspaces.map((w) =>
                        w.id === selectedWorkspace.id ? { ...w, name: t.slice(0, 64) } : w,
                      ),
                    );
                  }
                  setRenamingWs(false);
                }}
              >
                {zh ? "保存" : "Save"}
              </button>
            </div>
          ) : (
            <h2
              className="lh-head-title"
              onDoubleClick={() => {
                if (!selectedWorkspace) return;
                setWsNameDraft(selectedWorkspace.name);
                setRenamingWs(true);
              }}
              title={
                selectedWorkspace
                  ? selectedWorkspace.note
                    ? `${selectedWorkspace.name} · ${selectedWorkspace.note}`
                    : zh ? "双击重命名" : "Double-click to rename"
                  : titleText
              }
            >
              {titleText}
            </h2>
          )}

          {selectedWorkspace && activeInspect?.isGit && activeInspect.branch && (
            <span className="ws-git-head-pill lh-head-pill">
              <GitBranch size={10} /> {activeInspect.branch}
            </span>
          )}
          {selectedWorkspace && activeWorktreePath && (
            <span className="ws-wt-active-pill lh-head-pill">
              {leafName(activeWorktreePath)}
              <button
                type="button"
                onClick={() => setActiveWorktreePath(null)}
                title={zh ? "返回主目录" : "Back to main"}
              >
                <X size={10} />
              </button>
            </span>
          )}
          {selectedWorkspace && workspaceHasFolder && activeInspect && !activeInspect.exists && (
            <button
              type="button"
              className="ws-missing-btn"
              onClick={() => void handleRelocateWorkspace(selectedWorkspace)}
            >
              <AlertTriangle size={11} />
              {zh ? "重定位" : "Relocate"}
            </button>
          )}
        </div>

        {/* Center: Compact Segmented Tabs */}
        <div className="ws-segmented lh-head-tabs">
          <button
            type="button"
            className={activeTab === "sessions" ? "is-active" : ""}
            onClick={() => setActiveTab("sessions")}
          >
            <Users size={12} />
            <span>{zh ? "会话" : "Sessions"}</span>
            <span className="ws-tab-badge">{scopedSessions.length}</span>
          </button>
          <button
            type="button"
            className={activeTab === "messages" ? "is-active" : ""}
            onClick={() => setActiveTab("messages")}
          >
            <MessageSquare size={12} />
            <span>{zh ? "消息" : "Chat"}</span>
            {visibleMessages.length > 0 && (
              <span className="ws-tab-badge">{visibleMessages.length}</span>
            )}
          </button>
          {selectedWorkspace && workspaceHasFolder && (
            <button
              type="button"
              className={activeTab === "files" ? "is-active" : ""}
              onClick={() => setActiveTab("files")}
            >
              <FileCode2 size={12} />
              <span>{zh ? "文件" : "Files"}</span>
            </button>
          )}
          <button
            type="button"
            className={activeTab === "members" ? "is-active" : ""}
            onClick={() => setActiveTab("members")}
          >
            <UserCog size={12} />
            <span>{zh ? "成员" : "Members"}</span>
          </button>
        </div>

        {/* Right: Minimal Tools (Search, Brief toggle, ⋯ Menu) */}
        <div className="lh-head-right">
          {activeTab === "messages" && (
            <>
              <button
                type="button"
                className={`lh-head-pill-btn ${briefView ? "is-on" : ""}`}
                aria-pressed={briefView}
                onClick={() => setBriefView((v) => !v)}
                title={
                  briefView
                    ? zh ? "当前为简要版，点此默认展开全文" : "Brief view ON; click for full"
                    : zh ? "当前为完整版，点此默认只看简要" : "Full view ON; click for brief"
                }
              >
                {briefView ? (zh ? "简要" : "Brief") : zh ? "完整" : "Full"}
              </button>
              {searchOpen || query ? (
                <div className="lh-head-search">
                  <Search size={12} />
                  <input
                    autoFocus
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        setQuery("");
                        setSearchOpen(false);
                      }
                    }}
                    placeholder={zh ? "搜索消息…" : "Search…"}
                  />
                  <button
                    type="button"
                    className="ws-icon-btn"
                    onClick={() => {
                      setQuery("");
                      setSearchOpen(false);
                    }}
                    aria-label={zh ? "关闭搜索" : "Close search"}
                  >
                    <X size={11} />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="lh-head-icon-btn"
                  onClick={() => setSearchOpen(true)}
                  title={zh ? "搜索消息" : "Search messages"}
                  aria-label={zh ? "搜索消息" : "Search messages"}
                >
                  <Search size={14} />
                </button>
              )}
            </>
          )}

          <div className="lh-head-menu-wrap" ref={menuRef}>
            <button
              type="button"
              className={`lh-head-icon-btn ${menuOpen ? "is-open" : ""}`}
              onClick={() => setMenuOpen((v) => !v)}
              title={zh ? "更多操作" : "More actions"}
              aria-label={zh ? "更多操作" : "More actions"}
            >
              <MoreHorizontal size={15} />
            </button>
            {menuOpen && (
              <div className="lh-head-pop">
                {activeTab === "messages" && (
                  <>
                    <button type="button" className="lh-head-pop-item" onClick={() => { setRawView((v) => !v); setMenuOpen(false); }}>
                      <span>{zh ? "显示原始消息" : "Show raw text"}</span>
                      {rawView && <Check size={12} />}
                    </button>
                    <button type="button" className="lh-head-pop-item" onClick={() => { void save("chatRecordWords", !recordWords); setMenuOpen(false); }}>
                      <span>{zh ? "本地记录正文" : "Save message text"}</span>
                      {recordWords && <Check size={12} />}
                    </button>
                    <div className="lh-head-pop-sep" />
                  </>
                )}

                <button type="button" className="lh-head-pop-item" onClick={() => { void refresh(); void inspectAll(); setMenuOpen(false); }}>
                  <RefreshCw size={12} />
                  <span>{zh ? "刷新列表" : "Refresh"}</span>
                </button>

                {selectedWorkspace && (
                  <>
                    <div className="lh-head-pop-sep" />
                    {workspaceHasFolder ? (
                      <>
                        <button type="button" className="lh-head-pop-item" onClick={() => { void handleOpenFolder(activeBrowseRoot); setMenuOpen(false); }}>
                          <FolderOpen size={12} /><span>{zh ? "打开文件夹" : "Open folder"}</span>
                        </button>
                        <button type="button" className="lh-head-pop-item" onClick={() => { void handleOpenTerminal(activeBrowseRoot); setMenuOpen(false); }}>
                          <Terminal size={12} /><span>{zh ? "打开终端" : "Open terminal"}</span>
                        </button>
                        <button type="button" className="lh-head-pop-item" onClick={() => { void navigator.clipboard.writeText(activeBrowseRoot).catch(() => {}); setCopiedPath(true); window.setTimeout(() => setCopiedPath(false), 1500); setMenuOpen(false); }}>
                          {copiedPath ? <Check size={12} /> : <Copy size={12} />}<span>{zh ? "复制路径" : "Copy path"}</span>
                        </button>
                      </>
                    ) : (
                      <button type="button" className="lh-head-pop-item" onClick={() => { void handleRelocateWorkspace(selectedWorkspace); setMenuOpen(false); }}>
                        <FolderPlus size={12} /><span>{zh ? "关联本地文件夹" : "Link folder"}</span>
                      </button>
                    )}
                    <button type="button" className="lh-head-pop-item" onClick={() => { setWsNameDraft(selectedWorkspace.name); setRenamingWs(true); setMenuOpen(false); }}>
                      <Pencil size={12} /><span>{zh ? "重命名" : "Rename"}</span>
                    </button>
                    <button type="button" className="lh-head-pop-item" onClick={() => { setNoteDraft(selectedWorkspace.note ?? ""); setEditingNote((v) => !v); setMenuOpen(false); }}>
                      <StickyNote size={12} /><span>{zh ? "编辑备注" : "Edit note"}</span>
                    </button>
                    <button type="button" className="lh-head-pop-item" onClick={() => { void saveWorkspaces(workspaces.map((w) => w.id === selectedWorkspace.id ? { ...w, pinned: !w.pinned } : w)); setMenuOpen(false); }}>
                      <Pin size={12} /><span>{selectedWorkspace.pinned ? (zh ? "取消置顶" : "Unpin") : (zh ? "置顶工作区" : "Pin")}</span>
                    </button>
                    <button type="button" className="lh-head-pop-item" onClick={() => { void saveWorkspaces(workspaces.map((w) => w.id === selectedWorkspace.id ? { ...w, archived: !w.archived } : w)); setMenuOpen(false); }}>
                      {selectedWorkspace.archived ? <RotateCcw size={12} /> : <Archive size={12} />}
                      <span>{selectedWorkspace.archived ? (zh ? "恢复工作区" : "Unarchive") : (zh ? "归档工作区" : "Archive")}</span>
                    </button>
                    <button
                      type="button"
                      className="lh-head-pop-item is-danger"
                      onClick={() => {
                        setMenuOpen(false);
                        const ok = window.confirm(
                          zh
                            ? `确定移除「${selectedWorkspace.name}」吗？（绝不会删除磁盘文件）`
                            : `Remove "${selectedWorkspace.name}"? Local files will NOT be deleted.`,
                        );
                        if (!ok) return;
                        void saveWorkspaces(workspaces.filter((w) => w.id !== selectedWorkspace.id));
                        setSelectedWsId(ALL_WORKSPACES_ID);
                        setActiveWorktreePath(null);
                      }}
                    >
                      <Trash2 size={12} />
                      <span>{zh ? "移除工作区" : "Remove workspace"}</span>
                    </button>
                  </>
                )}

                {activeTab === "messages" && (
                  <>
                    <div className="lh-head-pop-sep" />
                    <button
                      type="button"
                      className="lh-head-pop-item is-danger"
                      disabled={messages.length === 0}
                      onClick={() => {
                        setMenuOpen(false);
                        void handleClearMsgs();
                      }}
                    >
                      <Trash2 size={12} />
                      <span>{zh ? "清空本地消息记录" : "Clear chat history"}</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {selectedWorkspace && editingNote && (
        <div className="ws-note-row">
          <input
            autoFocus
            value={noteDraft}
            maxLength={400}
            onChange={(e) => setNoteDraft(e.target.value)}
            placeholder={zh ? "添加简短备注…" : "Short note…"}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                void saveWorkspaces(
                  workspaces.map((w) =>
                    w.id === selectedWorkspace.id
                      ? { ...w, note: noteDraft.trim().slice(0, 400) }
                      : w,
                  ),
                );
                setEditingNote(false);
              }
              if (e.key === "Escape") setEditingNote(false);
            }}
          />
          <button
            type="button"
            className="chat-act-btn is-primary"
            onClick={() => {
              void saveWorkspaces(
                workspaces.map((w) =>
                  w.id === selectedWorkspace.id
                    ? { ...w, note: noteDraft.trim().slice(0, 400) }
                    : w,
                ),
              );
              setEditingNote(false);
            }}
          >
            {zh ? "保存" : "Save"}
          </button>
          <button
            type="button"
            className="ws-icon-btn"
            onClick={() => setEditingNote(false)}
            aria-label={zh ? "取消" : "Cancel"}
          >
            <X size={12} />
          </button>
        </div>
      )}
    </div>
  );
}
