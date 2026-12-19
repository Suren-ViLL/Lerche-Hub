import { useCallback, useEffect, useMemo } from "react";
import {
  buildMembers,
  filterMessagesForChannel,
  type ChatRecord,
  type ChatSessionRow,
} from "./chat-helpers";
import {
  ALL_WORKSPACES_ID,
  INBOX_WORKSPACE_ID,
  discoverCandidateFolders,
  isUnassignedSession,
  messageBelongsToWorkspace,
  partitionSessionsForWorkspace,
  resolveSeatsForWorkspace,
  sessionMatchKind,
} from "./workspace-helpers";
import { type WorkspaceStats } from "./WorkspaceSidebar";
import { type ComposerMember } from "./ChatComposer";
import type { useChatData } from "./useChatData";

export function useWorkspaceChannels(ctx: ReturnType<typeof useChatData>) {
  const {
    messages, chatSessions, pendingIds, setDeleteStatus, selectedWsId, inspectByWs,
    channelByWs, broadcastMode, setBroadcastMode, query, setQuery,
    setSelectedTargets, setReviewTargets, setSendNotice, setReplyTo,
    replyLockedSession, setReplyLockedSession, selectedWsIdRef, activeChannel,
    setChannelForWs, aliases, savedGlobalSeats, workspaceSeats, workspaces, mounts,
    ignoredPaths, allSessions, selectedWorkspace,
  } = ctx;
  const worktreesByWs = useMemo(() => {
    const out: Record<string, string[]> = {};
    for (const [id, info] of Object.entries(inspectByWs)) {
      if (info?.worktrees?.length) {
        out[id] = info.worktrees.map((w) => w.path);
      }
    }
    return out;
  }, [inspectByWs]);

  const reachableIds = useMemo(() => {
    const set = new Set<string>();
    for (const s of chatSessions) {
      if (s.reachable !== false) set.add(s.id);
    }
    return set;
  }, [chatSessions]);

  const statsByWs = useMemo(() => {
    const map: Record<string, WorkspaceStats> = {};
    for (const ws of workspaces) {
      let total = 0;
      let running = 0;
      let reachable = 0;
      for (const s of allSessions) {
        if (sessionMatchKind(s, ws, mounts, worktreesByWs[ws.id])) {
          total += 1;
          if (s.state === "running" || s.state === "waiting") running += 1;
          if (reachableIds.has(s.id)) reachable += 1;
        }
      }
      map[ws.id] = { total, running, reachable };
    }
    return map;
  }, [workspaces, allSessions, mounts, worktreesByWs, reachableIds]);

  const inboxSessions = useMemo(
    () =>
      allSessions.filter((s) =>
        isUnassignedSession(s, workspaces, mounts, worktreesByWs),
      ),
    [allSessions, workspaces, mounts, worktreesByWs],
  );

  const scopedSessions = useMemo(() => {
    if (selectedWsId === ALL_WORKSPACES_ID) return allSessions;
    if (selectedWsId === INBOX_WORKSPACE_ID) return inboxSessions;
    if (!selectedWorkspace) return allSessions;
    return allSessions.filter((s) =>
      Boolean(
        sessionMatchKind(
          s,
          selectedWorkspace,
          mounts,
          worktreesByWs[selectedWorkspace.id],
        ),
      ),
    );
  }, [selectedWsId, selectedWorkspace, allSessions, inboxSessions, mounts, worktreesByWs]);

  const scopedSessionIdSet = useMemo(
    () => new Set(scopedSessions.map((s) => s.id)),
    [scopedSessions],
  );

  const discovered = useMemo(() => {
    const combined = [
      ...allSessions.map((s) => ({
        id: s.id,
        cwd: s.cwd,
        state: s.state,
        updatedAt: s.updatedAt,
      })),
      ...chatSessions.map((s) => ({
        id: s.id,
        folder: s.folder,
        state: s.state,
        updatedAt: s.updatedAt,
      })),
    ];
    return discoverCandidateFolders(combined, workspaces, ignoredPaths);
  }, [allSessions, chatSessions, workspaces, ignoredPaths]);

  const effectiveSeats = useMemo(
    () => resolveSeatsForWorkspace(selectedWsId, savedGlobalSeats, workspaceSeats),
    [selectedWsId, savedGlobalSeats, workspaceSeats],
  );

  const rawMembers = useMemo(
    () => buildMembers(chatSessions, messages, aliases, effectiveSeats),
    [chatSessions, messages, aliases, effectiveSeats],
  );

  const seatMembers: ComposerMember[] = useMemo(() => {
    const strict = Boolean(selectedWorkspace);
    return rawMembers.map((m) => {
      const { inWorkspace, crossWorkspace } = partitionSessionsForWorkspace(
        m.sessions,
        scopedSessionIdSet,
        strict,
      );
      if (!strict) {
        return {
          ...m,
          inWorkspaceSessions: inWorkspace,
          crossWorkspaceSessions: crossWorkspace,
          isBorrowedSeat: false,
        };
      }
      const explicitId = effectiveSeats[m.id]?.trim();
      let bound: ChatSessionRow | null = null;
      let isBorrowedSeat = false;
      let staleSavedSeatId: string | null = null;
      if (explicitId) {
        const localHit = inWorkspace.find((s) => s.id === explicitId);
        if (localHit) {
          bound = localHit;
        } else {
          const crossHit = crossWorkspace.find((s) => s.id === explicitId);
          if (crossHit) {
            bound = crossHit;
            isBorrowedSeat = true;
          } else {
            // Explicit binding is offline/missing: NEVER silently redirect to another session!
            staleSavedSeatId = explicitId;
          }
        }
      } else if (inWorkspace.length > 0) {
        bound =
          inWorkspace.find((s) => s.reachable === true) ??
          inWorkspace.find((s) => s.reachable !== false) ??
          inWorkspace[0];
      }
      return {
        ...m,
        boundSession: bound,
        staleSavedSeatId,
        inWorkspaceSessions: inWorkspace,
        crossWorkspaceSessions: crossWorkspace,
        isBorrowedSeat,
      };
    });
  }, [rawMembers, selectedWorkspace, scopedSessionIdSet, effectiveSeats]);

  const members = useMemo(()=> !replyLockedSession ? seatMembers : seatMembers.map(m=>{
    if(m.id!==replyLockedSession.client)return m;
    const original=m.sessions.find(row=>row.id===replyLockedSession.sessionId)??null;
    return {...m,boundSession:original,staleSavedSeatId:original?null:replyLockedSession.sessionId};
  }),[replyLockedSession,seatMembers]);
  const pendingIdSet = useMemo(() => new Set(pendingIds), [pendingIds]);
  const sessionStateById = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of allSessions) map.set(s.id, s.state);
    return map;
  }, [allSessions]);

  // Atomic channel/target switchers
  const selectDirect = useCallback(
    (clientId: string, opts?: { keepReply?: boolean }) => {
      setDeleteStatus("");setQuery("");
      setChannelForWs(selectedWsIdRef.current, clientId);
      setBroadcastMode(false);
      setSelectedTargets([clientId]);
      setReviewTargets([]);
      if (!opts?.keepReply) {
        setReplyTo(null);
        setReplyLockedSession(null);
      }
    },
    [setChannelForWs],
  );

  const selectFeed = useCallback(() => {
    setDeleteStatus("");setQuery("");
    setChannelForWs(selectedWsIdRef.current, "feed");
    setBroadcastMode(false);
    setSelectedTargets([]);
    setReviewTargets([]);
    setReplyTo(null);
    setReplyLockedSession(null);
  }, [setChannelForWs]);

  // Reset transient state when switching workspace, and restore its remembered channel
  useEffect(() => {
    setBroadcastMode(false);
    setReviewTargets([]);
    setReplyTo(null);
    setReplyLockedSession(null);
    setDeleteStatus("");
    setQuery("");
    setSendNotice("");
    const saved = channelByWs[selectedWsId];
    if (saved && saved !== "feed") {
      setSelectedTargets([saved]);
    } else {
      // Both "feed" and unvisited workspaces start with no auto-selected recipients.
      setSelectedTargets([]);
    }
  }, [selectedWsId]);

  // First-time auto-pick: if workspace has no saved channel yet, pick first bound reachable seat
  useEffect(() => {
    if (channelByWs[selectedWsId] !== undefined) return;
    const firstReady =
      members.find((m) => m.boundSession && m.boundSession.reachable !== false) ??
      members.find((m) => m.boundSession);
    if (firstReady) {
      setChannelForWs(selectedWsId, firstReady.id);
      setSelectedTargets([firstReady.id]);
    }
  }, [selectedWsId, channelByWs, members, setChannelForWs]);

  // Keep selectedTargets synced to activeChannel when NOT in broadcast mode
  useEffect(() => {
    if (broadcastMode) return;
    if (activeChannel !== "feed") {
      setSelectedTargets((prev) =>
        prev.length === 1 && prev[0] === activeChannel ? prev : [activeChannel],
      );
    }
  }, [activeChannel, broadcastMode]);

  const workspaceMessages = useMemo(() => {
    if (selectedWsId === ALL_WORKSPACES_ID) return messages;
    if (selectedWsId === INBOX_WORKSPACE_ID) {
      return messages.filter(
        (m) =>
          scopedSessionIdSet.has(m.fromSessionId) ||
          scopedSessionIdSet.has(m.toSessionId),
      );
    }
    if (!selectedWorkspace) return messages;
    return messages.filter((m) =>
      messageBelongsToWorkspace(
        m,
        selectedWorkspace,
        scopedSessionIdSet,
        worktreesByWs[selectedWorkspace.id],
      ),
    );
  }, [
    messages,
    selectedWsId,
    selectedWorkspace,
    scopedSessionIdSet,
    worktreesByWs,
  ]);

  const activeChannelMember = useMemo(
    () =>
      activeChannel === "feed"
        ? null
        : members.find((m) => m.id === activeChannel) ?? null,
    [activeChannel, members],
  );

  const visibleMessages = useMemo(
    () =>
      filterMessagesForChannel(workspaceMessages, {
        channel: activeChannel,
        boundSessionId:
          activeChannelMember?.boundSession?.id ??
          activeChannelMember?.staleSavedSeatId ??
          null,
        query,
        aliases,
      }),
    [workspaceMessages, activeChannel, activeChannelMember, query, aliases],
  );

  const byId = useMemo(() => {
    const map = new Map<string, ChatRecord>();
    for (const m of messages) map.set(m.id, m);
    return map;
  }, [messages]);

  return {
    ...ctx, statsByWs, inboxSessions, scopedSessions, discovered, members, pendingIdSet,
    sessionStateById, selectDirect, selectFeed, workspaceMessages, visibleMessages, byId,
  };
}
