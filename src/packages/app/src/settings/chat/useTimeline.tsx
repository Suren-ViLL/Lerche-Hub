import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MascotStyle } from "@agent-hud/hud/bots/mascots";
import type { ChatAttachment } from "./chat-attachments";
import { groupMessagesForTimeline, type ChatMember, type ChatRecord } from "./chat-helpers";

export function useTimeline({
  zh,
  loading,
  workspaceName,
  visibleMessages,
  byId,
  members,
  aliases,
  mascotStyle,
  customMascots,
  pendingIdSet,
  activePendingBySession, stoppableIds,
  previews,
  sessionStateById,
  rawView,
  briefView = false,
  rawMsgIds,
  feedCount = 0,
  onJumpToFeed,
  highlightId,
  forwardMenuId,
  onToggleRawMsg,
  onSetForwardMenuId,
  onJumpToMessage,
  onStartReply,
  onStartForward,
  onDeleteMsg,
  onStopSession,
  onClickUserAvatar,
  onClickAgentAvatar,
  onOpenAttachmentPath,
}: {
  zh: boolean;
  loading: boolean;
  workspaceName: string | null;
  visibleMessages: readonly ChatRecord[];
  byId: ReadonlyMap<string, ChatRecord>;
  members: readonly ChatMember[];
  aliases: Record<string, string>;
  mascotStyle: MascotStyle;
  customMascots?: Record<string, string> | null;
  pendingIdSet: ReadonlySet<string>;
  stoppableIds: readonly string[];
  activePendingBySession: Record<string, string>;
  previews: Record<string, string>;
  sessionStateById: ReadonlyMap<string, string>;
  rawView: boolean;
  briefView?: boolean;
  rawMsgIds: Record<string, boolean>;
  feedCount?: number;
  onJumpToFeed?: () => void;
  highlightId: string | null;
  forwardMenuId: string | null;
  onToggleRawMsg: (id: string) => void;
  onSetForwardMenuId: (id: string | null) => void;
  onJumpToMessage: (id: string) => void;
  onStartReply: (msg: ChatRecord) => void;
  onStartForward: (msg: ChatRecord, dest: ChatMember) => void;
  onDeleteMsg: (ids: string[]) => void;
  onStopSession: (client: string, sessionId: string, messageId: string) => void;
  onClickUserAvatar: () => void;
  onClickAgentAvatar: (clientId: string) => void;
  onOpenAttachmentPath: (path: string, isDir: boolean) => void;
}) {
  const streamRef = useRef<HTMLDivElement | null>(null);
  const prevCountRef = useRef(0);
  const atBottomRef = useRef(true);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const [unreadWhileUp, setUnreadWhileUp] = useState(0);
  const [lightboxItem, setLightboxItem] = useState<ChatAttachment | null>(null);
  const [expandedInitIds, setExpandedInitIds] = useState<Record<string, boolean>>({});

  const items = useMemo(() => groupMessagesForTimeline(visibleMessages), [visibleMessages]);

  const scrollToBottom = (smooth = true) => {
    const el = streamRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
    setShowScrollBtn(false);
    setUnreadWhileUp(0);
    atBottomRef.current = true;
  };

  useEffect(() => {
    const el = streamRef.current;
    if (!el) return;
    const total = visibleMessages.length;
    if (total > prevCountRef.current) {
      if (atBottomRef.current) {
        el.scrollTop = el.scrollHeight;
      } else {
        setUnreadWhileUp((n) => n + (total - prevCountRef.current));
      }
    }
    prevCountRef.current = total;
  }, [visibleMessages.length]);

  // Raw text and quote expansion can move the last row's controls below
  // the composer. Keep the bottom pinned only when the reader was there.
  useLayoutEffect(() => {
    const el = streamRef.current;
    if (el && atBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [previews, rawView, rawMsgIds, expandedInitIds]);

  const handleScroll = () => {
    const el = streamRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = dist < 96;
    atBottomRef.current = nearBottom;
    setShowScrollBtn(!nearBottom);
    if (nearBottom) setUnreadWhileUp(0);
  };


  return {
    zh, loading, workspaceName, byId, members, aliases, mascotStyle, customMascots,
    pendingIdSet, activePendingBySession, stoppableIds, previews, sessionStateById, rawView,
    briefView, rawMsgIds, feedCount, onJumpToFeed, highlightId, forwardMenuId, onToggleRawMsg, onSetForwardMenuId,
    onJumpToMessage, onStartReply, onStartForward, onDeleteMsg, onStopSession,
    onClickUserAvatar, onClickAgentAvatar, onOpenAttachmentPath, streamRef, showScrollBtn,
    unreadWhileUp, lightboxItem, setLightboxItem, expandedInitIds, setExpandedInitIds,
    items, scrollToBottom, handleScroll,
  };
}
