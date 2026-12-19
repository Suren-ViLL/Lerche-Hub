import { useRef, useState } from "react";
import { RotateCcw, Upload } from "lucide-react";
import { modePatch } from "../../lib/mode-patch";
import type { Snapshot } from "@agent-hud/protocol";
import { restsInNotch, type HUDConfig } from "@agent-hud/hud/model";
import { BotMark } from "@agent-hud/hud/BotMark";
import { mascotKey, mascotRingColor, type MascotStyle } from "@agent-hud/hud/bots/mascots";
import { isChinese } from "@agent-hud/ui/format";
import { useFormat } from "@agent-hud/ui/format-context";
import { Button } from "@agent-hud/ui/components/button";
import { Collapsible, Row, Section } from "../SettingsPrimitives";
import { Segments } from "../SettingsControls";
import { SmallHUDPreview } from "../SmallHUDPreview";
import { useLightTheme } from "../agent-plugins/use-status";
import { ResetStyleRows } from "./ResetRows";
import { displayControls, type DisplayProps } from "./controls";

function encodeCustomMascot(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("无法读取图片文件"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("不支持的图片格式"));
      img.onload = () => {
        const size = 192;
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas 不可用"));
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        const iw = img.naturalWidth || img.width || size;
        const ih = img.naturalHeight || img.height || size;
        const side = Math.min(iw, ih);
        const sx = (iw - side) / 2;
        const sy = (ih - side) / 2;
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        // Prefer webp/png compact data URL
        const png = canvas.toDataURL("image/png");
        resolve(png);
      };
      img.src = String(reader.result ?? "");
    };
    reader.readAsDataURL(file);
  });
}

const CORE_MASCOT_AGENTS: readonly { id: string; label: string }[] = [
  { id: "deepseek", label: "DeepSeek" },
  { id: "codex", label: "Codex" },
  { id: "antigravity", label: "Antigravity" },
];

export function StyleSection({
  snapshot,
  active,
  config,
  update,
  t,
  isAll = false,
  hasHudOverrides = false,
}: DisplayProps & {
  snapshot: Snapshot;
  active: boolean;
  isAll?: boolean;
  hasHudOverrides?: boolean;
}) {
  const { language } = useFormat();
  const zh = isChinese(language);
  const light = useLightTheme();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [uploadKey, setUploadKey] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const { slider, toggle, pt } = displayControls({
    config,
    update,
    t,
  });

  // A Simple dock dropped on the notch rests there and draws as the notch,
  // until it is dragged out: the mode stays the one chosen here. A Notch
  // dragged out keeps its look at its edge, with its logos.
  const inNotch = config.mode === "simple" && restsInNotch(config);
  const out = config.mode === "notch" && config.notchOut;
  const modeSubtitle =
    config.mode === "simple"
      ? inNotch
        ? t(
            "Resting in the notch, so it draws as the notch. Drag it out and it floats again.",
          )
        : t("A small dock you can drag to any edge.")
      : out
        ? config.hasNotch
          ? t(
              "Out of the notch, at its edge. Drop it back on the notch to send it home.",
            )
          : t(
              "Out of its place, at its edge. Drop it back at the top centre to send it home.",
            )
        : config.hasNotch
          ? t("Uses this screen's notch.")
          : t("No notch here, so it draws a stand-in bar.");

  const dragHint =
    config.mode === "notch"
      ? t(
          "Drag the notch to any edge to take it out: it keeps the notch's look.",
        )
      : config.hasNotch
        ? t(
            "Drag the HUD on screen to move it. Dropped on the notch, it draws as the notch until you drag it out.",
          )
        : t("Drag the HUD on screen to move it.");

  const mascotStyle: MascotStyle = config.mascotStyle ?? "avatar";
  const mascotBadge = config.mascotBadge !== false;
  const customMascots = config.customMascots ?? {};
  const aliases = snapshot.settings.agentAliases ?? {};

  const managedAgents = (() => {
    const map = new Map<string, { id: string; key: string; label: string }>();
    map.set("user", {
      id: "user",
      key: "user",
      label: aliases["user"]?.trim() || (zh ? "我（我的头像）" : "Me (My Avatar)"),
    });
    for (const item of CORE_MASCOT_AGENTS) {
      const k = mascotKey(item.id);
      map.set(k, {
        id: item.id,
        key: k,
        label: aliases[item.id]?.trim() || item.label,
      });
    }
    for (const p of snapshot.providers ?? []) {
      const k = mascotKey(p.id);
      if (!map.has(k)) {
        map.set(k, {
          id: p.id,
          key: k,
          label: aliases[p.id]?.trim() || p.name || p.id,
        });
      }
    }
    return [...map.values()];
  })();

  const handleFileChange = async (file: File | undefined) => {
    if (!file || !uploadKey) return;
    setUploadError(null);
    try {
      const dataUrl = await encodeCustomMascot(file);
      update({
        customMascots: {
          ...customMascots,
          [uploadKey]: dataUrl,
        },
      });
    } catch (e) {
      setUploadError(String(e));
    } finally {
      setUploadKey(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const resetMascot = (key: string) => {
    const next = { ...customMascots };
    delete next[key];
    update({ customMascots: next });
  };

  return (
    <Section title={t("Style")} footer={isAll ? undefined : dragHint}>
      <SmallHUDPreview snapshot={snapshot} config={config} active={active} />
      {!isAll && (
        <Row anchor="hud-mode" title={t("Mode")} subtitle={modeSubtitle}>
          <Segments
            label={t("Mode")}
            value={config.mode}
            options={[
              ["notch", t("Notch")],
              ["simple", t("Floating")],
            ]}
            change={(value) =>
              update(modePatch(config, value as HUDConfig["mode"]))
            }
          />
        </Row>
      )}
      {(isAll || (config.mode === "notch" && !out) || inNotch) &&
        toggle(
          "mergesBubbles",
          t("Merge bubbles"),
          t(
            "Requests, messages and copies join the notch, which widens to hold them. Off, each stays a bubble beside it.",
          ),
        )}
      {!isAll &&
        config.mode === "notch" &&
        toggle(
          "notchLogos",
          t("Show logos"),
          t(
            "Dragged out of the notch, it shows them inside. In the notch it hides behind the camera and shows none.",
          ),
        )}
      {(isAll ||
        config.mode === "simple" ||
        (config.mode === "notch" && (config.notchLogos || config.notchOut))) && (
        <>
          {slider("simpleSize", t("Size"), 12, 60, 1, pt)}
          {slider(
            "simpleGapScale",
            t("Logo spacing"),
            0.1,
            0.6,
            0.05,
            (value) => pt(value * config.simpleSize),
          )}
        </>
      )}
      {toggle(
        "botLogos",
        t("Bot logos"),
        zh
          ? "开启后使用自定义/拟人头像或动态 Bot；关闭后恢复纯经典品牌 Logo。"
          : t("Agents show as bots while they work."),
      )}
      {config.botLogos && (
        <>
          <Row
            title={zh ? "形象风格" : "Mascot style"}
            subtitle={
              zh
                ? "可随时切换拟人头像（大头贴 + 品牌色环）、原版动态 Bot 或纯经典 Logo。"
                : "Switch between chibi headshot avatars, classic animated bots, or static brand logos."
            }
          >
            <Segments
              label={zh ? "形象风格" : "Mascot style"}
              value={mascotStyle}
              options={[
                ["avatar", zh ? "拟人头像" : "Chibi"],
                ["bot", zh ? "原版 Bot" : "Bot"],
                ["logo", zh ? "经典 Logo" : "Logo"],
              ]}
              change={(value) =>
                update({ mascotStyle: value as MascotStyle })
              }
            />
          </Row>

          {mascotStyle === "avatar" && (
            <>
              {toggle(
                "mascotBadge",
                zh ? "品牌辨识角标" : "Brand corner badge",
                zh
                  ? "在拟人头像右下角叠加品牌小 Logo，小尺寸 HUD 也能一眼分清每个 AI。"
                  : "Overlay each agent's brand logo in the bottom-right corner for quick recognition.",
              )}

              <div style={{ padding: "8px 14px" }}>
                <Collapsible
                  title={zh ? "智能体形象管理" : "Manage agent mascots"}
                  subtitle={
                    zh
                      ? "点击展开抽屉，预览并上传自定义 PNG/JPG/WebP 图片替换各 AI 头像。"
                      : "Expand to preview and upload custom images per agent."
                  }
                  summary={
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                      }}
                    >
                      {CORE_MASCOT_AGENTS.map((agent) => {
                        const k = mascotKey(agent.id);
                        return (
                          <BotMark
                            key={k}
                            source={agent.id}
                            size={18}
                            light={light}
                            enabled
                            mascotStyle="avatar"
                            mascotBadge={mascotBadge}
                            customMascot={customMascots[k] ?? null}
                            state="idle"
                          />
                        );
                      })}
                    </span>
                  }
                >
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns:
                        "repeat(auto-fill, minmax(190px, 1fr))",
                      gap: 8,
                      padding: 12,
                      maxHeight: 320,
                      overflowY: "auto",
                    }}
                  >
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      style={{ display: "none" }}
                      onChange={(e) =>
                        void handleFileChange(e.target.files?.[0])
                      }
                    />
                    {managedAgents.map((agent) => {
                      const hasCustom = Boolean(customMascots[agent.key]);
                      const ring = mascotRingColor(agent.id);
                      return (
                        <div
                          key={agent.key}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 10,
                            padding: "8px 10px",
                            borderRadius: 6,
                            border: "1px solid var(--border)",
                            background: "var(--background)",
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              alignItems: "flex-end",
                              gap: 6,
                              flexShrink: 0,
                            }}
                          >
                            <BotMark
                              source={agent.id}
                              size={34}
                              light={light}
                              enabled
                              mascotStyle="avatar"
                              mascotBadge={mascotBadge}
                              customMascot={customMascots[agent.key] ?? null}
                              state="idle"
                            />
                            <BotMark
                              source={agent.id}
                              size={20}
                              light={light}
                              enabled
                              mascotStyle="avatar"
                              mascotBadge={mascotBadge}
                              customMascot={customMascots[agent.key] ?? null}
                              state="idle"
                            />
                          </div>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 5,
                                fontSize: 12,
                                fontWeight: 600,
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              }}
                            >
                              <span
                                style={{
                                  width: 7,
                                  height: 7,
                                  borderRadius: "50%",
                                  background: ring,
                                  flexShrink: 0,
                                }}
                              />
                              <span>{agent.label}</span>
                            </div>
                            <div
                              style={{
                                display: "flex",
                                gap: 4,
                                marginTop: 5,
                              }}
                            >
                              <Button
                                size="xs"
                                variant="outline"
                                onClick={() => {
                                  setUploadKey(agent.key);
                                  fileRef.current?.click();
                                }}
                              >
                                <Upload size={11} />
                                {zh ? "换图" : "Upload"}
                              </Button>
                              {hasCustom && (
                                <Button
                                  size="xs"
                                  variant="ghost"
                                  title={zh ? "恢复默认形象" : "Reset to default"}
                                  onClick={() => resetMascot(agent.key)}
                                >
                                  <RotateCcw size={11} />
                                </Button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    {uploadError && (
                      <div
                        style={{
                          gridColumn: "1 / -1",
                          fontSize: 11.5,
                          color: "var(--destructive)",
                        }}
                      >
                        {uploadError}
                      </div>
                    )}
                  </div>
                </Collapsible>
              </div>
            </>
          )}
        </>
      )}
      <ResetStyleRows
        config={config}
        update={update}
        t={t}
        isAll={isAll}
        hasHudOverrides={hasHudOverrides}
      />
    </Section>
  );
}

/** What a Floating HUD's logos say of each agent's usage. */

export { UsageSection } from "./UsageSection";
