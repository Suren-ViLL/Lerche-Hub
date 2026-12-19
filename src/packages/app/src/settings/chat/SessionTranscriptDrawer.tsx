import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  MessageSquare,
  RefreshCw,
  Sparkles,
  Star,
  Wrench,
  X,
} from "lucide-react";
import type {
  NativeMethod,
  Session,
  SessionDetail,
  SessionMessage,
} from "@agent-hud/protocol";
import { Button } from "@agent-hud/ui/components/button";
import type { MascotStyle } from "@agent-hud/hud/bots/mascots";
import { displayName, folderLabel } from "./chat-helpers";
import { AgentAvatar } from "./AgentAvatar";
import { formatTokenShort } from "./workspace-helpers";
import { assessSessionBloat, groupTranscriptItems } from "./session-control-helpers";
import { NaturalMessage } from "./NaturalMessage";

function formatShortClock(iso: string | null, zh: boolean): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  if (d.toDateString() === new Date().toDateString()) return `${hh}:${mm}`;
  const mon = d.getMonth() + 1;
  const day = d.getDate();
  return zh ? `${mon}月${day}日 ${hh}:${mm}` : `${mon}/${day} ${hh}:${mm}`;
}

export function SessionTranscriptDrawer({
  zh,
  session,
  aliases,
  isBoundSeat,
  mascotStyle,
  customMascots,
  action,
  onClose,
  onSetSeat,
  onJumpToMessage,
  onHandoffNewSession,
  onOpenNative,
}: {
  zh: boolean;
  session: Session;
  aliases: Record<string, string>;
  isBoundSeat: boolean;
  mascotStyle: MascotStyle;
  customMascots?: Record<string, string> | null;
  action: (method: NativeMethod, params?: Record<string, unknown>) => Promise<unknown>;
  onClose: () => void;
  onSetSeat?: () => void;
  onJumpToMessage?: () => void;
  onHandoffNewSession?: (messages: SessionMessage[]) => void;
  onOpenNative?: () => void;
}) {
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [messages, setMessages] = useState<SessionMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showRaw, setShowRaw] = useState(false);
  const [rawBlockIds, setRawBlockIds] = useState<Record<string, boolean>>({});
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const seqRef = useRef(0);

  const loadLatest = useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = (await action("session_detail", {
        id: session.id,
        messageTail: true,
        messageLimit: 80,
        callLimit: 20,
      })) as SessionDetail;
      if (seqRef.current !== seq) return;
      setDetail(res);
      setMessages(res?.messages ?? []);
      window.requestAnimationFrame(() => {
        if (scrollRef.current) {
          scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
      });
    } catch (e) {
      if (seqRef.current === seq) {
        setError(String(e));
      }
    } finally {
      if (seqRef.current === seq) {
        setLoading(false);
      }
    }
  }, [action, session.id]);

  useEffect(() => {
    void loadLatest();
  }, [loadLatest]);

  const loadAllFromStart = async () => {
    if (loadingMore) return;
    const seq = ++seqRef.current;
    setLoadingMore(true);
    setError(null);
    try {
      const res = (await action("session_detail", {
        id: session.id,
        messageCursor: 0,
        messageLimit: 240,
        callLimit: 20,
      })) as SessionDetail;
      if (seqRef.current !== seq) return;
      setDetail(res);
      setMessages(res?.messages ?? []);
    } catch (e) {
      if (seqRef.current === seq) setError(String(e));
    } finally {
      if (seqRef.current === seq) setLoadingMore(false);
    }
  };

  const blocks = useMemo(() => groupTranscriptItems(messages), [messages]);
  const clientName = displayName(session.source, aliases);
  const bloat = useMemo(() => assessSessionBloat(session, zh), [session, zh]);

  const handleCopy = (id: string, text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1400);
    });
  };

  return (
    <aside
      className="ws-transcript-drawer"
      aria-label={zh ? "会话对话回看" : "Session conversation"}
    >
      <div className="ws-transcript-head">
        <div className="ws-transcript-title-row">
          <AgentAvatar
            source={session.source}
            size={28}
            mascotStyle={mascotStyle}
            customMascots={customMascots}
          />
          <div className="ws-transcript-title-text">
            <strong title={session.title ?? session.id}>
              {session.title?.trim() || session.id}
            </strong>
            <div className="ws-transcript-meta">
              <span>{clientName}</span>
              {session.model && <span>· {session.model}</span>}
              {session.tokens != null && session.tokens > 0 && (
                <span>· {formatTokenShort(session.tokens)}</span>
              )}
              {session.cwd && (
                <span title={session.cwd}>· {folderLabel(session.cwd)}</span>
              )}
            </div>
          </div>
          <button
            type="button"
            className="ws-icon-btn"
            onClick={() => void loadLatest()}
            title={zh ? "刷新对话" : "Refresh"}
          >
            <RefreshCw size={12} className={loading ? "ws-spin" : ""} />
          </button>
          <button
            type="button"
            className="ws-icon-btn"
            onClick={onClose}
            title={zh ? "关闭" : "Close"}
          >
            <X size={13} />
          </button>
        </div>

        <div className="ws-transcript-actions">
          {onSetSeat && (
            <Button
              size="xs"
              variant={isBoundSeat ? "secondary" : "outline"}
              disabled={isBoundSeat}
              onClick={onSetSeat}
            >
              <Star size={11} />
              {isBoundSeat
                ? zh
                  ? "已是本区席位"
                  : "Active seat"
                : zh
                  ? "设为本区席位"
                  : "Set as seat"}
            </Button>
          )}
          {onJumpToMessage && (
            <Button size="xs" variant="default" onClick={onJumpToMessage}>
              <MessageSquare size={11} />
              {zh ? "发消息给它" : "Message"}
            </Button>
          )}
          {onHandoffNewSession && (
            <Button
              size="xs"
              variant={bloat.bloated ? "default" : "outline"}
              onClick={() => onHandoffNewSession(messages)}
              title={
                zh
                  ? "零额外 Token：提取最近要点预填进新会话，断开旧长上下文省额度"
                  : "Zero-token local handoff into a fresh lightweight session"
              }
            >
              <Sparkles size={11} />
              {bloat.bloated
                ? zh
                  ? `带摘要换新 (${bloat.metricLabel})`
                  : `Fresh handoff (${bloat.metricLabel})`
                : zh
                  ? "带摘要换新"
                  : "Handoff"}
            </Button>
          )}
          {onOpenNative && (
            <Button size="xs" variant="outline" onClick={onOpenNative}>
              <ExternalLink size={11} />
              {zh ? "打开原端" : "Open"}
            </Button>
          )}
          <Button
            size="xs"
            variant={showRaw ? "secondary" : "outline"}
            onClick={() => setShowRaw((v) => !v)}
            title={
              showRaw
                ? zh
                  ? "切换为自然语言纯净对话"
                  : "Switch to clean natural language"
                : zh
                  ? "切换查看完整原文与工具细节"
                  : "View raw text and tool details"
            }
          >
            {showRaw
              ? zh
                ? "原文"
                : "Raw"
              : zh
                ? "自然语言"
                : "Clean"}
          </Button>
        </div>
      </div>

      <div className="ws-transcript-body" ref={scrollRef}>
        {error && <div className="chat-error-banner">{error}</div>}
        {detail?.messageNotice && (
          <div className="ws-transcript-notice">{detail.messageNotice}</div>
        )}
        {!loading && detail && detail.messagesComplete === false && (
          <div className="ws-transcript-more">
            <Button
              size="xs"
              variant="outline"
              disabled={loadingMore}
              onClick={() => void loadAllFromStart()}
            >
              {loadingMore
                ? zh
                  ? "加载中…"
                  : "Loading…"
                : zh
                  ? "加载更早的完整记录"
                  : "Load earlier messages"}
            </Button>
          </div>
        )}
        {loading && blocks.length === 0 ? (
          <div className="ws-sub-empty">
            {zh ? "正在读取会话原文…" : "Loading conversation…"}
          </div>
        ) : blocks.length === 0 ? (
          <div className="ws-sub-empty">
            {zh
              ? "这条会话暂无可读对话文本（可能是刚新建、已清理日志或由原客户端加密存储）。"
              : "No readable transcript messages found for this session."}
          </div>
        ) : (
          blocks.map((block) =>
            block.kind === "tools" ? (
              <details key={block.id} className="ws-transcript-tools">
                <summary>
                  <ChevronRight size={11} className="ws-tool-chev" />
                  <Wrench size={11} />
                  <span>
                    {showRaw
                      ? zh
                        ? `调用了 ${block.items.length} 个工具：${block.items
                            .slice(0, 3)
                            .map((i) => i.name)
                            .join("、")}${block.items.length > 3 ? "…" : ""}`
                        : `${block.items.length} tool step${block.items.length > 1 ? "s" : ""}: ${block.items
                            .slice(0, 3)
                            .map((i) => i.name)
                            .join(", ")}${block.items.length > 3 ? "…" : ""}`
                      : zh
                        ? `已执行 ${block.items.length} 步操作 · 点击查看`
                        : `Completed ${block.items.length} action${block.items.length > 1 ? "s" : ""} · Click to inspect`}
                  </span>
                </summary>
                <div className="ws-transcript-tools-list">
                  {block.items.map((tool) => (
                    <div key={tool.id} className="ws-transcript-tool-item">
                      <strong>{tool.name}</strong>
                      {tool.detail && <pre>{tool.detail}</pre>}
                    </div>
                  ))}
                </div>
              </details>
            ) : (
              <div
                key={block.id}
                className={`ws-transcript-msg is-${block.role}`}
              >
                <div className="ws-transcript-msg-head">
                  <span>
                    {block.role === "user"
                      ? zh
                        ? "我"
                        : "You"
                      : block.role === "assistant"
                        ? clientName
                        : zh
                          ? "系统"
                          : "System"}
                  </span>
                  {block.timestamp && (
                    <time>{formatShortClock(block.timestamp, zh)}</time>
                  )}
                  {!showRaw && (
                    <button
                      type="button"
                      className="ws-msg-copy-btn"
                      onClick={() =>
                        setRawBlockIds((prev) => ({
                          ...prev,
                          [block.id]: !prev[block.id],
                        }))
                      }
                      title={
                        rawBlockIds[block.id]
                          ? zh
                            ? "切回自然语言"
                            : "Clean view"
                          : zh
                            ? "查看原文"
                            : "View raw"
                      }
                    >
                      {rawBlockIds[block.id]
                        ? zh
                          ? "人话"
                          : "Clean"
                        : zh
                          ? "原文"
                          : "Raw"}
                    </button>
                  )}
                  <button
                    type="button"
                    className="ws-msg-copy-btn"
                    onClick={() => handleCopy(block.id, block.text)}
                    title={zh ? "复制内容" : "Copy"}
                  >
                    {copiedId === block.id ? (
                      <Check size={10} />
                    ) : (
                      <Copy size={10} />
                    )}
                  </button>
                </div>
                <div className="ws-transcript-msg-text">
                  <NaturalMessage
                    text={block.text}
                    zh={zh}
                    showRaw={showRaw || Boolean(rawBlockIds[block.id])}
                  />
                </div>
              </div>
            ),
          )
        )}
      </div>
    </aside>
  );
}
