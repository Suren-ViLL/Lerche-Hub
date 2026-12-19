import { createPortal } from "react-dom";
import {
  dateFormat,
  numberFormat,
  locale as intlLocale,
} from "@agent-hud/ui/format";
import { useFormat, useT } from "@agent-hud/ui/format-context";
import { useGround } from "../ground";
import { agentColor, palette, tabular, type Logo } from "./theme";

export interface ColumnDetailPoint {
  timestamp: string;
  tokens: number;
  models?: Record<string, number>;
  costUSD?: number;
  costCNY?: number;
  modelCostsUSD?: Record<string, number>;
  modelCostsCNY?: Record<string, number>;
}

function formatMoney(symbol: string, amount: number): string {
  if (amount <= 0) return `${symbol}0`;
  if (amount < 0.01) return `<${symbol}0.01`;
  if (amount < 100) return `${symbol}${amount.toFixed(2)}`;
  return `${symbol}${amount.toFixed(1)}`;
}

export function formatCostPair(usd?: number, cny?: number): string | null {
  const parts: string[] = [];
  if (typeof usd === "number" && usd > 0) parts.push(formatMoney("$", usd));
  if (typeof cny === "number" && cny > 0) parts.push(formatMoney("¥", cny));
  if (parts.length > 0) return parts.join(" + ");
  if (usd === 0 || cny === 0) return "$0";
  return null;
}

/** A column's detail, raised over the chart while the pointer is on it
 * (Open's TokenBarsChart detail): its period, its total, estimated list cost,
 * and each model's share in its colour; rendered via portal so sibling
 * stacking contexts (e.g. Sessions' M tok labels) never paint over it. */
export function ColumnDetail({
  point,
  index,
  count,
  width,
  anchorRect,
  bucketMs,
  models,
  light,
  Logo,
}: {
  point: ColumnDetailPoint;
  index: number;
  count: number;
  width: number;
  anchorRect?: DOMRect | null;
  bucketMs: number;
  models: { id: string; name: string; provider: string }[];
  light: boolean;
  Logo?: Logo;
}) {
  const { language } = useFormat();
  const t = useT();
  const colors = palette(useGround(light));
  const viewportW = typeof window !== "undefined" ? window.innerWidth : 480;
  const viewportH = typeof window !== "undefined" ? window.innerHeight : 600;
  const cardWidth = Math.min(348, Math.max(260, viewportW - 16));
  const start = Date.parse(point.timestamp);
  const locale = intlLocale(language);
  const time = dateFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const period =
    bucketMs < 86_400_000
      ? `${time.format(start)}–${time.format(start + bucketMs)}`
      : dateFormat(locale, {
          month: "short",
          day: "numeric",
          weekday: "short",
        }).format(start);
  const shares = models
    .map((model, slot) => ({
      model,
      slot,
      tokens: point.models?.[model.id] ?? 0,
      costText: formatCostPair(
        point.modelCostsUSD?.[model.id],
        point.modelCostsCNY?.[model.id],
      ),
    }))
    .filter((share) => share.tokens > 0);
  const totalCost = formatCostPair(point.costUSD, point.costCNY);

  const midpoint = ((index + 0.5) / Math.max(1, count)) * width;
  const preferredLocal =
    midpoint < width / 2 ? midpoint + 12 : midpoint - cardWidth - 12;

  const usePortal = typeof document !== "undefined" && Boolean(anchorRect);
  const fixedLeft = anchorRect
    ? Math.max(
        8,
        Math.min(anchorRect.left + preferredLocal, viewportW - cardWidth - 8),
      )
    : 8;
  const fixedBottom = anchorRect
    ? Math.max(8, viewportH - anchorRect.bottom + 6)
    : 8;

  const card = (
    <div
      role="tooltip"
      style={{
        position: usePortal ? "fixed" : "absolute",
        bottom: usePortal ? fixedBottom : 6,
        left: usePortal
          ? fixedLeft
          : Math.max(0, Math.min(preferredLocal, Math.max(0, width - cardWidth))),
        width: cardWidth,
        maxHeight: Math.max(160, viewportH - 24),
        overflowY: "auto",
        zIndex: 9999,
        pointerEvents: "none",
        display: "grid",
        gap: 6,
        padding: 10,
        borderRadius: 10,
        fontSize: 11,
        color: colors.text,
        background: light ? "#ffffff" : "#252528",
        border: `1px solid ${light ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.14)"}`,
        boxShadow: light
          ? "0 10px 28px rgba(0,0,0,0.16), 0 2px 6px rgba(0,0,0,0.08)"
          : "0 12px 32px rgba(0,0,0,0.52)",
        isolation: "isolate",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <span style={{ color: colors.secondary }}>{period}</span>
        {totalCost && (
          <span
            style={{
              ...tabular,
              fontSize: 11,
              fontWeight: 600,
              color: light ? "#15803d" : "#4ade80",
              flexShrink: 0,
            }}
          >
            ≈ {totalCost}
          </span>
        )}
      </div>
      <strong style={{ ...tabular, fontSize: 14, fontWeight: 600 }}>
        {numberFormat(locale).format(point.tokens)} tokens
      </strong>
      {shares.map(({ model, slot, tokens, costText }) => (
        <div
          key={model.id}
          style={{ display: "flex", alignItems: "center", gap: 5, minWidth: 0 }}
        >
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: "50%",
              flex: "0 0 6px",
              background: agentColor(slot, light),
            }}
          />
          {Logo && <Logo source={model.provider} size={12} light={light} />}
          <span
            style={{
              flex: 1,
              minWidth: 0,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {model.name}
          </span>
          <span style={{ ...tabular, flexShrink: 0 }}>
            {numberFormat(locale).format(tokens)}
          </span>
          {costText && (
            <span
              style={{
                ...tabular,
                flexShrink: 0,
                minWidth: 42,
                textAlign: "right",
                fontSize: 10.5,
                color: colors.secondary,
              }}
            >
              {costText}
            </span>
          )}
        </div>
      ))}
      {point.tokens === 0 && (
        <span style={{ color: colors.secondary }}>
          {t("No token usage in this period")}
        </span>
      )}
    </div>
  );

  return usePortal ? createPortal(card, document.body) : card;
}
