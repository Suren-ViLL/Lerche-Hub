import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { Check, FolderOpen, Send, Sparkles, X } from "lucide-react";
import type { WorkspaceItem } from "@agent-hud/protocol";
import { Button } from "@agent-hud/ui/components/button";
import type { MascotStyle } from "@agent-hud/hud/bots/mascots";
import { displayName } from "./chat-helpers";
import { AgentAvatar } from "./AgentAvatar";
import {
  buildDefaultInitPrompt,
  buildStartPrompt,
  type ClientModelsRow,
  type StartOfferRow,
} from "./session-control-helpers";
import { DesktopModelPicker, validChoice } from "./DesktopModelPicker";

const START_CLIENTS = ["codex", "deepseek", "antigravity"] as const;

export function NewSessionModal({
  zh,
  workspace,
  targetFolder,
  initialClient,
  initialPrompt,
  aliases,
  mascotStyle,
  customMascots,
  modelsByClient,
  startsByClient,
  loadingModels,
  refresh,
  onClose,
  onCreatedBatch,
}: {
  zh: boolean;
  workspace: WorkspaceItem | null;
  targetFolder: string;
  initialClient?: string;
  initialPrompt?: string;
  aliases: Record<string, string>;
  mascotStyle: MascotStyle;
  customMascots?: Record<string, string> | null;
  modelsByClient: Record<string, ClientModelsRow>;
  startsByClient: Record<string, StartOfferRow>;
  loadingModels: boolean;
  refresh: () => void;
  onClose: () => void;
  onCreatedBatch: (result: {
    workspaceId: string | null;
    items: { client: string; sessionId: string | null; state: string }[];
    bindAsSeat: boolean;
  }) => void | Promise<void>;
}) {
  const firstClient =
    initialClient && START_CLIENTS.includes(initialClient as (typeof START_CLIENTS)[number])
      ? initialClient
      : "deepseek";
  const [selectedClients, setSelectedClients] = useState<string[]>([firstClient]);
  const client = selectedClients[0] ?? "deepseek";
  const defaultInitPrompt = buildDefaultInitPrompt(workspace, targetFolder, zh);
  const [model, setModel] = useState<string>("");
  const [effort, setEffort] = useState<string>("");
  const [permission, setPermission] = useState<string>("");
  const [prompt, setPrompt] = useState<string>(
    initialPrompt?.trim() ? initialPrompt : defaultInitPrompt,
  );
  const [bindSeat, setBindSeat] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingSave, setPendingSave] = useState<{
    workspaceId: string | null;
    items: { client: string; sessionId: string | null; state: string }[];
    bindAsSeat: boolean;
  } | null>(null);

  const modelRow = modelsByClient[client];
  const startOffer = startsByClient[client];
  const selection = validChoice(modelRow, "start", { model, effort });
  const permissionOptions = startOffer?.permissions ?? [];

  useEffect(() => {
    setModel("");
    setEffort("");
    const defPerm =
      permissionOptions.find((p) => p.default)?.id ??
      permissionOptions[0]?.id ??
      "";
    setPermission(defPerm);
    setError(null);
  }, [client, permissionOptions.length]);

  useEffect(() => {
    setEffort("");
  }, [model]);

  const toggleClient = (c: string) => {
    setSelectedClients((prev) => {
      if (prev.includes(c)) {
        return prev.length > 1 ? prev.filter((x) => x !== c) : prev;
      }
      return [...prev, c];
    });
  };

  const handleSubmit = async () => {
    if (submitting || !isTauri()) return;
    setSubmitting(true);
    setError(null);
    if (pendingSave) {
      try {
        await onCreatedBatch(pendingSave);
        setPendingSave(null);
        onClose();
      } catch (e) {
        setError(
          `${zh ? "会话已创建，但绑定保存失败，请重试保存：" : "Sessions created, save failed — retry save: "}${String(e)}`,
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }
    const capturedWsId = workspace?.id ?? null;
    const effectivePrompt = prompt.trim() || defaultInitPrompt;
    const isInitOnly = !initialPrompt?.trim() && effectivePrompt === defaultInitPrompt;
    const targets = [...selectedClients];
    const isSingle = targets.length === 1;

    try {
      const settled = await Promise.allSettled(
        targets.map(async (c) => {
          const finalPrompt = buildStartPrompt(
            effectivePrompt,
            c,
            workspace,
            targetFolder,
          );
          const res = await invoke<{
            ok: boolean;
            state: string;
            reason?: string | null;
            sessionId?: string | null;
          }>("native_chat", {
            action: "start",
            params: {
              client: c,
              folder: c === "antigravity" ? "" : targetFolder,
              workspacePath: workspace?.path || targetFolder || "",
              workspaceId: capturedWsId,
              initOnly: isInitOnly,
              permission: isSingle ? permission || null : null,
              model: isSingle ? selection.model || null : null,
              reasoningEffort: isSingle ? selection.effort || null : null,
              text: finalPrompt,
            },
          });
          if (!res?.ok || res.state === "refused") {
            throw new Error(res?.reason || (zh ? "未能启动" : "Failed to start"));
          }
          return {
            client: c,
            sessionId: res.sessionId ?? null,
            state: res.state,
          };
        }),
      );

      const created: { client: string; sessionId: string | null; state: string }[] = [];
      const failedClients: string[] = [];
      const errors: string[] = [];

      settled.forEach((entry, i) => {
        const c = targets[i];
        if (entry.status === "fulfilled") {
          created.push(entry.value);
        } else {
          failedClients.push(c);
          errors.push(`${displayName(c, aliases, zh)}: ${String(entry.reason)}`);
        }
      });

      if (created.length > 0) {
        const batch = {
          workspaceId: capturedWsId,
          items: created,
          bindAsSeat: bindSeat,
        };
        try {
          await onCreatedBatch(batch);
          setPendingSave(null);
        } catch (saveErr) {
          setPendingSave(batch);
          setError(
            `${zh ? "会话已创建，但绑定保存失败，请点击重试保存（不会重复新建）：" : "Created, save failed — retry save only: "}${String(saveErr)}`,
          );
          return;
        }
      }

      if (errors.length > 0) {
        // Keep ONLY failed clients selected so retrying never duplicates succeeded ones.
        setSelectedClients(failedClients);
        setError(
          created.length > 0
            ? `${zh ? "部分成功，已保留失败项以便重试：" : "Partially succeeded; retry failed only: "}${errors.join(" · ")}`
            : errors.join("\n"),
        );
        return;
      }
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="ws-modal-backdrop"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="ws-modal-card">
        <div className="ws-modal-head">
          <div className="ws-modal-title">
            <Sparkles size={14} />
            <strong>{zh ? "新建工作区会话（可多选并发）" : "New Workspace Session"}</strong>
          </div>
          <button
            type="button"
            className="ws-icon-btn"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close"
          >
            <X size={14} />
          </button>
        </div>

        <div className="ws-modal-body">
          <div className="ws-modal-field">
            <label>
              {zh
                ? "选择智能体（可一次勾选多个同时创建）"
                : "Target Agent(s) (multi-select supported)"}
            </label>
            <div className="ws-modal-agent-row">
              {START_CLIENTS.map((c) => {
                const active = selectedClients.includes(c);
                return (
                  <button
                    key={c}
                    type="button"
                    className={`ws-modal-agent-chip ${active ? "is-active" : ""}`}
                    onClick={() => toggleClient(c)}
                  >
                    <AgentAvatar
                      source={c}
                      size={20}
                      mascotStyle={mascotStyle}
                      customMascots={customMascots}
                    />
                    <span>
                      {c === "codex" && !aliases[c]
                        ? "Codex · GPT"
                        : displayName(c, aliases, zh)}
                    </span>
                    {active && <Check size={12} />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="ws-modal-field">
            <label>{zh ? "目标目录" : "Working Folder"}</label>
            <div className="ws-modal-path-box">
              <FolderOpen size={12} />
              <span title={targetFolder || workspace?.path || ""}>
                {targetFolder ||
                  workspace?.path ||
                  (zh ? "无目录协作空间 · 使用各客户端默认任务目录" : "Folderless space · client default")}
              </span>
              {selectedClients.includes("antigravity") && (
                <em className="ws-modal-path-hint">
                  {zh
                    ? "Antigravity 桌面端自动带入上下文并挂载"
                    : "Antigravity attaches context & mounts"}
                </em>
              )}
            </div>
          </div>

          {selectedClients.length === 1 && (
            <div className="ws-modal-grid">
              <div className="ws-modal-field">
                <label>{zh ? "模型选择" : "Model"}</label>
                <DesktopModelPicker
                  zh={zh}
                  client={client}
                  row={modelRow}
                  mode="start"
                  value={selection}
                  onChange={(v) => {
                    setModel(v.model);
                    setEffort(v.effort);
                  }}
                  loading={loadingModels}
                  refresh={refresh}
                  disabled={submitting}
                />
              </div>

              {permissionOptions.length > 0 && (
                <div className="ws-modal-field">
                  <label>{zh ? "执行权限" : "Permission"}</label>
                  <select
                    className="ws-select"
                    value={permission}
                    onChange={(e) => setPermission(e.target.value)}
                  >
                    {permissionOptions.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          <div className="ws-modal-field">
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <label>
                {zh
                  ? "首句提示词（默认仅开会话，不执行任务）"
                  : "Initial Prompt (init-only by default)"}
              </label>
              {prompt.trim() !== defaultInitPrompt && (
                <button
                  type="button"
                  className="ws-link-btn"
                  style={{ fontSize: 11 }}
                  onClick={() => setPrompt(defaultInitPrompt)}
                >
                  {zh ? "恢复仅开会话" : "Reset to init-only"}
                </button>
              )}
            </div>
            <textarea
              className="ws-modal-textarea"
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                  e.preventDefault();
                  void handleSubmit();
                }
              }}
              placeholder={defaultInitPrompt}
              autoFocus
            />
          </div>

          <label className="ws-modal-checkbox">
            <input
              type="checkbox"
              checked={bindSeat}
              onChange={(e) => setBindSeat(e.target.checked)}
            />
            <span>
              {zh
                ? "创建后自动挂载到当前空间，并设为对应 AI 的本区席位"
                : "Auto-mount to this workspace and bind as active seat"}
            </span>
          </label>

          {error && <div className="chat-error-banner">{error}</div>}
        </div>

        <div className="ws-modal-foot">
          <Button
            size="sm"
            variant="outline"
            disabled={submitting}
            onClick={onClose}
          >
            {zh ? "取消" : "Cancel"}
          </Button>
          <Button
            size="sm"
            variant="default"
            disabled={submitting}
            onClick={() => void handleSubmit()}
          >
            <Send size={12} />
            {submitting
              ? zh
                ? "正在创建…"
                : "Starting…"
              : selectedClients.length > 1
                ? zh
                  ? `并发创建 ${selectedClients.length} 个会话`
                  : `Create ${selectedClients.length} Sessions`
                : zh
                  ? "创建会话"
                  : "Create Session"}
          </Button>
        </div>
      </div>
    </div>
  );
}
