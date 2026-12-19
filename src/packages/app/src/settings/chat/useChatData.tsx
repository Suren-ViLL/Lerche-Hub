import { useCallback, useEffect } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { WorkspaceItem } from "@agent-hud/protocol";
import { type ChatRecord, type ChatSessionRow } from "./chat-helpers";
import { type WorkspaceInspect } from "./WorkspaceSidebar";
import { type ClientModelsRow, type StartOfferRow } from "./session-control-helpers";
import type { useChatState } from "./useChatState";

interface ChatListPayload {
  stoppableIds?: string[];
  messages: ChatRecord[];
  sessions: ChatSessionRow[];
  starts?: StartOfferRow[];
  pendingIds?: string[];
  activePendingBySession?: Record<string, string>;
  previews?: Record<string, string>;
  aliases?: Record<string, string>;
  seats?: Record<string, string>;
  recordWords?: boolean;
}

export function useChatData(ctx: ReturnType<typeof useChatState>) {
  const {
    setMessages, setChatSessions, setStartsByClient, setModelsByClient,
    setLoadingModels, setPendingIds,
    setActivePendingBySession, setStoppableIds, setPreviews,
    setLoading, setRefreshError, setInspectByWs, catalogTurn, refreshSeqRef, disposedRef,
    pendingCountRef, workspaces,
  } = ctx;
  const refresh = useCallback(async () => {
    if (!isTauri()) {
      setLoading(false);
      return;
    }
    const seq = ++refreshSeqRef.current;
    try {
      const payload = await invoke<ChatListPayload>("native_chat", {
        action: "list",
      });
      if (disposedRef.current || seq !== refreshSeqRef.current) return;
      setMessages(payload.messages ?? []);
      setChatSessions(payload.sessions ?? []);
      setPendingIds(payload.pendingIds ?? []);
      setActivePendingBySession(payload.activePendingBySession ?? {});
      setStoppableIds(payload.stoppableIds??[]);
      setPreviews(payload.previews ?? {});
      if (Array.isArray(payload.starts)) {
        const map: Record<string, StartOfferRow> = {};
        for (const s of payload.starts) {
          if (s?.client) map[s.client] = s;
        }
        setStartsByClient(map);
      }
      setRefreshError(null);
    } catch (e) {
      if (!disposedRef.current && seq === refreshSeqRef.current) {
        setRefreshError(String(e));
      }
    } finally {
      if (!disposedRef.current && seq === refreshSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  const loadModels = useCallback(async () => {
    if (!isTauri()) return;
    const turn = ++catalogTurn.current;
    setLoadingModels(true);
    try {
      const res = await invoke<{ clients?: ClientModelsRow[] }>("native_chat", {
        action: "models",
      });
      const map: Record<string, ClientModelsRow> = {};
      for (const row of res?.clients ?? []) {
        if (row?.client) map[row.client] = row;
      }
      if (turn === catalogTurn.current) setModelsByClient(map);
    } catch {
      // Keep previous catalog on transient error
    } finally {
      if (turn === catalogTurn.current) setLoadingModels(false);
    }
  }, []);

  useEffect(() => {
    void loadModels();
  }, [loadModels]);

  const inspectOne = useCallback(async (ws: Pick<WorkspaceItem,"id"|"path">) => {
    if (!isTauri() || !ws.path?.trim()) return;
    try {
      const res = await invoke<WorkspaceInspect>("native_workspace", {
        action: "inspect",
        params: { path: ws.path },
      });
      setInspectByWs((prev) => ({ ...prev, [ws.id]: res }));
    } catch {
      // Ignore transient inspect errors
    }
  }, []);

  const workspacePaths=JSON.stringify(workspaces.map(w=>[w.id,w.path]));
  const inspectAll = useCallback(async () => {
    if (!isTauri()) return;
    const pairs=JSON.parse(workspacePaths) as [string,string][];
    for (const [id,path] of pairs) { if(disposedRef.current) break; if(path) await inspectOne({id,path}); }
  }, [workspacePaths, inspectOne]);

  // Dynamic refresh: 1.5s while pending replies are streaming, 6s when idle (disposed-guarded)
  useEffect(() => {
    disposedRef.current = false;
    void refresh();
    if (!isTauri()) {
      return () => {
        disposedRef.current = true;
      };
    }
    let unlisten: (() => void) | null = null;
    let closed = false;
    let eventTimer = 0;
    void listen("chat:updated", () => {
      if (closed || eventTimer) return;
      eventTimer = window.setTimeout(() => {
        eventTimer = 0;
        if (!closed) void refresh();
      }, 60);
    }).then((fn) => {
      if (closed) fn();
      else unlisten = fn;
    });
    let timerId = 0;
    const scheduleNext = () => {
      if (closed) return;
      const delay = pendingCountRef.current > 0 ? 1500 : 6000;
      timerId = window.setTimeout(() => {
        if (disposedRef.current) return;
        void refresh().finally(() => {
          if (!closed) scheduleNext();
        });
      }, delay);
    };
    scheduleNext();
    return () => {
      disposedRef.current = true;
      closed = true;
      window.clearTimeout(eventTimer);
      window.clearTimeout(timerId);
      unlisten?.();
    };
  }, [refresh]);

  useEffect(() => {
    void inspectAll();
  }, [inspectAll]);

  return {
    ...ctx, refresh, loadModels, inspectOne, inspectAll,
  };
}
