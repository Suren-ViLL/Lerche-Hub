import { isTauri } from "@tauri-apps/api/core";
import {
  AlertTriangle,
  AtSign,
  Check,
  Columns2,
  ExternalLink,
  Eye,
  FileCode2,
  GitCompare,
  RefreshCw,
  Save,
  X,
} from "lucide-react";
import { Button } from "@agent-hud/ui/components/button";
import { formatBytes } from "./workspace-helpers";
import { buildFileQuote } from "./editor-helpers";
import { CodeMirrorEditor, CodeMirrorMerge } from "./CodeMirrorEditor";
import type { useFileTree } from "./useFileTree";
import { defaultModeFor } from "./file-editor-helpers";

export function FilePreview({ ctx }: { ctx: ReturnType<typeof useFileTree> }) {
  const {
    zh, onQuoteFile, dark, tabs, activeRel, setActiveRel, selection, setSelection,
    htmlPreviewUrl, htmlRefreshKey, setHtmlRefreshKey, activeTab, updateTab, switchMode,
    saveTab, closeTab, isDirty, isMd, isHtml, isSvg, handleOpenInSystem, renderedMd,
    quoteLabel,
  } = ctx;
  return (
        <div className="ws-file-preview">
          {tabs.length > 0 && (
            <div className="ws-editor-tabs">
              {tabs.map((tab) => {
                const tabDirty = tab.draftContent !== tab.savedContent;
                return (
                  <div
                    key={tab.rel}
                    className={`ws-editor-tab ${
                      tab.rel === activeRel ? "is-active" : ""
                    }`}
                    title={tab.rel}
                    onClick={() => {
                      setActiveRel(tab.rel);
                      setSelection(null);
                    }}
                  >
                    <span className="ws-editor-tab-name">{tab.name}</span>
                    {tabDirty && <span className="ws-tab-dirty" />}
                    <button
                      type="button"
                      className="ws-tab-close"
                      aria-label="Close tab"
                      onClick={(e) => {
                        e.stopPropagation();
                        closeTab(tab.rel);
                      }}
                    >
                      <X size={11} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {!activeTab ? (
            <div className="ws-sub-empty">
              {zh
                ? "点击左侧文件即可使用内置 CodeMirror 6 编辑器查看、编辑代码，实时分屏预览 Markdown / SVG / 图片，并排对比 Git Diff，或选中代码行一键 @引用 发给 AI。"
                : "Select a file on the left to preview, edit with CodeMirror 6, compare Git Diff, or quote lines to an agent."}
            </div>
          ) : activeTab.loading ? (
            <div className="ws-sub-empty">
              {zh ? "正在加载文件…" : "Loading file…"}
            </div>
          ) : activeTab.error ? (
            <div style={{ padding: 12 }}>
              <div className="chat-error-banner">{activeTab.error}</div>
            </div>
          ) : (
            <>
              {/* Active file toolbar */}
              <div className="ws-preview-head">
                <div className="ws-preview-meta">
                  <strong title={activeTab.rel}>{activeTab.rel}</strong>
                  <span>{formatBytes(activeTab.size)}</span>
                  {activeTab.truncated && (
                    <span className="chat-state-pill">
                      {zh ? "大文件只读（前 200 KB）" : "Read-only (>1 MB)"}
                    </span>
                  )}
                  {activeTab.savedNotice && (
                    <span className="ws-live-pill">
                      <Check size={10} /> {zh ? "已保存" : "Saved"}
                    </span>
                  )}
                  {activeTab.syncedNotice && (
                    <span className="ws-mount-pill">
                      {zh ? "已同步外部/AI 改动" : "Synced external edit"}
                    </span>
                  )}
                </div>

                <div className="ws-editor-actions">
                  {activeTab.kind === "text" && (
                    <div className="ws-segmented ws-mini-seg">
                      {isMd || isHtml ? (
                        <>
                          <button
                            type="button"
                            className={activeTab.mode === "edit" ? "is-active" : ""}
                            onClick={() => switchMode(activeTab.rel, "edit")}
                          >
                            <FileCode2 size={11} /> {zh ? "源码" : "Code"}
                          </button>
                          <button
                            type="button"
                            className={activeTab.mode === "split" ? "is-active" : ""}
                            onClick={() => switchMode(activeTab.rel, "split")}
                          >
                            <Columns2 size={11} /> {zh ? "分屏" : "Split"}
                          </button>
                          <button
                            type="button"
                            className={activeTab.mode === "preview" ? "is-active" : ""}
                            onClick={() => switchMode(activeTab.rel, "preview")}
                          >
                            <Eye size={11} /> {zh ? "预览" : "Preview"}
                          </button>
                        </>
                      ) : isSvg ? (
                        <>
                          <button
                            type="button"
                            className={activeTab.mode === "preview" ? "is-active" : ""}
                            onClick={() => switchMode(activeTab.rel, "preview")}
                          >
                            <Eye size={11} /> {zh ? "预览" : "Preview"}
                          </button>
                          <button
                            type="button"
                            className={activeTab.mode === "edit" ? "is-active" : ""}
                            onClick={() => switchMode(activeTab.rel, "edit")}
                          >
                            <FileCode2 size={11} /> {zh ? "源码" : "Code"}
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className={activeTab.mode === "edit" ? "is-active" : ""}
                          onClick={() => switchMode(activeTab.rel, "edit")}
                        >
                          <FileCode2 size={11} /> {zh ? "编辑" : "Edit"}
                        </button>
                      )}
                      <button
                        type="button"
                        className={activeTab.mode === "diff" ? "is-active" : ""}
                        onClick={() => switchMode(activeTab.rel, "diff")}
                        title={zh ? "对比 Git HEAD 差异" : "Git Diff vs HEAD"}
                      >
                        <GitCompare size={11} /> Diff
                      </button>
                    </div>
                  )}

                  {activeTab.editable && (
                    <Button
                      size="xs"
                      variant={isDirty ? "default" : "outline"}
                      disabled={!isDirty || activeTab.saving}
                      onClick={() => void saveTab(activeTab.rel, false)}
                      title="Ctrl+S"
                    >
                      <Save size={11} />
                      {activeTab.saving
                        ? zh
                          ? "保存中…"
                          : "Saving…"
                        : zh
                          ? "保存"
                          : "Save"}
                    </Button>
                  )}

                  {isTauri() && (isHtml || activeTab.kind !== "text") && (
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => void handleOpenInSystem(activeTab.rel)}
                      title={
                        isHtml
                          ? zh
                            ? "用系统默认浏览器打开（支持外部 CSS/JS 资源）"
                            : "Open in default browser"
                          : zh
                            ? "用系统默认应用打开"
                            : "Open externally"
                      }
                    >
                      <ExternalLink size={11} />
                      {isHtml ? (zh ? "浏览器" : "Browser") : (zh ? "外部打开" : "Open")}
                    </Button>
                  )}

                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() =>
                      onQuoteFile(buildFileQuote(activeTab.rel, selection))
                    }
                    title={
                      zh
                        ? "把文件路径（或当前选中代码行）引用到消息输入框"
                        : "Quote file or selected lines into chat"
                    }
                  >
                    <AtSign size={11} />
                    {quoteLabel}
                  </Button>
                </div>
              </div>

              {/* Optimistic concurrency conflict bar (AI/external edit vs unsaved local edit) */}
              {activeTab.conflict && (
                <div className="ws-conflict-bar">
                  <AlertTriangle size={13} />
                  <span>
                    {zh
                      ? "检测到外部（或 AI）刚修改了此文件，为防止覆盖已暂停保存："
                      : "File changed externally (or by an agent):"}
                  </span>
                  <button
                    type="button"
                    className="chat-act-btn is-primary"
                    onClick={() => switchMode(activeTab.rel, "conflict")}
                  >
                    <GitCompare size={11} /> {zh ? "并排合并" : "Merge Diff"}
                  </button>
                  <button
                    type="button"
                    className="chat-act-btn"
                    onClick={() =>
                      updateTab(activeTab.rel, (t) => ({
                        ...t,
                        hash: t.conflict?.diskHash ?? t.hash,
                        savedContent: t.conflict?.diskContent ?? t.savedContent,
                        draftContent: t.conflict?.diskContent ?? t.draftContent,
                        conflict: null,
                        mode: defaultModeFor(t.rel, t.kind),
                      }))
                    }
                  >
                    {zh ? "采用磁盘最新" : "Load Disk"}
                  </button>
                  <button
                    type="button"
                    className="chat-act-btn is-danger"
                    onClick={() => void saveTab(activeTab.rel, true)}
                  >
                    {zh ? "强制覆盖保存" : "Overwrite"}
                  </button>
                </div>
              )}

              {/* Workbench body */}
              <div className="ws-preview-body">
                {activeTab.kind === "image" && activeTab.dataUrl && (
                  <div className="ws-image-preview">
                    <img src={activeTab.dataUrl} alt={activeTab.rel} />
                  </div>
                )}

                {activeTab.kind === "binary" && (
                  <div className="ws-sub-empty">
                    {activeTab.reason ||
                      (zh
                        ? "该文件暂不支持直接预览"
                        : "Binary file cannot be previewed")}
                  </div>
                )}

                {activeTab.kind === "text" &&
                  activeTab.mode === "conflict" &&
                  activeTab.conflict && (
                    <div className="ws-merge-wrap">
                      <div className="ws-merge-legend">
                        <span>{zh ? "左侧：磁盘 / AI 最新版本（只读）" : "Left: Disk / AI version"}</span>
                        <span>{zh ? "右侧：你的当前编辑（可点箭头合并后 Ctrl+S 覆盖保存）" : "Right: Your buffer (editable)"}</span>
                      </div>
                      <CodeMirrorMerge
                        rel={activeTab.rel}
                        original={activeTab.conflict.diskContent}
                        modified={activeTab.draftContent}
                        dark={dark}
                        onChange={(next) =>
                          updateTab(activeTab.rel, (t) => ({
                            ...t,
                            draftContent: next,
                          }))
                        }
                        onSave={() => void saveTab(activeTab.rel, true)}
                      />
                    </div>
                  )}

                {activeTab.kind === "text" && activeTab.mode === "diff" && (
                  <div className="ws-merge-wrap">
                    {!activeTab.gitDiff?.loaded ? (
                      <div className="ws-sub-empty">
                        {zh ? "正在读取 Git HEAD 对比…" : "Loading Git HEAD…"}
                      </div>
                    ) : !activeTab.gitDiff.isGit ? (
                      <div className="ws-sub-empty">
                        {zh
                          ? "当前工作区不是 Git 仓库，无法对比 HEAD。"
                          : "Not a Git repository."}
                      </div>
                    ) : !activeTab.gitDiff.tracked ? (
                      <div className="ws-sub-empty">
                        {zh
                          ? "该文件是未跟踪的新文件（HEAD 中尚无历史版本）。"
                          : "Untracked file (no HEAD version yet)."}
                      </div>
                    ) : (
                      <>
                        <div className="ws-merge-legend">
                          <span>{zh ? "左侧：Git HEAD 版本（只读）" : "Left: Git HEAD"}</span>
                          <span>{zh ? "右侧：当前内容（可直接编辑并 Ctrl+S 保存）" : "Right: Working copy (editable)"}</span>
                        </div>
                        <CodeMirrorMerge
                          rel={activeTab.rel}
                          original={activeTab.gitDiff.headContent ?? ""}
                          modified={activeTab.draftContent}
                          readOnly={!activeTab.editable}
                          dark={dark}
                          onChange={(next) =>
                            updateTab(activeTab.rel, (t) => ({
                              ...t,
                              draftContent: next,
                            }))
                          }
                          onSave={() => void saveTab(activeTab.rel, false)}
                        />
                      </>
                    )}
                  </div>
                )}

                {activeTab.kind === "text" && activeTab.mode === "edit" && (
                  <CodeMirrorEditor
                    rel={activeTab.rel}
                    value={activeTab.draftContent}
                    readOnly={!activeTab.editable}
                    dark={dark}
                    onChange={(next) =>
                      updateTab(activeTab.rel, (t) => ({
                        ...t,
                        draftContent: next,
                      }))
                    }
                    onSave={() => void saveTab(activeTab.rel, false)}
                    onSelectionChange={setSelection}
                  />
                )}

                {activeTab.kind === "text" &&
                  activeTab.mode === "split" &&
                  (isMd || isHtml) && (
                    <div className="ws-md-split">
                      <div className="ws-md-pane">
                        <CodeMirrorEditor
                          rel={activeTab.rel}
                          value={activeTab.draftContent}
                          readOnly={!activeTab.editable}
                          dark={dark}
                          onChange={(next) =>
                            updateTab(activeTab.rel, (t) => ({
                              ...t,
                              draftContent: next,
                            }))
                          }
                          onSave={() => void saveTab(activeTab.rel, false)}
                          onSelectionChange={setSelection}
                        />
                      </div>
                      {isMd ? (
                        <div
                          className="ws-md-preview"
                          dangerouslySetInnerHTML={{ __html: renderedMd }}
                        />
                      ) : (
                        <div className="ws-html-preview-wrap">
                          <div className="ws-html-preview-bar">
                            <span title={htmlPreviewUrl ?? undefined}>
                              {zh
                                ? "本地预览服务（完整支持相对 CSS / JS / 图片 / 音效，已隔离系统权限）"
                                : "Local loopback preview (full CSS / JS / assets, isolated from app IPC)"}
                            </span>
                            <button
                              type="button"
                              className="ws-icon-btn"
                              onClick={() => setHtmlRefreshKey((k) => k + 1)}
                              title={zh ? "重新加载预览" : "Reload preview"}
                            >
                              <RefreshCw size={11} />
                            </button>
                          </div>
                          {htmlPreviewUrl ? (
                            <iframe
                              key={`${activeTab.rel}:${htmlRefreshKey}`}
                              className="ws-html-iframe"
                              title={activeTab.rel}
                              sandbox="allow-scripts allow-same-origin allow-forms allow-modals"
                              src={`${htmlPreviewUrl}?_r=${htmlRefreshKey}`}
                            />
                          ) : (
                            <div className="ws-sub-empty">
                              {zh ? "正在启动本地预览服务…" : "Starting local preview…"}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                {activeTab.kind === "text" && activeTab.mode === "preview" && (
                  isMd ? (
                    <div
                      className="ws-md-preview"
                      dangerouslySetInnerHTML={{ __html: renderedMd }}
                    />
                  ) : isHtml ? (
                    <div className="ws-html-preview-wrap">
                      <div className="ws-html-preview-bar">
                        <span title={htmlPreviewUrl ?? undefined}>
                          {zh
                            ? "本地预览服务（完整支持相对 CSS / JS / 图片 / 音效，已隔离系统权限）"
                            : "Local loopback preview (full CSS / JS / assets, isolated from app IPC)"}
                        </span>
                        <button
                          type="button"
                          className="ws-icon-btn"
                          onClick={() => setHtmlRefreshKey((k) => k + 1)}
                          title={zh ? "重新加载预览" : "Reload preview"}
                        >
                          <RefreshCw size={11} />
                        </button>
                      </div>
                      {htmlPreviewUrl ? (
                        <iframe
                          key={`${activeTab.rel}:${htmlRefreshKey}`}
                          className="ws-html-iframe"
                          title={activeTab.rel}
                          sandbox="allow-scripts allow-same-origin allow-forms allow-modals"
                          src={`${htmlPreviewUrl}?_r=${htmlRefreshKey}`}
                        />
                      ) : (
                        <div className="ws-sub-empty">
                          {zh ? "正在启动本地预览服务…" : "Starting local preview…"}
                        </div>
                      )}
                    </div>
                  ) : isSvg && activeTab.svgDataUrl ? (
                    <div className="ws-image-preview">
                      <img src={activeTab.svgDataUrl} alt={activeTab.rel} />
                    </div>
                  ) : (
                    <CodeMirrorEditor
                      rel={activeTab.rel}
                      value={activeTab.draftContent}
                      readOnly={!activeTab.editable}
                      dark={dark}
                      onChange={(next) =>
                        updateTab(activeTab.rel, (t) => ({
                          ...t,
                          draftContent: next,
                        }))
                      }
                      onSave={() => void saveTab(activeTab.rel, false)}
                      onSelectionChange={setSelection}
                    />
                  )
                )}
              </div>
            </>
          )}
        </div>
  );
}
