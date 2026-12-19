import { useCallback, useEffect, useRef } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import type { WorkspaceItem } from "@agent-hud/protocol";
import { type ChatAttachment } from "./chat-attachments";
import { leafName, makeWorkspaceId, normalizePath, pathKey } from "./workspace-helpers";
import type { useWorkspaceChannels } from "./useWorkspaceChannels";

export function useWorkspaceActions(ctx: ReturnType<typeof useWorkspaceChannels>) {
  const {
    zh, save, setError, setSelectedWsId, setActiveWorktreePath,
    setActiveTab, setDropZoneHover, setSendNotice, setAttsByKey, modalOpenRef, draftKeyRef,
    workspaces,
  } = ctx;
  // --- Workspace CRUD ---
  const saveWorkspaces = useCallback(
    async (next: WorkspaceItem[]): Promise<boolean> => {
      try {
        await save("workspaces", next);
        setError(null);
        return true;
      } catch (e) {
        setError(String(e));
        return false;
      }
    },
    [save],
  );

  const addWorkspacePath = useCallback(
    async (rawPath: string, customName?: string, note = ""): Promise<WorkspaceItem | null> => {
      const norm = normalizePath(rawPath);
      if (norm) {
        const existing = workspaces.find(
          (w) => w.path && pathKey(w.path) === pathKey(norm),
        );
        if (existing) {
          if (existing.archived) {
            const ok = await saveWorkspaces(
              workspaces.map((w) =>
                w.id === existing.id ? { ...w, archived: false } : w,
              ),
            );
            if (!ok) return null;
          }
          setSelectedWsId(existing.id);
          setActiveWorktreePath(null);
          return existing;
        }
      }
      const name = (customName?.trim() || leafName(norm) || (zh ? "协作空间" : "Workspace")).slice(0, 64);
      const item: WorkspaceItem = {
        id: makeWorkspaceId(norm || name, workspaces),
        name,
        path: norm,
        extraPaths: [],
        note: note.trim().slice(0, 400),
        pinned: false,
        archived: false,
        createdAtMs: Date.now(),
      };
      const ok = await saveWorkspaces([...workspaces, item]);
      if (!ok) return null;
      setSelectedWsId(item.id);
      setActiveWorktreePath(null);
      return item;
    },
    [workspaces, saveWorkspaces, zh],
  );

  const addWorkspaceFoldersBatch = useCallback(
    async (paths: string[]) => {
      const next = [...workspaces];
      let lastId: string | null = null;
      let changed = false;
      for (const raw of paths) {
        const norm = normalizePath(raw);
        if (!norm) continue;
        const idx = next.findIndex((w) => w.path && pathKey(w.path) === pathKey(norm));
        if (idx >= 0) {
          lastId = next[idx].id;
          if (next[idx].archived) {
            next[idx] = { ...next[idx], archived: false };
            changed = true;
          }
          continue;
        }
        const item: WorkspaceItem = {
          id: makeWorkspaceId(norm, next),
          name: (leafName(norm) || norm).slice(0, 64),
          path: norm,
          extraPaths: [],
          note: "",
          pinned: false,
          archived: false,
          createdAtMs: Date.now(),
        };
        next.push(item);
        lastId = item.id;
        changed = true;
      }
      if (changed) {
        const ok = await saveWorkspaces(next);
        if (!ok) return;
      }
      if (lastId) {
        setSelectedWsId(lastId);
        setActiveWorktreePath(null);
      }
    },
    [workspaces, saveWorkspaces],
  );

  // --- Attachments helpers (capture target channel key at initiation!) ---
  const addAttachmentsForKey = useCallback((targetKey: string, incoming: ChatAttachment[]) => {
    if (incoming.length === 0) return;
    setAttsByKey((prev) => {
      const cur = prev[targetKey] ?? [];
      const existing = new Set(cur.map((a) => pathKey(a.path)));
      const merged = [...cur];
      for (const item of incoming) {
        const k = pathKey(item.path);
        if (!existing.has(k)) {
          existing.add(k);
          merged.push(item);
        }
      }
      return { ...prev, [targetKey]: merged };
    });
  }, []);

  const handleInspectAndAttach = useCallback(
    async (paths: string[], explicitKey?: string) => {
      if (!isTauri() || paths.length === 0) return;
      const targetKey = explicitKey ?? draftKeyRef.current;
      try {
        const res = await invoke<{ items?: ChatAttachment[] }>("native_workspace", {
          action: "inspect_attachments",
          params: { paths },
        });
        if (res?.items?.length) {
          addAttachmentsForKey(targetKey, res.items);
          setActiveTab("messages");
        }
      } catch (e) {
        setError(String(e));
      }
    },
    [addAttachmentsForKey],
  );

  // --- Tauri v2 Native Drag-and-Drop (1 listener on main webview, leak-safe) ---
  const addWorkspaceFoldersBatchRef = useRef(addWorkspaceFoldersBatch);
  const handleInspectAndAttachRef = useRef(handleInspectAndAttach);
  useEffect(() => {
    addWorkspaceFoldersBatchRef.current = addWorkspaceFoldersBatch;
    handleInspectAndAttachRef.current = handleInspectAndAttach;
  }, [addWorkspaceFoldersBatch, handleInspectAndAttach]);

  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    const hitZone = (pos?: { x: number; y: number }): "sidebar" | "chat" | null => {
      if (!pos || modalOpenRef.current) return null;
      const dpr = window.devicePixelRatio || 1;
      const el = document.elementFromPoint(pos.x / dpr, pos.y / dpr);
      const zone = el?.closest<HTMLElement>("[data-drop-zone]")?.dataset.dropZone;
      if (zone === "workspace-sidebar") return "sidebar";
      if (zone === "chat-composer") return "chat";
      return null;
    };
    void getCurrentWebviewWindow()
      .onDragDropEvent((event) => {
        const payload = event.payload;
        if (payload.type === "enter" || payload.type === "over") {
          setDropZoneHover(hitZone(payload.position));
        } else if (payload.type === "leave") {
          setDropZoneHover(null);
        } else if (payload.type === "drop") {
          const zone = hitZone(payload.position);
          setDropZoneHover(null);
          if (!zone || !payload.paths?.length) return;
          if (zone === "sidebar") {
            void invoke<{ items?: ChatAttachment[] }>("native_workspace", {
              action: "inspect_attachments",
              params: { paths: payload.paths },
            }).then(async (res) => {
              const items = res?.items ?? [];
              const folders = items.filter((i) => i.kind === "folder");
              if (folders.length === 0 || folders.length !== items.length) {
                setSendNotice(
                  zh
                    ? "左侧工作区栏仅支持拖入文件夹；拖入文件或图片请放到右侧消息区。"
                    : "Drop folders only onto the sidebar; drop files/images into the chat area.",
                );
                return;
              }
              await addWorkspaceFoldersBatchRef.current(folders.map((f) => f.path));
            });
          } else if (zone === "chat") {
            const targetKey = draftKeyRef.current;
            void handleInspectAndAttachRef.current(payload.paths, targetKey);
          }
        }
      })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [zh]);

  return {
    ...ctx, saveWorkspaces, addWorkspacePath, addAttachmentsForKey, handleInspectAndAttach,
  };
}
