import { useCallback } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { SessionDetail, SessionMessage } from "@agent-hud/protocol";
import { displayName, type ChatSessionRow } from "./chat-helpers";
import { buildOutgoingMessage, pickLightModel, type SlashCommandItem } from "./chat-attachments";
import { type ComposerMember } from "./ChatComposer";
import { buildLocalHandoffSummary } from "./session-control-helpers";
import { follow, validChoice } from "./DesktopModelPicker";
import type { useSessionActions } from "./useSessionActions";

export function useMessageDelivery(ctx: ReturnType<typeof useSessionActions>) {
  const {
    action, zh, chatSessions, modelsByClient, setError, setNewSessionReq,
    preparingHandoff, setPreparingHandoff, activeWorktreePath, broadcastMode,
    setBroadcastMode, selectedTargets, setSelectedTargets, reviewTargets, setReviewTargets,
    autoResetMulti, casualMode, setCasualMode, includeContext, includeRoster, choices,
    setSendNotice, binding, setAttsByKey, replyTo, setReplyTo, replyLockedSession,
    setReplyLockedSession, setSending, inputRef, activeChannel, draftKeyRef, draft,
    attachments, setDraftForKey, setDraft, aliases, allSessions, selectedWorkspace, refresh,
    loadModels, members,
  } = ctx;
  const activeBrowseRoot = activeWorktreePath || selectedWorkspace?.path || "";

  const handleStartHandoff = useCallback(
    async (
      client: string,
      sessionId: string,
      title: string | null | undefined,
      folder: string,
      prefetched?: SessionMessage[],
    ) => {
      if (preparingHandoff) return;
      setPreparingHandoff(true);
      try {
        let msgs = prefetched;
        if (!msgs || msgs.length === 0) {
          try {
            const detail = (await action("session_detail", {
              id: sessionId,
              messageTail: true,
              messageLimit: 24,
              callLimit: 1,
            })) as SessionDetail;
            msgs = detail?.messages ?? [];
          } catch {
            msgs = [];
          }
        }
        const summary = buildLocalHandoffSummary({
          title,
          messages: msgs,
          workspaceName: selectedWorkspace?.name ?? null,
          zh,
        });
        const fallbackFolder = activeWorktreePath ?? selectedWorkspace?.path ?? "";
        void loadModels();
        setNewSessionReq({
          folder: folder || fallbackFolder,
          client,
          initialPrompt: summary,
        });
      } finally {
        setPreparingHandoff(false);
      }
    },
    [action, activeWorktreePath, loadModels, preparingHandoff, selectedWorkspace, zh],
  );

  // --- Messaging ---
  const handleSend = async () => {
    const capturedKey = draftKeyRef.current;
    const capturedWsId = selectedWorkspace?.id ?? null;
    const trimmed = draft.trim();
    const curAtts = [...attachments];
    if ((!trimmed && curAtts.length === 0) || binding) return;

    const primaryList = members.filter(
      (m) =>
        selectedTargets.includes(m.id) &&
        m.boundSession &&
        m.boundSession.reachable !== false,
    );
    // If replying to a specific older session of the single selected client, lock onto it!
    const lockedOverride =
      replyLockedSession &&
      primaryList.length <= 1 &&
      selectedTargets.length === 1 &&
      selectedTargets[0] === replyLockedSession.client
        ? chatSessions.find(
            (s) =>
              s.id === replyLockedSession.sessionId &&
              s.client === replyLockedSession.client &&
              s.reachable !== false,
          ) ?? null
        : null;

    if (replyLockedSession && selectedTargets.length === 1 && selectedTargets[0] === replyLockedSession.client && !lockedOverride) {
      setError(
        zh
          ? "被引用消息所属的原会话已离线或不可达，请取消引用或改选其他会话。"
          : "Original session of the quoted message is offline; cancel quote or pick another session.",
      );
      return;
    }

    if (primaryList.length === 0 && !lockedOverride) {
      setError(
        zh
          ? "所选成员当前没有已绑定的在线会话，请在上方点 ▾ 选择会话或「⚡ 极速新开」。"
          : "Selected member(s) have no reachable bound session.",
      );
      return;
    }

    const inMultiPanel = activeChannel === "feed" || broadcastMode;
    const reviewerList = inMultiPanel
      ? members.filter(
          (m) =>
            reviewTargets.includes(m.id) &&
            !selectedTargets.includes(m.id) &&
            m.boundSession &&
            m.boundSession.reachable !== false,
        )
      : [];

    // Strip leading @alias if single target
    let cleanText = trimmed;
    if (primaryList.length === 1 && cleanText.startsWith(`@${primaryList[0].alias} `)) {
      cleanText = cleanText.slice(primaryList[0].alias.length + 2).trim();
    }

    const allRecipients: {
      member: ComposerMember;
      session: ChatSessionRow;
      isReview: boolean;
    }[] = [];
    const seenSession = new Set<string>();
    if (lockedOverride) {
      const m = members.find((x) => x.id === lockedOverride.client);
      if (m) {
        seenSession.add(`${m.id}:${lockedOverride.id}`);
        allRecipients.push({ member: m, session: lockedOverride, isReview: false });
      }
    } else {
      for (const m of primaryList) {
        const key = `${m.id}:${m.boundSession!.id}`;
        if (!seenSession.has(key)) {
          seenSession.add(key);
          allRecipients.push({ member: m, session: m.boundSession!, isReview: false });
        }
      }
    }
    for (const m of reviewerList) {
      const key = `${m.id}:${m.boundSession!.id}`;
      if (!seenSession.has(key)) {
        seenSession.add(key);
        allRecipients.push({ member: m, session: m.boundSession!, isReview: true });
      }
    }

    const isBatch = allRecipients.length > 1;
    const batchId = isBatch
      ? `b-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      : null;
    const primaryAliases = primaryList.map((m) => m.alias);
    const replyRef = replyTo?.id ?? null;

    // Immediately clear draft & attachments for the captured channel so user can keep typing!
    setDraftForKey(capturedKey, "");
    setAttsByKey((prev) => ({ ...prev, [capturedKey]: [] }));
    setReplyTo(null);
    setReplyLockedSession(null);
    if (activeChannel === "feed") {
      // Feed never retains old broadcast recipients after sending.
      setSelectedTargets([]);
      setReviewTargets([]);
    } else if (autoResetMulti && broadcastMode) {
      setBroadcastMode(false);
      setSelectedTargets([activeChannel]);
      setReviewTargets([]);
    } else if (reviewerList.length > 0) {
      setReviewTargets([]);
    }

    setSending(true);
    setSendNotice("");
    const statuses: string[] = [];
    let accepted = false;

    try {
      await Promise.all(
        allRecipients.map(async ({ member, session: sess, isReview }) => {
          const destKey = JSON.stringify([
            selectedWorkspace?.id ?? "__all__",
            activeBrowseRoot,
            member.id,
            sess.id,
          ]);
          const userChoice = validChoice(
            modelsByClient[member.id],
            "send",
            choices[destKey] ?? follow,
          );
          const light = casualMode ? pickLightModel(modelsByClient[member.id]) : null;
          const effModel = userChoice.model || light?.model || null;
          const effEffort = userChoice.effort || light?.effort || null;

          const { wireText, displayText } = buildOutgoingMessage({
            cleanText,
            workspace: selectedWorkspace,
            activeWorktreePath,
            includeContext,
            includeRoster,
            casualMode,
            members,
            recipientClient: member.id,
            attachments: curAtts,
            reviewForAliases: isReview ? primaryAliases : undefined,
            zh,
          });

          try {
            const res = await invoke<{ tracking?: boolean; receipt: { state?: string; reason?: string } }>(
              "native_chat",
              {
                action: "send",
                params: {
                  client: member.id,
                  sessionId: sess.id,
                  workspaceId: capturedWsId,
                  text: wireText,
                  displayText,
                  batchId,
                  role: isReview ? "review" : null,
                  attachments: curAtts,
                  preferSteer: true,
                  replyTo: isReview ? null : replyRef,
                  model: effModel,
                  reasoningEffort: effEffort,
                },
              },
            );
            const st = res?.receipt?.state;
            if (!st || ["failed", "refused", "expired", "cancelled", "interrupted"].includes(st)) {
              statuses.push(
                `${member.alias} · ${res?.receipt?.reason || (zh ? "未接收" : "Refused")}`,
              );
            } else {
              accepted = true;
              const label = res.tracking === false
                ? (zh ? "无法跟踪回复，请查看原会话" : "Cannot track replies. Check the source session.")
                :
                st === "steered"
                  ? zh ? "已插话" : "Steered"
                  : st === "queued"
                    ? zh ? "已排队" : "Queued"
                    : st === "uncertain"
                      ? zh ? "待确认" : "Uncertain"
                      : zh ? "已送达" : "Sent";
              statuses.push(`${member.alias}${isReview ? (zh ? "(复核)" : "(Rev)") : ""} · ${label}`);
            }
          } catch (e) {
            statuses.push(`${member.alias} · ${String(e)}`);
          }
        }),
      );
      if (!accepted) {
        // A late failure must not overwrite typing or attachments from a later edit.
        setDraftForKey(capturedKey, next => next ? draft + "\n" + next : draft);
        setAttsByKey(prev => {
          const added = prev[capturedKey] ?? [];
          const existing = new Set(added.map(x => x.path));
          return { ...prev, [capturedKey]: [...curAtts.filter(x => !existing.has(x.path)), ...added] };
        });
      }
      if (draftKeyRef.current === capturedKey) setSendNotice(statuses.join("   /   "));
      await refresh();
    } finally {
      setSending(false);
    }
  };

  const handleStopSession = async (
    client: string,
    sessionId: string,
    messageId: string,
  ) => {
    if (!isTauri()) return;
    try {
      const res = await invoke<{ ok?: boolean; reason?: string }>("native_chat", {
        action: "stop",
        params: { client, sessionId, messageId },
      });
      setSendNotice(
        res?.ok
          ? `${displayName(client, aliases, zh)} · ${zh ? "已停止生成" : "Stopped"}`
          : res?.reason || (zh ? "停止失败" : "Stop failed"),
      );
      await refresh();
    } catch (e) {
      setSendNotice(String(e));
    }
  };

  const handleSlashCommand = (cmd: SlashCommandItem) => {
    if (cmd.id === "casual") {
      setCasualMode((v) => !v);
      setDraft("");
      setSendNotice(
        !casualMode
          ? zh
            ? "已开启「闲聊省消耗」模式（优先轻量模型 + 纯对话）"
            : "Casual light-chat mode enabled"
          : zh
            ? "已切回正常任务模式"
            : "Back to normal task mode",
      );
    } else if (cmd.id === "review_all") {
      const avail = members
        .filter((m) => m.boundSession && m.boundSession.reachable !== false)
        .map((m) => m.id);
      setBroadcastMode(true);
      if (avail.length > 0) setSelectedTargets(avail);
      setDraft(
        zh
          ? "请各位独立评审当前方案的风险、遗漏与更优建议，简洁列出核心结论即可："
          : "Please independently review risks, gaps, and improvements concisely:",
      );
    } else if (cmd.id === "summarize") {
      setDraft(
        zh
          ? "请简明总结本会话目前的进展、关键结论、改过的文件以及下一步待办。"
          : "Briefly summarize progress, key findings, changed files, and next steps.",
      );
    } else if (cmd.id === "handoff") {
      setDraft("");
      const primary = members.find((m) => m.id === selectedTargets[0]);
      if (primary?.boundSession) {
        const full = allSessions.find((s) => s.id === primary.boundSession!.id);
        void handleStartHandoff(
          primary.id,
          primary.boundSession.id,
          primary.boundSession.title ?? full?.title,
          activeBrowseRoot || primary.boundSession.folder || "",
        );
      }
    }
    inputRef.current?.focus();
  };

  return {
    ...ctx, activeBrowseRoot, handleStartHandoff, handleSend, handleStopSession, handleSlashCommand,
  };
}
