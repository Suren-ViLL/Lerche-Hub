import { useEffect, useMemo, useRef, useState } from "react";
import type { Session, WorkspaceItem } from "@agent-hud/protocol";
import type { MascotStyle } from "@agent-hud/hud/bots/mascots";
import type { ChatMember, ChatSessionRow } from "./chat-helpers";
import type { ComposerMember } from "./ChatComposer";

const CORE_ORDER = ["antigravity", "deepseek", "codex"];

export function shortMemberLabel(m: ChatMember): string {
  if (m.hasAlias) return m.alias;
  if (m.id === "deepseek") return "DeepSeek";
  if (m.id === "codex") return "Codex · GPT";
  return m.alias;
}

export function useChannelMenu({
  zh,
  selectedWorkspace,
  activeChannel,
  members,
  allSessions,
  binding,
  quickStartingClient,
  agLsOn,
  mascotStyle,
  customMascots,
  seatDotClass,
  onSelectFeed,
  onSelectDirect,
  onSelectSession,
  onQuickStartClient,
  onQuickFillMissing,
  onOpenCustomNewSession,
}: {
  zh: boolean;
  selectedWorkspace: WorkspaceItem | null;
  activeChannel: "feed" | string;
  members: readonly ComposerMember[];
  allSessions: readonly Session[];
  binding: boolean;
  quickStartingClient: string | null;
  agLsOn: boolean;
  mascotStyle: MascotStyle;
  customMascots?: Record<string, string> | null;
  seatDotClass: (member: ChatMember, agLsOn?: boolean) => string;
  onSelectFeed: () => void;
  onSelectDirect: (clientId: string) => void;
  onSelectSession: (clientId: string, sessionId: string, needsMount: boolean) => void;
  onQuickStartClient: (clientId: string) => void;
  onQuickFillMissing: () => void;
  onOpenCustomNewSession: (clientId?: string) => void;
}) {
  const [sessionMenuClient, setSessionMenuClient] = useState<string | null>(null);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [sessionQuery, setSessionQuery] = useState("");
  const barRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!sessionMenuClient && !addMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (!barRef.current?.contains(e.target as Node)) {
        setSessionMenuClient(null);
        setAddMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [sessionMenuClient, addMenuOpen]);

  // Visible tabs: bound seats, stale saved seats (so user sees warning & can rebind),
  // plus whichever member is currently active. Everything else tucks into ＋.
  const visibleMembers = useMemo(
    () =>
      members.filter(
        (m) =>
          Boolean(m.boundSession) ||
          Boolean(m.staleSavedSeatId) ||
          m.id === activeChannel,
      ),
    [members, activeChannel],
  );

  const hiddenMembers = useMemo(
    () =>
      members.filter(
        (m) =>
          !m.boundSession && !m.staleSavedSeatId && m.id !== activeChannel,
      ),
    [members, activeChannel],
  );

  const unboundCoreCount = useMemo(
    () =>
      members.filter(
        (m) => CORE_ORDER.includes(m.id) && !m.boundSession,
      ).length,
    [members],
  );

  const sessionModels = useMemo(
    () => new Map(allSessions.map(row => [row.id, row.modelName || row.model || ""])),
    [allSessions],
  );
  const sessionModel = (id?: string) => id ? sessionModels.get(id) ?? "" : "";

  const openSessionPicker = (clientId: string) => {
    setAddMenuOpen(false);
    setSessionQuery("");
    setSessionMenuClient((prev) => (prev === clientId ? null : clientId));
  };

  const filterSessionList = (list: readonly ChatSessionRow[]) => {
    const q = sessionQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((s) =>
      `${s.title ?? ""} ${s.id} ${s.folder ?? ""} ${sessionModel(s.id)}`
        .toLowerCase()
        .includes(q),
    );
  };

  const activeMenuMember = sessionMenuClient
    ? members.find((m) => m.id === sessionMenuClient) ?? null
    : null;


  return {
    zh, selectedWorkspace, activeChannel, binding, quickStartingClient, agLsOn, mascotStyle,
    customMascots, seatDotClass, onSelectFeed, onSelectDirect, onSelectSession,
    onQuickStartClient, onQuickFillMissing, onOpenCustomNewSession, sessionMenuClient,
    setSessionMenuClient, addMenuOpen, setAddMenuOpen, sessionQuery, setSessionQuery,
    barRef, visibleMembers, hiddenMembers, unboundCoreCount, sessionModel,
    openSessionPicker, filterSessionList, activeMenuMember,
  };
}
