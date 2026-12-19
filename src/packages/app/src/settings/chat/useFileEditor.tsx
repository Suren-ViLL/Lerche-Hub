import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { useLightTheme } from "../agent-plugins/use-status";
import { type EditorSelectionRange } from "./CodeMirrorEditor";
import {
  type DirEntryRow,
  type ReadFileResponse,
  type ViewMode,
  type OpenFileTab,
  defaultModeFor,
  parentDirOf,
  fileNameOf,
} from "./file-editor-helpers";

export function useFileEditor({
  zh,
  rootPath,
  onQuoteFile,
  onOpenFolder,
  onOpenTerminal,
}: {
  zh: boolean;
  rootPath: string;
  /** Receives ready-to-insert quote text (e.g. `` `@rel#L10-L20` `` + code snippet). */
  onQuoteFile: (quoteText: string) => void;
  onOpenFolder: (path: string) => void;
  onOpenTerminal: (path: string) => void;
}) {
  const light = useLightTheme();
  const dark = !light;

  const [showAll, setShowAll] = useState(false);
  const [treeFilter, setTreeFilter] = useState("");
  const [entriesByRel, setEntriesByRel] = useState<Record<string, DirEntryRow[]>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [loadingRel, setLoadingRel] = useState<string | null>(null);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [treeNotice, setTreeNotice] = useState<string | null>(null);

  const [tabs, setTabs] = useState<OpenFileTab[]>([]);
  const [activeRel, setActiveRel] = useState<string | null>(null);
  const [selection, setSelection] = useState<EditorSelectionRange | null>(null);
  const [htmlPreviewUrl, setHtmlPreviewUrl] = useState<string | null>(null);
  const [htmlRefreshKey, setHtmlRefreshKey] = useState(0);
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;

  const activeTab = useMemo(
    () => tabs.find((t) => t.rel === activeRel) ?? null,
    [tabs, activeRel],
  );

  const updateTab = useCallback(
    (rel: string, updater: (tab: OpenFileTab) => OpenFileTab) => {
      setTabs((prev) => prev.map((t) => (t.rel === rel ? updater(t) : t)));
    },
    [],
  );

  const loadDir = useCallback(
    async (rel: string) => {
      if (!isTauri() || !rootPath) return;
      setLoadingRel(rel);
      setTreeError(null);
      try {
        const res = await invoke<{ entries: DirEntryRow[] }>("native_workspace", {
          action: "list_dir",
          params: { root: rootPath, rel: rel || null, showAll },
        });
        setEntriesByRel((prev) => ({ ...prev, [rel]: res.entries ?? [] }));
      } catch (e) {
        setTreeError(String(e));
      } finally {
        setLoadingRel(null);
      }
    },
    [rootPath, showAll],
  );

  // Reset tree & tabs when workspace root changes
  useEffect(() => {
    setEntriesByRel({});
    setExpanded({});
    setTabs([]);
    setActiveRel(null);
    setSelection(null);
    setTreeError(null);
    setTreeNotice(null);
    void loadDir("");
  }, [rootPath, showAll, loadDir]);

  const toggleDir = (rel: string) => {
    const next = !expanded[rel];
    setExpanded((prev) => ({ ...prev, [rel]: next }));
    if (next && !entriesByRel[rel]) {
      void loadDir(rel);
    }
  };

  const openFile = useCallback(
    async (rel: string, forceReload = false) => {
      setSelection(null);
      const existing = tabsRef.current.find((t) => t.rel === rel);
      if (existing && !forceReload) {
        setActiveRel(rel);
        return;
      }

      if (!existing) {
        const placeholder: OpenFileTab = {
          rel,
          name: fileNameOf(rel),
          kind: "text",
          size: 0,
          hash: "",
          eol: "lf",
          editable: false,
          truncated: false,
          savedContent: "",
          draftContent: "",
          mode: "edit",
          loading: true,
        };
        setTabs((prev) => [...prev, placeholder]);
      } else {
        updateTab(rel, (t) => ({ ...t, loading: true, error: null }));
      }
      setActiveRel(rel);

      try {
        const res = await invoke<ReadFileResponse>("native_workspace", {
          action: "read_file",
          params: { root: rootPath, rel },
        });
        const content = res.content ?? "";
        updateTab(rel, (prev) => ({
          ...prev,
          kind: res.kind,
          size: res.size,
          hash: res.hash ?? "",
          eol: res.eol ?? "lf",
          editable: res.editable !== false && res.kind === "text" && !res.truncated,
          truncated: Boolean(res.truncated),
          savedContent: content,
          draftContent: content,
          dataUrl: res.dataUrl,
          svgDataUrl: res.svgDataUrl ?? null,
          reason: res.reason,
          mode: forceReload ? prev.mode : defaultModeFor(rel, res.kind),
          loading: false,
          error: null,
          conflict: null,
          gitDiff: undefined,
        }));
      } catch (e) {
        updateTab(rel, (prev) => ({
          ...prev,
          loading: false,
          error: String(e),
        }));
      }
    },
    [rootPath, updateTab],
  );

  const loadGitDiff = useCallback(
    async (rel: string) => {
      try {
        const res = await invoke<{
          isGit: boolean;
          tracked: boolean;
          headContent: string | null;
        }>("native_workspace", {
          action: "file_diff",
          params: { root: rootPath, rel },
        });
        updateTab(rel, (t) => ({
          ...t,
          gitDiff: {
            loaded: true,
            isGit: Boolean(res.isGit),
            tracked: Boolean(res.tracked),
            headContent: res.headContent ?? null,
          },
        }));
      } catch (e) {
        updateTab(rel, (t) => ({ ...t, error: String(e) }));
      }
    },
    [rootPath, updateTab],
  );

  const switchMode = (rel: string, next: ViewMode) => {
    updateTab(rel, (t) => ({ ...t, mode: next }));
    if (next === "diff") {
      void loadGitDiff(rel);
    }
  };

  const saveTab = useCallback(
    async (rel: string, force = false) => {
      const tab = tabsRef.current.find((t) => t.rel === rel);
      if (!tab || !tab.editable || tab.saving) return;
      const submittedContent = tab.draftContent;
      updateTab(rel, (t) => ({ ...t, saving: true, error: null }));
      try {
        const res = await invoke<{
          ok: boolean;
          conflict?: boolean;
          hash?: string;
          size?: number;
          diskHash?: string;
          diskContent?: string;
        }>("native_workspace", {
          action: "write_file",
          params: {
            root: rootPath,
            rel,
            content: submittedContent,
            expectedHash: force ? null : tab.hash,
            force,
            preserveEol: tab.eol,
          },
        });

        if (res.conflict) {
          updateTab(rel, (t) => ({
            ...t,
            saving: false,
            conflict: {
              diskHash: res.diskHash ?? "",
              diskContent: res.diskContent ?? "",
            },
          }));
          return;
        }

        updateTab(rel, (t) => ({
          ...t,
          saving: false,
          hash: res.hash ?? t.hash,
          size: res.size ?? t.size,
          savedContent: submittedContent,
          conflict: null,
          mode: t.mode === "conflict" ? defaultModeFor(t.rel, t.kind) : t.mode,
          savedNotice: true,
        }));
        window.setTimeout(() => {
          updateTab(rel, (t) => ({ ...t, savedNotice: false }));
        }, 1600);
        // Refresh parent directory git badge & any live HTML preview using this CSS/JS asset
        void loadDir(parentDirOf(rel));
        setHtmlRefreshKey((k) => k + 1);
      } catch (e) {
        updateTab(rel, (t) => ({ ...t, saving: false, error: String(e) }));
      }
    },
    [rootPath, updateTab, loadDir],
  );

  // Poll `stat_file` on active text tab to detect external / AI edits smoothly
  useEffect(() => {
    if (!isTauri() || !rootPath || !activeRel) return;
    let cancelled = false;
    const check = async () => {
      const tab = tabsRef.current.find((t) => t.rel === activeRel);
      if (!tab || tab.kind !== "text" || tab.loading || tab.saving || !tab.hash) return;
      try {
        const st = await invoke<{ exists: boolean; hash?: string | null }>(
          "native_workspace",
          {
            action: "stat_file",
            params: { root: rootPath, rel: tab.rel },
          },
        );
        if (cancelled || !st.exists || !st.hash || st.hash === tab.hash) return;
        const isDirty = tab.draftContent !== tab.savedContent;
        const fresh = await invoke<ReadFileResponse>("native_workspace", {
          action: "read_file",
          params: { root: rootPath, rel: tab.rel },
        });
        if (cancelled) return;
        const diskContent = fresh.content ?? "";
        if (!isDirty) {
          updateTab(tab.rel, (t) => ({
            ...t,
            hash: fresh.hash ?? st.hash ?? t.hash,
            size: fresh.size,
            savedContent: diskContent,
            draftContent: diskContent,
            svgDataUrl: fresh.svgDataUrl ?? t.svgDataUrl,
            conflict: null,
            syncedNotice: true,
          }));
          window.setTimeout(() => {
            updateTab(tab.rel, (t) => ({ ...t, syncedNotice: false }));
          }, 2200);
        } else {
          updateTab(tab.rel, (t) => ({
            ...t,
            conflict: {
              diskHash: fresh.hash ?? st.hash ?? "",
              diskContent,
            },
          }));
        }
      } catch {
        // Ignore transient stat failures
      }
    };
    const timer = window.setInterval(() => void check(), 4000);
    const onFocus = () => void check();
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [rootPath, activeRel, updateTab]);

  const closeTab = (rel: string) => {
    const tab = tabs.find((t) => t.rel === rel);
    if (tab && tab.draftContent !== tab.savedContent) {
      const ok = window.confirm(
        zh
          ? `「${tab.name}」还有未保存的修改，确定放弃修改并关闭标签页吗？`
          : `"${tab.name}" has unsaved changes. Discard and close?`,
      );
      if (!ok) return;
    }
    const nextTabs = tabs.filter((t) => t.rel !== rel);
    setTabs(nextTabs);
    if (activeRel === rel) {
      setActiveRel(nextTabs[nextTabs.length - 1]?.rel ?? null);
      setSelection(null);
    }
  };


  return {
    zh, rootPath, onQuoteFile, onOpenFolder, onOpenTerminal, dark, showAll, setShowAll,
    treeFilter, setTreeFilter, entriesByRel, expanded, setExpanded, loadingRel, treeError,
    setTreeError, treeNotice, setTreeNotice, tabs, setTabs, activeRel, setActiveRel,
    selection, setSelection, htmlPreviewUrl, setHtmlPreviewUrl, htmlRefreshKey,
    setHtmlRefreshKey, activeTab, updateTab, loadDir, toggleDir, openFile, switchMode,
    saveTab, closeTab,
  };
}
