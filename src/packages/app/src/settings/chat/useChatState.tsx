import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Session, WorkspaceItem } from "@agent-hud/protocol";
import { useFormat } from "@agent-hud/ui/format-context";
import { isChinese } from "@agent-hud/ui/format";
import type { SettingsPaneProps } from "../SettingsPrimitives";
import { type ChatRecord, type ChatSessionRow } from "./chat-helpers";
import { type ChatAttachment } from "./chat-attachments";
import { ALL_WORKSPACES_ID, INBOX_WORKSPACE_ID, resolveSeatsForWorkspace } from "./workspace-helpers";
import { type WorkspaceInspect } from "./WorkspaceSidebar";
import { type ClientModelsRow, type StartOfferRow } from "./session-control-helpers";
import { type Choice } from "./DesktopModelPicker";

type CenterTab = "sessions" | "files" | "messages" | "members";

const DRAFTS_STORAGE_KEY = "lerche:ws-drafts-v2";
const CHANNELS_STORAGE_KEY = "lerche:ws-channels-v1";

function loadSavedMap(key: string): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed: unknown = raw && JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([, v]) => typeof v === "string"));
  } catch {
    return {};
  }
}

function migrateDrafts(saved: Record<string, string>, settings: SettingsPaneProps["snapshot"]["settings"]) {
  for (const [legacy, text] of Object.entries(saved)) {
    const at = legacy.lastIndexOf("::");
    if (legacy.startsWith("[") || at < 0) continue;
    const ws = legacy.slice(0, at);
    const channel = legacy.slice(at + 2);
    const seats = resolveSeatsForWorkspace(ws, settings.chatSeats, settings.workspaceSeats);
    const key = JSON.stringify([ws, channel, seats[channel] ?? null]);
    if (!(key in saved)) {
      if (text) saved[key] = text;
      delete saved[legacy];
    }
  }
  return saved;
}

export function useChatState({ snapshot, config, update, action }: SettingsPaneProps) {
  const { language } = useFormat();
  const zh = isChinese(language);
  const mascotStyle = config.botLogos ? (config.mascotStyle ?? "avatar") : "logo";
  const customMascots = config.customMascots ?? {};
  const agLsOn = Boolean(
    (snapshot.settings as unknown as { agentSwitches?: Record<string, boolean> })
      .agentSwitches?.["antigravity.languageServer"],
  );
  const save = useCallback(
    (key: string, value: unknown) => action("set_setting", { key, value }),
    [action],
  );

  // Chat data
  const [messages, setMessages] = useState<ChatRecord[]>([]);
  const [chatSessions, setChatSessions] = useState<ChatSessionRow[]>([]);
  const [startsByClient, setStartsByClient] = useState<Record<string, StartOfferRow>>({});
  const [modelsByClient, setModelsByClient] = useState<Record<string, ClientModelsRow>>({});
  const [loadingModels, setLoadingModels] = useState(false);
  const [pendingIds, setPendingIds] = useState<string[]>([]);
  const [activePendingBySession, setActivePendingBySession] = useState<Record<string, string>>({});
  const [stoppableIds,setStoppableIds]=useState<string[]>([]);
  const [deleteStatus,setDeleteStatus]=useState("");
  const deleting=useRef(false);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newSessionReq, setNewSessionReq] = useState<{
    folder: string;
    client?: string;
    initialPrompt?: string;
  } | null>(null);
  const [newWorkspaceOpen, setNewWorkspaceOpen] = useState(false);
  const [dismissedBloatIds, setDismissedBloatIds] = useState<Record<string, boolean>>({});
  const [preparingHandoff, setPreparingHandoff] = useState(false);
  const [quickStartingClient, setQuickStartingClient] = useState<string | null>(null);

  // Workspace navigation state (default directly to Messages)
  const [selectedWsId, setSelectedWsId] = useState<string>(ALL_WORKSPACES_ID);
  const [activeWorktreePath, setActiveWorktreePath] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<CenterTab>("messages");
  const [inspectByWs, setInspectByWs] = useState<Record<string, WorkspaceInspect>>({});
  const [dismissTriageBanner, setDismissTriageBanner] = useState(false);
  const [dropZoneHover, setDropZoneHover] = useState<"sidebar" | "chat" | null>(null);

  // Workspace header inline editors
  const [renamingWs, setRenamingWs] = useState(false);
  const [wsNameDraft, setWsNameDraft] = useState("");
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");
  const [copiedPath, setCopiedPath] = useState(false);

  // Channel & composer state (channel-isolated drafts & attachments)
  const [channelByWs, setChannelByWs] = useState<Record<string, string>>(() =>
    loadSavedMap(CHANNELS_STORAGE_KEY),
  );
  const [broadcastMode, setBroadcastMode] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedTargets, setSelectedTargets] = useState<string[]>([]);
  const [reviewTargets, setReviewTargets] = useState<string[]>([]);
  const [autoResetMulti, setAutoResetMulti] = useState(true);
  const [casualMode, setCasualMode] = useState(false);
  const [includeContext, setIncludeContext] = useState(true);
  const [includeRoster, setIncludeRoster] = useState(true);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [sendNotice, setSendNotice] = useState("");
  const [binding, setBinding] = useState(false);
  const [rawView, setRawView] = useState(false);
  const [briefView, setBriefViewState] = useState<boolean>(() => {
    try {
      const v = window.localStorage.getItem("lerche:brief-view-v1");
      return v === null ? true : v === "1";
    } catch {
      return true;
    }
  });
  const setBriefView = useCallback((next: boolean | ((v: boolean) => boolean)) => {
    setBriefViewState((prev) => {
      const val = typeof next === "function" ? next(prev) : next;
      try {
        window.localStorage.setItem("lerche:brief-view-v1", val ? "1" : "0");
      } catch {
        // Ignore storage errors
      }
      return val;
    });
  }, []);
  const [rawMsgIds, setRawMsgIds] = useState<Record<string, boolean>>({});
  const [draftsByKey, setDraftsByKey] = useState<Record<string, string>>(() =>
    migrateDrafts(loadSavedMap(DRAFTS_STORAGE_KEY), snapshot.settings),
  );
  const [attsByKey, setAttsByKey] = useState<Record<string, ChatAttachment[]>>({});
  const [replyTo, setReplyTo] = useState<ChatRecord | null>(null);
  const [replyLockedSession, setReplyLockedSession] = useState<{
    client: string;
    sessionId: string;
  } | null>(null);
  const [sending, setSending] = useState(false);

  // Inline UI state
  const [forwardMenuId, setForwardMenuId] = useState<string | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [editingAlias, setEditingAlias] = useState<string | null>(null);
  const [aliasInput, setAliasInput] = useState("");
  const [aliasError, setAliasError] = useState<string | null>(null);

  const catalogTurn = useRef(0);
  const refreshSeqRef = useRef(0);
  const disposedRef = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const userAvatarInputRef = useRef<HTMLInputElement | null>(null);
  const pendingCountRef = useRef(0);
  const modalOpenRef = useRef(false);
  const selectedWsIdRef = useRef(selectedWsId);

  const activeChannel: "feed" | string = channelByWs[selectedWsId] ?? "feed";
  const savedSeatsForDraft=resolveSeatsForWorkspace(selectedWsId,snapshot.settings.chatSeats,snapshot.settings.workspaceSeats);
  const draftKey = JSON.stringify([selectedWsId,activeChannel,replyLockedSession?.sessionId ?? savedSeatsForDraft[activeChannel] ?? null]);
  const draftKeyRef = useRef(draftKey);

  const draft = draftsByKey[draftKey] ?? "";
  const attachments = attsByKey[draftKey] ?? [];

  const setDraftForKey = useCallback(
    (key: string, updater: string | ((prev: string) => string)) => {
      setDraftsByKey((prev) => {
        const cur = prev[key] ?? "";
        const nextVal = typeof updater === "function" ? updater(cur) : updater;
        if (cur === nextVal) return prev;
        const next = { ...prev };
        if (nextVal) next[key] = nextVal;
        else delete next[key];
        try {
          window.localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });
    },
    [],
  );

  const setDraft = useCallback(
    (updater: string | ((prev: string) => string)) => {
      setDraftForKey(draftKeyRef.current, updater);
    },
    [setDraftForKey],
  );

  const setChannelForWs = useCallback((wsId: string, ch: "feed" | string) => {
    setChannelByWs((prev) => {
      if (prev[wsId] === ch) return prev;
      const next = { ...prev, [wsId]: ch };
      try {
        window.localStorage.setItem(CHANNELS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  useEffect(() => {
    selectedWsIdRef.current = selectedWsId;
    draftKeyRef.current = draftKey;
  }, [selectedWsId, draftKey]);

  useEffect(() => {
    modalOpenRef.current = Boolean(newSessionReq || newWorkspaceOpen);
  }, [newSessionReq, newWorkspaceOpen]);

  useEffect(() => {
    pendingCountRef.current = pendingIds.length;
  }, [pendingIds.length]);

  const aliases = snapshot.settings.agentAliases ?? {};
  const savedGlobalSeats = snapshot.settings.chatSeats ?? {};
  const workspaceSeats = snapshot.settings.workspaceSeats ?? {};
  const recordWords = snapshot.settings.chatRecordWords !== false;
  const workspaces: WorkspaceItem[] = snapshot.settings.workspaces ?? [];
  const mounts = snapshot.settings.workspaceMounts ?? {};
  const ignoredPaths = snapshot.settings.workspaceIgnoredPaths ?? [];
  const localToolsUp = snapshot.connection?.localTools?.listening !== false;
  const agentMessagesOn = snapshot.settings.agentMessages !== false;

  const allSessions: Session[] = useMemo(
    () =>
      (snapshot.sessions ?? []).filter(
        (s) =>
          !(
            s.source === "antigravity" &&
            (s.clientId === "antigravity-cli" || s.client === "Antigravity CLI")
          ),
      ),
    [snapshot.sessions],
  );

  const selectedWorkspace = useMemo(
    () => workspaces.find((w) => w.id === selectedWsId) ?? null,
    [workspaces, selectedWsId],
  );
  const workspaceHasFolder = Boolean(selectedWorkspace?.path?.trim());

  useEffect(() => {
    if (
      selectedWsId !== ALL_WORKSPACES_ID &&
      selectedWsId !== INBOX_WORKSPACE_ID &&
      !selectedWorkspace
    ) {
      setSelectedWsId(ALL_WORKSPACES_ID);
      setActiveWorktreePath(null);
    }
    if ((!selectedWorkspace || !workspaceHasFolder) && activeTab === "files") {
      setActiveTab("sessions");
    }
  }, [selectedWsId, selectedWorkspace, workspaceHasFolder, activeTab]);

  return {
    refreshError, setRefreshError, snapshot, update, action, zh, mascotStyle, customMascots, agLsOn, save, messages,
    setMessages, chatSessions, setChatSessions, startsByClient, setStartsByClient,
    modelsByClient, setModelsByClient, loadingModels, setLoadingModels, pendingIds,
    setPendingIds, activePendingBySession, setActivePendingBySession, stoppableIds,
    setStoppableIds, deleteStatus, setDeleteStatus, deleting, previews, setPreviews,
    loading, setLoading, error, setError, newSessionReq, setNewSessionReq, newWorkspaceOpen,
    setNewWorkspaceOpen, dismissedBloatIds, setDismissedBloatIds, preparingHandoff,
    setPreparingHandoff, quickStartingClient, setQuickStartingClient, selectedWsId,
    setSelectedWsId, activeWorktreePath, setActiveWorktreePath, activeTab, setActiveTab,
    inspectByWs, setInspectByWs, dismissTriageBanner, setDismissTriageBanner, dropZoneHover,
    setDropZoneHover, renamingWs, setRenamingWs, wsNameDraft, setWsNameDraft, editingNote,
    setEditingNote, noteDraft, setNoteDraft, copiedPath, setCopiedPath, channelByWs,
    broadcastMode, setBroadcastMode, query, setQuery, selectedTargets, setSelectedTargets,
    reviewTargets, setReviewTargets, autoResetMulti, setAutoResetMulti, casualMode,
    setCasualMode, includeContext, setIncludeContext, includeRoster, setIncludeRoster,
    choices, setChoices, sendNotice, setSendNotice, binding, setBinding, rawView,
    setRawView, briefView, setBriefView, rawMsgIds, setRawMsgIds, attsByKey, setAttsByKey, replyTo, setReplyTo,
    replyLockedSession, setReplyLockedSession, sending, setSending, forwardMenuId,
    setForwardMenuId, highlightId, setHighlightId, editingAlias, setEditingAlias,
    aliasInput, setAliasInput, aliasError, setAliasError, catalogTurn, refreshSeqRef,
    disposedRef, inputRef, userAvatarInputRef, pendingCountRef, modalOpenRef,
    selectedWsIdRef, activeChannel, savedSeatsForDraft, draftKey, draftKeyRef, draft,
    attachments, setDraftForKey, setDraft, setChannelForWs, aliases, savedGlobalSeats,
    workspaceSeats, recordWords, workspaces, mounts, ignoredPaths, localToolsUp,
    agentMessagesOn, allSessions, selectedWorkspace, workspaceHasFolder,
  };
}
