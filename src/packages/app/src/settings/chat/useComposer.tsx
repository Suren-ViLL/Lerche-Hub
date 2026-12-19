import { useEffect, useRef, useState } from "react";
import type { Session, WorkspaceItem } from "@agent-hud/protocol";
import type { MascotStyle } from "@agent-hud/hud/bots/mascots";
import {
  matchSlashCommand,
  pickLightModel,
  type ChatAttachment,
  type SlashCommandItem,
} from "./chat-attachments";
import { matchMention, type ChatMember, type ChatRecord, type ChatSessionRow } from "./chat-helpers";
import { follow, validChoice, type Choice } from "./DesktopModelPicker";
import { type ClientModelsRow } from "./session-control-helpers";

export interface ComposerMember extends ChatMember {
  inWorkspaceSessions: ChatSessionRow[];
  crossWorkspaceSessions: ChatSessionRow[];
  isBorrowedSeat: boolean;
}

export function useComposer({
  zh,
  selectedWorkspace,
  activeBrowseRoot,
  activeChannel,
  broadcastMode,
  members,
  allSessions,
  selectedTargets,
  reviewTargets,
  autoResetMulti,
  casualMode,
  includeContext,
  includeRoster,
  draft,
  attachments,
  replyTo,
  choices,
  modelsByClient,
  loadingModels,
  sending,
  binding,
  quickStartingClient,
  sendNotice,
  agLsOn,
  aliases,
  mascotStyle,
  customMascots,
  dismissedBloatIds,
  preparingHandoff,
  inputRef,
  seatDotClass,
  onSetBroadcastMode,
  onToggleBroadcastTarget,
  onSelectAllTargets,
  onToggleReviewTarget,
  onClearReviewTargets,
  onSetAutoResetMulti,
  onSetCasualMode,
  onSetIncludeContext,
  onSetIncludeRoster,
  onDraftChange,
  onPickMention,
  onSlashCommand,
  onRemoveAttachment,
  onPickFiles,
  onPickFolderAttachment,
  onPasteImage,
  onCancelReply,
  onChangeChoice,
  onRefreshModels,
  onQuickStartClient,
  onOpenCustomNewSession,
  onStartHandoff,
  onDismissBloat,
  onDismissNotice,
  onSend,
}: {
  zh: boolean;
  selectedWorkspace: WorkspaceItem | null;
  activeBrowseRoot: string;
  activeChannel: "feed" | string;
  broadcastMode: boolean;
  members: readonly ComposerMember[];
  allSessions: readonly Session[];
  selectedTargets: readonly string[];
  reviewTargets: readonly string[];
  autoResetMulti: boolean;
  casualMode: boolean;
  includeContext: boolean;
  includeRoster: boolean;
  draft: string;
  attachments: readonly ChatAttachment[];
  replyTo: ChatRecord | null;
  choices: Record<string, Choice>;
  modelsByClient: Record<string, ClientModelsRow>;
  loadingModels: boolean;
  sending: boolean;
  binding: boolean;
  quickStartingClient: string | null;
  sendNotice: string;
  agLsOn: boolean;
  aliases: Record<string, string>;
  mascotStyle: MascotStyle;
  customMascots?: Record<string, string> | null;
  dismissedBloatIds: Record<string, boolean>;
  preparingHandoff: boolean;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  seatDotClass: (member: ChatMember, agLsOn?: boolean) => string;
  onSetBroadcastMode: (v: boolean) => void;
  onToggleBroadcastTarget: (clientId: string) => void;
  onSelectAllTargets: () => void;
  onToggleReviewTarget: (clientId: string) => void;
  onClearReviewTargets: () => void;
  onSetAutoResetMulti: (v: boolean) => void;
  onSetCasualMode: (v: boolean) => void;
  onSetIncludeContext: (v: boolean) => void;
  onSetIncludeRoster: (v: boolean) => void;
  onDraftChange: (v: string) => void;
  onPickMention: (member: ChatMember) => void;
  onSlashCommand: (cmd: SlashCommandItem) => void;
  onRemoveAttachment: (att: ChatAttachment) => void;
  onPickFiles: () => void;
  onPickFolderAttachment: () => void;
  onPasteImage: (file: File) => void;
  onCancelReply: () => void;
  onChangeChoice: (key: string, choice: Choice) => void;
  onRefreshModels: () => void;
  onQuickStartClient: (clientId: string) => void;
  onOpenCustomNewSession: (clientId?: string) => void;
  onStartHandoff: (client: string, sessionId: string, title?: string | null, folder?: string) => void;
  onDismissBloat: (sessionId: string) => void;
  onDismissNotice: () => void;
  onSend: () => void;
}) {
  const [reviewMenuOpen, setReviewMenuOpen] = useState(false);
  const [lightboxItem, setLightboxItem] = useState<ChatAttachment | null>(null);
  const reviewRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!reviewMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (!reviewRef.current?.contains(e.target as Node)) setReviewMenuOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [reviewMenuOpen]);

  const mention = matchMention(draft, members);
  const slashMatches = matchSlashCommand(draft);

  const isFeed = activeChannel === "feed";
  const showMultiPanel = isFeed || broadcastMode;
  const primaryClient = !isFeed ? activeChannel : selectedTargets[0] ?? "";
  const activeMember = primaryClient
    ? members.find((m) => m.id === primaryClient) ?? null
    : null;
  const target = activeMember?.boundSession ?? null;

  const boundReachable = members.filter(
    (m) => m.boundSession && m.boundSession.reachable !== false,
  );
  const allBoundSelected =
    boundReachable.length > 0 &&
    boundReachable.every((m) => selectedTargets.includes(m.id));
  const reviewCandidates = boundReachable.filter(
    (m) => !selectedTargets.includes(m.id),
  );
  const activeReviewers = showMultiPanel
    ? reviewCandidates.filter((m) => reviewTargets.includes(m.id))
    : [];
  const readyPrimaryMembers = members.filter(
    (m) =>
      selectedTargets.includes(m.id) &&
      m.boundSession &&
      m.boundSession.reachable !== false,
  );
  const totalRecipients = readyPrimaryMembers.length + activeReviewers.length;

  const sessionModel = (id?: string) => {
    const s = allSessions.find((row) => row.id === id);
    return s?.modelName || s?.model || undefined;
  };

  const singleMode = !showMultiPanel && Boolean(activeMember);
  const destKey = JSON.stringify([
    selectedWorkspace?.id ?? "__all__",
    activeBrowseRoot,
    primaryClient,
    target?.id,
  ]);
  const lightHint =
    casualMode && primaryClient
      ? pickLightModel(modelsByClient[primaryClient])
      : null;
  const selection = primaryClient
    ? validChoice(modelsByClient[primaryClient], "send", choices[destKey] ?? follow)
    : follow;
  const canSend =
    !binding &&
    (draft.trim().length > 0 || attachments.length > 0) &&
    readyPrimaryMembers.length > 0;

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.kind === "file" && item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          onPasteImage(file);
        }
      }
    }
  };


  return {
    zh, selectedWorkspace, activeBrowseRoot, allSessions, selectedTargets, reviewTargets,
    autoResetMulti, casualMode, includeContext, includeRoster, draft, attachments, replyTo,
    modelsByClient, loadingModels, sending, binding, quickStartingClient, sendNotice,
    agLsOn, aliases, mascotStyle, customMascots, dismissedBloatIds, preparingHandoff,
    inputRef, seatDotClass, onSetBroadcastMode, onToggleBroadcastTarget, onSelectAllTargets,
    onToggleReviewTarget, onClearReviewTargets, onSetAutoResetMulti, onSetCasualMode,
    onSetIncludeContext, onSetIncludeRoster, onDraftChange, onPickMention, onSlashCommand,
    onRemoveAttachment, onPickFiles, onPickFolderAttachment, onCancelReply, onChangeChoice,
    onRefreshModels, onQuickStartClient, onOpenCustomNewSession, onStartHandoff,
    onDismissBloat, onDismissNotice, onSend, reviewMenuOpen, setReviewMenuOpen,
    lightboxItem, setLightboxItem, reviewRef, mention, slashMatches, isFeed, showMultiPanel,
    primaryClient, activeMember, target, boundReachable, allBoundSelected, reviewCandidates,
    activeReviewers, readyPrimaryMembers, totalRecipients, sessionModel, singleMode,
    destKey, lightHint, selection, canSend, handlePaste,
  };
}
