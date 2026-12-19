import { invoke, isTauri } from "@tauri-apps/api/core";
import type { WorkspaceItem } from "@agent-hud/protocol";
import { displayName } from "./chat-helpers";
import { type TeamInitChoice } from "./NewWorkspaceModal";
import { buildDefaultInitPrompt, buildStartPrompt } from "./session-control-helpers";
import type { useWorkspaceActions } from "./useWorkspaceActions";

export function useSessionActions(ctx: ReturnType<typeof useWorkspaceActions>) {
  const {
    zh, save, setError, quickStartingClient, setQuickStartingClient,
    activeWorktreePath, setActiveTab, setSelectedTargets, setSendNotice, binding,
    setBinding, setReplyTo, setReplyLockedSession, setChannelForWs, aliases,
    savedGlobalSeats, workspaceSeats, mounts, selectedWorkspace, refresh, members,
    addWorkspacePath,
  } = ctx;
  const handleMountSession = async (wsId: string, sessionId: string) => {
    const cur = mounts[wsId] ?? [];
    if (cur.includes(sessionId)) return;
    await save("workspaceMounts", { ...mounts, [wsId]: [...cur, sessionId] });
  };

  const handleUnmountSession = async (wsId: string, sessionId: string) => {
    const cur = mounts[wsId] ?? [];
    const nextList = cur.filter((id) => id !== sessionId);
    const nextMounts = { ...mounts };
    if (nextList.length > 0) nextMounts[wsId] = nextList;
    else delete nextMounts[wsId];
    await save("workspaceMounts", nextMounts);
  };

  const bindSeat = async (memberId: string, sessionId: string, explicitWsId?: string) => {
    const targetWsId = explicitWsId ?? selectedWorkspace?.id ?? null;
    if (targetWsId) {
      const curWsSeats = { ...(workspaceSeats[targetWsId] ?? {}) };
      if (sessionId) curWsSeats[memberId] = sessionId;
      else delete curWsSeats[memberId];
      await save("workspaceSeats", {
        ...workspaceSeats,
        [targetWsId]: curWsSeats,
      });
    } else {
      const next: Record<string, string> = { ...savedGlobalSeats };
      if (sessionId) next[memberId] = sessionId;
      else delete next[memberId];
      await save("chatSeats", next);
    }
  };

  const handleSelectSession = async (
    clientId: string,
    sessionId: string,
    needsMount: boolean,
  ) => {
    if (!sessionId || binding) return;
    setBinding(true);
    try {
      if (needsMount && selectedWorkspace) {
        await handleMountSession(selectedWorkspace.id, sessionId);
      }
      await bindSeat(clientId, sessionId);
      // Clear quoted session lock whenever switching the bound session.
      setReplyTo(null);
      setReplyLockedSession(null);
    } catch (e) {
      setError(String(e));
    } finally {
      setBinding(false);
    }
  };

  const saveMountsAndSeatsBatch = async (
    targetWsId: string | null,
    items: { client: string; sessionId: string; bindAsSeat: boolean }[],
  ) => {
    const valid = items.filter((i) => Boolean(i.sessionId));
    if (valid.length === 0) return;
    if (targetWsId) {
      const nextMounts = [...(mounts[targetWsId] ?? [])];
      const nextSeats = { ...(workspaceSeats[targetWsId] ?? {}) };
      let mountsChanged = false;
      let seatsChanged = false;
      for (const item of valid) {
        if (!nextMounts.includes(item.sessionId)) {
          nextMounts.push(item.sessionId);
          mountsChanged = true;
        }
        if (item.bindAsSeat && nextSeats[item.client] !== item.sessionId) {
          nextSeats[item.client] = item.sessionId;
          seatsChanged = true;
        }
      }
      if (mountsChanged) {
        await save("workspaceMounts", { ...mounts, [targetWsId]: nextMounts });
      }
      if (seatsChanged) {
        await save("workspaceSeats", { ...workspaceSeats, [targetWsId]: nextSeats });
      }
    } else {
      const nextSeats = { ...savedGlobalSeats };
      let seatsChanged = false;
      for (const item of valid) {
        if (item.bindAsSeat && nextSeats[item.client] !== item.sessionId) {
          nextSeats[item.client] = item.sessionId;
          seatsChanged = true;
        }
      }
      if (seatsChanged) {
        await save("chatSeats", nextSeats);
      }
    }
  };

  const quickStartOne = async (
    clientId: string,
    ws: WorkspaceItem | null,
    folder: string,
  ): Promise<string | null> => {
    const initPrompt = buildDefaultInitPrompt(ws, folder, zh);
    const finalPrompt = buildStartPrompt(initPrompt, clientId, ws, folder);
    const res = await invoke<{
      ok: boolean;
      state: string;
      reason?: string | null;
      sessionId?: string | null;
    }>("native_chat", {
      action: "start",
      params: {
        client: clientId,
        folder: clientId === "antigravity" ? "" : folder,
        workspacePath: ws?.path || folder || "",
        workspaceId: ws?.id ?? null,
        initOnly: true,
        permission: null,
        model: null,
        reasoningEffort: null,
        text: finalPrompt,
      },
    });
    if (!res?.ok || res.state === "refused") {
      throw new Error(
        res?.reason ||
          (zh ? `无法启动 ${clientId} 会话` : `Failed to start ${clientId}`),
      );
    }
    return res.sessionId ?? null;
  };

  const handleQuickStartClient = async (clientId: string) => {
    if (!isTauri() || quickStartingClient) return;
    const initWs = selectedWorkspace;
    const folder = activeWorktreePath || initWs?.path || "";
    setQuickStartingClient(clientId);
    setSendNotice("");
    try {
      const sid = await quickStartOne(clientId, initWs, folder);
      if (!sid) {
        setSendNotice(
          `${displayName(clientId, aliases, zh)} · ${
            zh
              ? "已发起启动但暂未返回会话 ID，请稍后刷新查看。"
              : "Start requested; session ID not returned yet."
          }`,
        );
        await refresh();
        return;
      }
      await saveMountsAndSeatsBatch(initWs?.id ?? null, [
        { client: clientId, sessionId: sid, bindAsSeat: true },
      ]);
      setSendNotice(
        `${displayName(clientId, aliases, zh)} · ${zh ? "已极速开好并绑定" : "Quick-started & bound"}`,
      );
      await refresh();
    } catch (e) {
      setSendNotice(String(e));
    } finally {
      setQuickStartingClient(null);
    }
  };

  const handleQuickFillMissing = async () => {
    if (!isTauri() || !selectedWorkspace || quickStartingClient) return;
    const initWs = selectedWorkspace;
    const missing = members.filter(
      (m) => ["antigravity", "deepseek", "codex"].includes(m.id) && !m.boundSession,
    );
    if (missing.length === 0) return;
    setQuickStartingClient("__all__");
    setSendNotice("");
    const folder = activeWorktreePath || initWs.path || "";
    try {
      const settled = await Promise.allSettled(
        missing.map(async (m) => ({
          member: m,
          sessionId: await quickStartOne(m.id, initWs, folder),
        })),
      );
      const created: { client: string; sessionId: string; bindAsSeat: boolean }[] = [];
      const results: string[] = [];
      settled.forEach((entry, i) => {
        const m = missing[i];
        if (entry.status === "fulfilled") {
          if (entry.value.sessionId) {
            created.push({
              client: m.id,
              sessionId: entry.value.sessionId,
              bindAsSeat: true,
            });
          }
          results.push(`${m.alias} ✓`);
        } else {
          results.push(`${m.alias} ✗(${String(entry.reason).slice(0, 30)})`);
        }
      });
      await saveMountsAndSeatsBatch(initWs.id, created);
      setSendNotice(results.join("   /   "));
      await refresh();
    } finally {
      setQuickStartingClient(null);
    }
  };

  const handleCreateWorkspaceFromModal = async ({
    name,
    path,
    note,
    team,
  }: {
    name: string;
    path: string;
    note: string;
    team: TeamInitChoice[];
  }) => {
    const ws = await addWorkspacePath(path, name, note);
    if (!ws) return;
    const batchItems: { client: string; sessionId: string; bindAsSeat: boolean }[] = [];
    const notices: string[] = [];

    for (const item of team) {
      if (item.mode === "mount" && item.sessionId) {
        batchItems.push({
          client: item.client,
          sessionId: item.sessionId,
          bindAsSeat: true,
        });
      }
    }

    const quickOnes = team.filter((t) => t.mode === "quick_new");
    if (quickOnes.length > 0 && isTauri()) {
      const settled = await Promise.allSettled(
        quickOnes.map(async (t) => ({
          client: t.client,
          sessionId: await quickStartOne(t.client, ws, path),
        })),
      );
      settled.forEach((entry, i) => {
        const t = quickOnes[i];
        if (entry.status === "fulfilled") {
          if (entry.value.sessionId) {
            batchItems.push({
              client: t.client,
              sessionId: entry.value.sessionId,
              bindAsSeat: true,
            });
          }
          notices.push(`${displayName(t.client, aliases, zh)} ✓`);
        } else {
          notices.push(`${displayName(t.client, aliases, zh)} ✗`);
          setError(String(entry.reason));
        }
      });
    }

    await saveMountsAndSeatsBatch(ws.id, batchItems);
    if (batchItems[0]) {
      setChannelForWs(ws.id, batchItems[0].client);
      setSelectedTargets([batchItems[0].client]);
    }
    setActiveTab("messages");
    if (notices.length > 0) setSendNotice(notices.join("   /   "));
    await refresh();
  };

  return {
    ...ctx, handleMountSession, handleUnmountSession, bindSeat, handleSelectSession,
    saveMountsAndSeatsBatch, handleQuickStartClient, handleQuickFillMissing,
    handleCreateWorkspaceFromModal,
  };
}
