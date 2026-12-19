import { FilePlus, FolderOpen, FolderPlus, RefreshCw, Terminal } from "lucide-react";
import { useFileEditor } from "./useFileEditor";
import { useFileTree } from "./useFileTree";
import { FilePreview } from "./FilePreview";

export function FilesTab(props: Parameters<typeof useFileEditor>[0]) {
  const ctx = useFileTree(useFileEditor(props));
  const {
    zh, rootPath, onOpenFolder, onOpenTerminal, showAll, setShowAll, treeFilter,
    setTreeFilter, entriesByRel, loadingRel, treeError, treeNotice, loadDir, handleCreate,
    renderNodes,
  } = ctx;
  return (
    <div className="ws-files-tab">
      <div className="ws-files-bar">
        <span className="ws-files-root" title={rootPath}>
          {rootPath}
        </span>
        <label className="chat-toggle-label">
          <input
            type="checkbox"
            checked={showAll}
            onChange={(e) => setShowAll(e.target.checked)}
          />
          {zh ? "隐藏/构建目录" : "Show hidden"}
        </label>
        <button
          type="button"
          className="chat-act-btn"
          onClick={() => void handleCreate(false)}
          title={zh ? "新建文件" : "New file"}
        >
          <FilePlus size={12} /> {zh ? "文件" : "File"}
        </button>
        <button
          type="button"
          className="chat-act-btn"
          onClick={() => void handleCreate(true)}
          title={zh ? "新建文件夹" : "New folder"}
        >
          <FolderPlus size={12} />
        </button>
        <button
          type="button"
          className="chat-act-btn"
          onClick={() => void loadDir("")}
          title={zh ? "刷新目录" : "Refresh"}
        >
          <RefreshCw size={12} />
        </button>
        <button
          type="button"
          className="chat-act-btn"
          onClick={() => onOpenFolder(rootPath)}
          title={zh ? "在资源管理器打开" : "Explorer"}
        >
          <FolderOpen size={12} />
        </button>
        <button
          type="button"
          className="chat-act-btn"
          onClick={() => onOpenTerminal(rootPath)}
          title={zh ? "打开终端" : "Terminal"}
        >
          <Terminal size={12} />
        </button>
      </div>

      {treeError && <div className="chat-error-banner">{treeError}</div>}
      {treeNotice && (
        <div className="ws-notice-banner">
          <span>{treeNotice}</span>
        </div>
      )}

      <div className="ws-files-split">
        {/* Left File Tree */}
        <div className="ws-file-tree">
          <div className="ws-tree-search">
            <input
              type="search"
              value={treeFilter}
              onChange={(e) => setTreeFilter(e.target.value)}
              placeholder={zh ? "筛选当前目录…" : "Filter files…"}
            />
          </div>
          <div className="ws-tree-scroll">
            {loadingRel === "" && !entriesByRel[""] ? (
              <div className="ws-sub-empty">
                {zh ? "正在读取目录…" : "Loading files…"}
              </div>
            ) : (
              renderNodes("", 0)
            )}
          </div>
        </div>

        {/* Right CodeMirror 6 Multi-Tab Workbench */}
        <FilePreview ctx={ctx} />
      </div>
    </div>
  );
}
