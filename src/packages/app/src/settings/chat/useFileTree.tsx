import { useEffect, useMemo } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  ChevronDown,
  ChevronRight,
  File as FileIcon,
  Folder,
  FolderOpen,
  Pencil,
  Trash2,
} from "lucide-react";
import { isHtmlFile, isMarkdownFile, isSvgFile, renderMarkdownSafe } from "./editor-helpers";
import type { useFileEditor } from "./useFileEditor";
import { type DirEntryRow, parentDirOf, fileNameOf } from "./file-editor-helpers";

export function useFileTree(ctx: ReturnType<typeof useFileEditor>) {
  const {
    zh, rootPath, treeFilter, entriesByRel, expanded, setExpanded, setTreeError,
    setTreeNotice, setTabs, activeRel, setActiveRel, selection, setHtmlPreviewUrl,
    setHtmlRefreshKey, activeTab, loadDir, toggleDir, openFile,
  } = ctx;
  // --- Safe File Tree CRUD ---
  const handleCreate = async (isDir: boolean) => {
    const hint = activeRel ? `${parentDirOf(activeRel)}/` : "";
    const promptText = isDir
      ? zh
        ? "输入要新建的文件夹相对路径（例如 docs/notes）："
        : "Relative path for new folder:"
      : zh
        ? "输入要新建的文件相对路径（例如 notes/todo.md）："
        : "Relative path for new file:";
    const raw = window.prompt(promptText, hint === "/" ? "" : hint);
    if (!raw || !raw.trim()) return;
    setTreeError(null);
    try {
      const res = await invoke<{ ok: boolean; rel: string; isDir: boolean }>(
        "native_workspace",
        {
          action: "create_entry",
          params: { root: rootPath, rel: raw.trim(), isDir, content: "" },
        },
      );
      const parent = parentDirOf(res.rel);
      await loadDir("");
      if (parent) {
        setExpanded((prev) => ({ ...prev, [parent]: true }));
        await loadDir(parent);
      }
      if (!isDir) {
        void openFile(res.rel, true);
      }
    } catch (e) {
      setTreeError(String(e));
    }
  };

  const handleRename = async (entry: DirEntryRow) => {
    const raw = window.prompt(
      zh ? `重命名「${entry.rel}」为：` : `Rename "${entry.rel}" to:`,
      entry.rel,
    );
    if (!raw || !raw.trim() || raw.trim() === entry.rel) return;
    setTreeError(null);
    try {
      const res = await invoke<{ ok: boolean; rel: string }>("native_workspace", {
        action: "rename_entry",
        params: { root: rootPath, fromRel: entry.rel, toRel: raw.trim() },
      });
      // Update any open tab pointing to the renamed file
      setTabs((prev) =>
        prev.map((t) =>
          t.rel === entry.rel
            ? { ...t, rel: res.rel, name: fileNameOf(res.rel) }
            : t,
        ),
      );
      if (activeRel === entry.rel) setActiveRel(res.rel);
      await loadDir(parentDirOf(entry.rel));
      if (parentDirOf(res.rel) !== parentDirOf(entry.rel)) {
        await loadDir(parentDirOf(res.rel));
      }
    } catch (e) {
      setTreeError(String(e));
    }
  };

  const handleTrash = async (entry: DirEntryRow) => {
    const ok = window.confirm(
      zh
        ? `确定移除「${entry.rel}」吗？\n\n文件会安全移入 ~/.lerchehub/trash/files 回收目录（不会永久删除，必要时可找回）。`
        : `Move "${entry.rel}" to ~/.lerchehub/trash/files?`,
    );
    if (!ok) return;
    setTreeError(null);
    try {
      const res = await invoke<{ ok: boolean; trashedTo?: string }>(
        "native_workspace",
        {
          action: "trash_entry",
          params: { root: rootPath, rel: entry.rel },
        },
      );
      setTabs((prev) => prev.filter((t) => t.rel !== entry.rel));
      if (activeRel === entry.rel) setActiveRel(null);
      await loadDir(parentDirOf(entry.rel));
      setTreeNotice(
        res.trashedTo
          ? zh
            ? `已移入回收目录：${res.trashedTo}`
            : `Moved to trash: ${res.trashedTo}`
          : zh
            ? "已移入回收目录"
            : "Moved to trash",
      );
      window.setTimeout(() => setTreeNotice(null), 4000);
    } catch (e) {
      setTreeError(String(e));
    }
  };

  const filterLower = treeFilter.trim().toLowerCase();

  const renderNodes = (rel: string, depth: number) => {
    const list = entriesByRel[rel];
    if (!list) return null;
    const shown = filterLower
      ? list.filter(
          (e) => e.isDir || e.name.toLowerCase().includes(filterLower),
        )
      : list;
    if (shown.length === 0 && depth === 0) {
      return (
        <div className="ws-sub-empty">
          {filterLower
            ? zh
              ? "没有匹配的文件"
              : "No matching files"
            : zh
              ? "空目录"
              : "Empty folder"}
        </div>
      );
    }
    return shown.map((entry) => {
      const isOpen = Boolean(expanded[entry.rel]);
      const isSelected = activeRel === entry.rel;
      return (
        <div key={entry.rel}>
          <div
            className={`ws-tree-row ${isSelected ? "is-active" : ""}`}
            style={{ paddingLeft: 6 + depth * 13 }}
            onClick={() =>
              entry.isDir ? toggleDir(entry.rel) : void openFile(entry.rel)
            }
          >
            {entry.isDir ? (
              isOpen ? (
                <ChevronDown size={12} className="ws-tree-chev" />
              ) : (
                <ChevronRight size={12} className="ws-tree-chev" />
              )
            ) : (
              <span className="ws-tree-chev-pad" />
            )}
            {entry.isDir ? (
              isOpen ? (
                <FolderOpen size={13} className="ws-tree-ico" />
              ) : (
                <Folder size={13} className="ws-tree-ico" />
              )
            ) : (
              <FileIcon size={13} className="ws-tree-ico" />
            )}
            <span className="ws-tree-name" title={entry.rel}>
              {entry.name}
            </span>
            {entry.gitStatus && (
              <span
                className={`ws-git-badge is-${entry.gitStatus.replace("?", "u")}`}
              >
                {entry.gitStatus}
              </span>
            )}
            <span
              className="ws-tree-hover-acts"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                title={zh ? "重命名" : "Rename"}
                onClick={() => void handleRename(entry)}
              >
                <Pencil size={10} />
              </button>
              <button
                type="button"
                className="is-danger"
                title={zh ? "移入回收站" : "Move to trash"}
                onClick={() => void handleTrash(entry)}
              >
                <Trash2 size={10} />
              </button>
            </span>
          </div>
          {entry.isDir && isOpen && renderNodes(entry.rel, depth + 1)}
        </div>
      );
    });
  };

  const isDirty = Boolean(
    activeTab && activeTab.draftContent !== activeTab.savedContent,
  );
  const isMd = activeTab ? isMarkdownFile(activeTab.rel) : false;
  const isHtml = activeTab ? isHtmlFile(activeTab.rel) : false;
  const isSvg = activeTab ? isSvgFile(activeTab.rel) : false;

  // Sync live HTML buffer to the local 127.0.0.1 preview server so relative CSS/JS/images/audio/localStorage all load natively
  useEffect(() => {
    if (!isTauri() || !rootPath || !activeTab || activeTab.loading || !isHtml) {
      setHtmlPreviewUrl(null);
      return;
    }
    let cancelled = false;
    const rel = activeTab.rel;
    const content = activeTab.draftContent;
    const timer = window.setTimeout(() => {
      void invoke<{ url: string; port: number }>("native_workspace", {
        action: "preview_url",
        params: { root: rootPath, rel, content },
      })
        .then((res) => {
          if (cancelled) return;
          setHtmlPreviewUrl(res.url);
          setHtmlRefreshKey((k) => k + 1);
        })
        .catch((e) => {
          if (!cancelled) setTreeError(String(e));
        });
    }, 240);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [rootPath, activeTab?.rel, activeTab?.loading, activeTab?.draftContent, isHtml]);

  const handleOpenInSystem = async (rel: string) => {
    if (!isTauri()) return;
    try {
      await invoke("native_workspace", {
        action: "open_file",
        params: { root: rootPath, rel },
      });
    } catch (e) {
      setTreeError(String(e));
    }
  };

  const renderedMd = useMemo(
    () =>
      activeTab &&
      isMd &&
      (activeTab.mode === "split" || activeTab.mode === "preview")
        ? renderMarkdownSafe(activeTab.draftContent)
        : "",
    [activeTab, isMd],
  );

  const quoteLabel = selection
    ? selection.startLine === selection.endLine
      ? zh
        ? `@引用 L${selection.startLine}`
        : `Quote L${selection.startLine}`
      : zh
        ? `@引用 L${selection.startLine}-${selection.endLine}`
        : `Quote L${selection.startLine}-${selection.endLine}`
    : zh
      ? "@引用"
      : "Quote";


  return {
    ...ctx, handleCreate, renderNodes, isDirty, isMd, isHtml, isSvg, handleOpenInSystem,
    renderedMd, quoteLabel,
  };
}
