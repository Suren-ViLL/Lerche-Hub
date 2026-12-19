import { lazy, type ReactNode } from "react";
import type { PanelLayout, SourcePreferences } from "@agent-hud/protocol";
import type { NativeHUDMonitor } from "./lib/use-hud-geometry";
import { useT } from "@agent-hud/ui/format-context";
import { LoadingState } from "./LoadingState";
import type { AgentPluginItem } from "./settings/agent-plugins/types";
import { OverviewPane } from "./settings/OverviewPane";
import type { SettingsPaneProps } from "./settings/SettingsPrimitives";

const DisplayPane = lazy(() => import("./settings/DisplayPane").then(m => ({ default: m.DisplayPane })));
const PanelPane = lazy(() => import("./settings/PanelPane").then(m => ({ default: m.PanelPane })));
const GeneralPane = lazy(() => import("./settings/GeneralPane").then(m => ({ default: m.GeneralPane })));
const PricesPane = lazy(() => import("./settings/PricesPane").then(m => ({ default: m.PricesPane })));
const AgentsPage = lazy(() => import("./settings/brands/AgentsPage").then(m => ({ default: m.AgentsPage })));
const ChatPane = lazy(() => import("./settings/chat/ChatPane").then(m => ({ default: m.ChatPane })));
const RelaysPane = lazy(() => import("./settings/RelaysPane").then(m => ({ default: m.RelaysPane })));

export default function SettingsPane({
  page,
  settingsProps,
  ready,
  selectedId,
  monitors,
  selectScreen,
  layout,
  onLayout,
  hasHudOverrides,
  hasPanelSurfaceOverrides,
  agent,
  statusRows,
}: {
  page: string;
  settingsProps: SettingsPaneProps;
  ready: boolean;
  selectedId: string;
  monitors: NativeHUDMonitor[];
  selectScreen: (id: string) => void;
  layout: PanelLayout;
  onLayout: (layout: PanelLayout) => Promise<unknown>;
  hasHudOverrides?: boolean;
  hasPanelSurfaceOverrides?: boolean;
  preferences: Record<string, SourcePreferences>;
  onPreferences: (source: string, patch: SourcePreferences) => Promise<unknown>;
  agentPlugins?: AgentPluginItem[];
  request: (method: string, params?: unknown) => Promise<unknown>;
  // What the earlier Agents page took, and no page reads now: an agent's
  // own preferences, the sections another product adds to an agent, and
  // its requests. Kept so that callers need no change until that page's
  // parts are placed in the new ones.
  /** On Agents, the client whose page a link opened. */
  agent?: string | null;
  /** On the Overview, the product's rows of its running card. */
  statusRows?: ReactNode;
}) {
  const t = useT();
  if (page === "overview")
    return (
      <OverviewPane
        {...settingsProps}
        layout={layout}
        statusRows={statusRows}
      />
    );
  if (page === "general") return <GeneralPane {...settingsProps} />;
  if (page === "prices") return <PricesPane {...settingsProps} />;
  if (page === "relays") return <RelaysPane {...settingsProps} />;
  if (page === "chat") return <ChatPane {...settingsProps} />;
  if (page === "agents")
    return (
      <AgentsPage
        key={agent ?? ""}
        open={agent}
        snapshot={settingsProps.snapshot}
        action={settingsProps.action}
        layout={layout}
        onLayout={onLayout}
      />
    );
  if (page === "display" || page === "panel") {
    if (!ready || !selectedId)
      return <LoadingState label={t("Reading displays…")} />;
    if (page === "panel") {
      return (
        <PanelPane
          key={selectedId}
          {...settingsProps}
          layout={layout}
          onLayout={onLayout}
          monitors={monitors}
          selectedScreenId={selectedId}
          onSelectScreen={selectScreen}
          hasPanelSurfaceOverrides={hasPanelSurfaceOverrides}
        />
      );
    }
    return (
      <DisplayPane
        key={selectedId}
        {...settingsProps}
        layout={layout}
        onLayout={onLayout}
        monitors={monitors}
        selectedScreenId={selectedId}
        onSelectScreen={selectScreen}
        hasHudOverrides={hasHudOverrides}
      />
    );
  }
  return null;
}
