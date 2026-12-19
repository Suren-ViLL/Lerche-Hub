import { useMemo } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { WorkspaceItem } from "@agent-hud/protocol";
import { matchMention, validateAlias, type ChatMember } from "./chat-helpers";
import { type ChatAttachment } from "./chat-attachments";
import { normalizePath, pathKey } from "./workspace-helpers";
import { encodeAvatarFile } from "./chat-avatar-helpers";
import type { useMessageDelivery } from "./useMessageDelivery";

export function useChatActions(ctx: ReturnType<typeof useMessageDelivery>) {
  const {
    activeBrowseRoot,
    update, zh, customMascots, save, messages, setMessages, setDeleteStatus,
    deleting, setError, inspectByWs, broadcastMode,
    selectedTargets, setSelectedTargets, setReviewTargets, setSendNotice, attsByKey,
    setAttsByKey, replyTo, setReplyTo, setReplyLockedSession, setEditingAlias, aliasInput,
    setAliasError, refreshSeqRef, inputRef, userAvatarInputRef, selectedWsIdRef,
    activeChannel, savedSeatsForDraft, draftKeyRef, draft, setDraftForKey,
    setDraft, aliases, workspaces, selectedWorkspace, workspaceHasFolder, refresh, members,
    selectDirect, saveWorkspaces, addAttachmentsForKey, handleInspectAndAttach,
  } = ctx;
  const handlePickFiles = async () => {
    if (!isTauri()) return;
    const targetKey = draftKeyRef.current;
    try {
      const res = await invoke<{ items?: ChatAttachment[] }>("native_workspace", {
        action: "pick_files",
        params: { initialDir: activeBrowseRoot || undefined },
      });
      if (res?.items?.length) addAttachmentsForKey(targetKey, res.items);
    } catch (e) {
      setError(String(e));
    }
  };

  const handlePickFolderAttachment = async () => {
    if (!isTauri()) return;
    const targetKey = draftKeyRef.current;
    try {
      const res = await invoke<{ path?: string | null }>("native_workspace", {
        action: "pick_folder",
        params: {
          title: zh ? "选择要附加的文件夹" : "Attach a folder",
          initialDir: activeBrowseRoot || undefined,
        },
      });
      if (res?.path) await handleInspectAndAttach([res.path], targetKey);
    } catch (e) {
      setError(String(e));
    }
  };

  const handlePasteImage = (file: File) => {
    if (!isTauri()) return;
    const targetKey = draftKeyRef.current;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result ?? "");
      const ext = file.type.split("/")[1] || "png";
      void invoke<{ item?: ChatAttachment }>("native_workspace", {
        action: "save_clipboard_image",
        params: { data: dataUrl, ext },
      })
        .then((res) => {
          if (res?.item) addAttachmentsForKey(targetKey, [res.item]);
        })
        .catch((e) => setError(String(e)));
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveAttachment = (att: ChatAttachment) => {
    const curKey = draftKeyRef.current;
    const targetPathKey = pathKey(att.path);
    const stillUsedInOtherDrafts = Object.entries(attsByKey).some(
      ([k, list]) => k !== curKey && list.some((x) => pathKey(x.path) === targetPathKey),
    );
    const stillUsedInHistory = messages.some((m) =>
      (m.attachments ?? []).some((x) => pathKey(x.path) === targetPathKey),
    );
    setAttsByKey((prev) => ({
      ...prev,
      [curKey]: (prev[curKey] ?? []).filter((x) => x.path !== att.path),
    }));
    if (att.managed && !stillUsedInOtherDrafts && !stillUsedInHistory && isTauri()) {
      void invoke("native_workspace", {
        action: "delete_attachment",
        params: { path: att.path },
      }).catch(() => {});
    }
  };

  const handleUserAvatarFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await encodeAvatarFile(file);
      update({ customMascots: { ...customMascots, user: dataUrl } });
      setSendNotice(zh ? "我的头像已更新" : "Avatar updated");
    } catch (e) {
      setError(String(e));
    } finally {
      if (userAvatarInputRef.current) userAvatarInputRef.current.value = "";
    }
  };

  const handleResetUserAvatar = () => {
    const next = { ...customMascots };
    delete next.user;
    update({ customMascots: next });
  };

  const handleDeleteMsgs = async (ids: string[]) => {
    if (deleting.current || !ids.length) return;
    deleting.current=true;
    setDeleteStatus(zh?"正在删除…":"Deleting…");
    try {
      const result=await invoke<{deleted:boolean}>("native_chat",ids.length===1?
          {action:"delete",params:{id:ids[0]}}:{action:"delete_batch",params:{ids}});
      if(!result.deleted) {
        setDeleteStatus(zh?"消息已变更，请刷新后重试":"Message changed. Refresh and retry.");
      } else {
        ++refreshSeqRef.current;
        setMessages(prev=>prev.filter(m=>!ids.includes(m.id)));
        if(replyTo && ids.includes(replyTo.id)){setReplyTo(null);setReplyLockedSession(null);}
        setDeleteStatus(zh?"已删除本地消息":"Local message deleted");
      }
      await refresh();
    } catch(e){
      setDeleteStatus((zh?"删除失败 · ":"Delete failed · ")+String(e));
    } finally{deleting.current=false;}
  };

  const handleClearMsgs = async () => {
    const ok = window.confirm(
      zh
        ? "确定清空本地保存的所有聊天记录吗？（不会影响各 AI 原生客户端里的对话）"
        : "Clear all locally stored chat history? Native client sessions are not affected.",
    );
    if (!ok) return;
    try {
      await invoke("native_chat", { action: "clear" });
      await refresh();
    } catch (e) {
      setError(String(e));
    }
  };

  const commitRename = async (memberId: string) => {
    const check = validateAlias(aliasInput);
    if (!check.ok) {
      setAliasError(check.error);
      return;
    }
    const next: Record<string, string> = { ...aliases };
    if (check.value) next[memberId] = check.value;
    else delete next[memberId];
    setAliasError(null);
    try {
      await save("agentAliases", next);
      setEditingAlias(null);
    } catch (e) {
      setAliasError(String(e));
    }
  };

  const handleRelocateWorkspace = async (ws: WorkspaceItem) => {
    if (!isTauri()) return;
    try {
      const res = await invoke<{ path?: string | null }>("native_workspace", {
        action: "pick_folder",
        params: {
          title: zh ? "选择要关联的本地文件夹" : "Link local folder",
          initialDir: ws.path || undefined,
        },
      });
      if (!res?.path) return;
      const norm = normalizePath(res.path);
      await saveWorkspaces(
        workspaces.map((w) => (w.id === ws.id ? { ...w, path: norm } : w)),
      );
    } catch (e) {
      setError(String(e));
    }
  };

  const handleOpenFolder = async (path: string) => {
    if (!isTauri() || !path) return;
    try {
      await invoke("native_workspace", { action: "open_folder", params: { path } });
    } catch (e) {
      setError(String(e));
    }
  };

  const handleOpenTerminal = async (path: string) => {
    if (!isTauri() || !path) return;
    try {
      await invoke("native_workspace", { action: "open_terminal", params: { path } });
    } catch (e) {
      setError(String(e));
    }
  };

  const handleOpenAttachmentPath = (fullPath: string, isDir: boolean) => {
    if (isDir) {
      void handleOpenFolder(fullPath);
      return;
    }
    const sep = fullPath.includes("\\") ? "\\" : "/";
    const idx = fullPath.lastIndexOf(sep);
    if (idx > 0) void handleOpenFolder(fullPath.slice(0, idx));
  };

  const activeInspect =
    selectedWorkspace && workspaceHasFolder
      ? inspectByWs[selectedWorkspace.id] ?? null
      : null;


  const handleToggleBroadcastTarget = (clientId: string) => {
    setSelectedTargets((prev) =>
      prev.includes(clientId)
        ? prev.filter((id) => id !== clientId)
        : [...prev, clientId],
    );
    setReviewTargets((prev) => prev.filter((id) => id !== clientId));
  };

  const handleSelectAllTargets = () => {
    const avail = members
      .filter((m) => m.boundSession && m.boundSession.reachable !== false)
      .map((m) => m.id);
    if (avail.length === 0) return;
    const alreadyAll = avail.every((id) => selectedTargets.includes(id));
    setSelectedTargets(alreadyAll ? [] : avail);
    setReviewTargets([]);
  };

  const mention = useMemo(() => matchMention(draft, members), [draft, members]);
  const pickMention = (member: ChatMember) => {
    if (!mention) return;
    const idx = draft.lastIndexOf(mention.token);
    const nextText = idx >= 0 ? `${draft.slice(0, idx)}@${member.alias} ` : draft;
    if (broadcastMode || activeChannel === "feed") {
      setDraft(nextText);
      setSelectedTargets((prev) =>
        prev.includes(member.id) ? prev : [...prev, member.id],
      );
    } else {
      const targetKey = JSON.stringify([selectedWsIdRef.current,member.id,savedSeatsForDraft[member.id]??null]);
      setDraftForKey(draftKeyRef.current, "");
      // Preserve any existing draft in the target channel instead of overwriting it.
      setDraftForKey(targetKey, (prev) =>
        prev.trim() ? `${prev.trimEnd()}\n${nextText}` : nextText,
      );
      selectDirect(member.id);
    }
    inputRef.current?.focus();
  };

  return {
    ...ctx, handlePickFiles, handlePickFolderAttachment, handlePasteImage,
    handleRemoveAttachment, handleUserAvatarFile, handleResetUserAvatar, handleDeleteMsgs,
    handleClearMsgs, commitRename, handleRelocateWorkspace, handleOpenFolder,
    handleOpenTerminal, handleOpenAttachmentPath, activeInspect, activeBrowseRoot,
    handleToggleBroadcastTarget, handleSelectAllTargets, pickMention,
  };
}
