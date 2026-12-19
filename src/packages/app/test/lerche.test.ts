import assert from "node:assert/strict";
import test from "node:test";
import { groupTitle, sidebarPages } from "../src/settings/pages.ts";
import { translate } from "@agent-hud/ui/format";

test("Lerche Hub keeps local pages in the reordered groups and excludes legacy extension entries", () => {
  const obsolete = [
    "remote",
    "subscription",
    "experimental",
    "updates",
    "local-network",
  ];
  const pages = sidebarPages(
    obsolete.map((id) => ({ id, title: id, render: () => null })),
    (key) => key,
    "en",
  );
  assert.deepEqual(
    pages.map((p) => [p.group, p.id]),
    [
      ["app", "overview"],
      ["app", "chat"],
      ["agents", "agents"],
      ["agents", "relays"],
      ["agents", "prices"],
      ["display", "display"],
      ["display", "panel"],
      ["system", "general"],
    ],
  );
  assert.equal(groupTitle("app", (k) => k, "zh-Hans"), null);
  assert.equal(groupTitle("system", (k) => k, "zh-Hans"), "系统");
  assert.equal(groupTitle("system", (k) => k, "en"), "System");
});

test("the brand changes without rewriting an existing session title", () => {
  assert.equal(
    translate("en", "Agent HUD · {{title}}", { title: "Agent HUD migration" }),
    "Lerche Hub · Agent HUD migration",
  );
});
