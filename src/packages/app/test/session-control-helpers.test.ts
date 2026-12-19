import test from "node:test";
import assert from "node:assert/strict";
import type { SessionMessage, WorkspaceItem } from "@agent-hud/protocol";
import {
  assessSessionBloat,
  buildDefaultInitPrompt,
  buildLocalHandoffSummary,
  buildStartPrompt,
  clientSupportsModel,
  formatModelOptionLabel,
  groupTranscriptItems,
} from "../src/settings/chat/session-control-helpers.ts";

function msg(partial: Partial<SessionMessage> & { id: string; role: string }): SessionMessage {
  return {
    parentId: null,
    text: null,
    timestamp: "2026-12-18T12:00:00Z",
    toolCallId: null,
    toolCall: null,
    isPrompt: true,
    ...partial,
  };
}

test("groupTranscriptItems collapses consecutive tool steps and hides non-prompt context rows", () => {
  const rows: SessionMessage[] = [
    msg({ id: "1", role: "user", isPrompt: false, text: "<system-context>" }),
    msg({ id: "2", role: "user", isPrompt: true, text: "帮我检查样式" }),
    msg({ id: "3", role: "assistant", toolCall: { name: "read_file", path: "a.css" }, toolCallId: "t1" }),
    msg({ id: "4", role: "tool", toolCallId: "t1", text: "ok" }),
    msg({ id: "5", role: "assistant", text: "已修复并验证通过。" }),
  ];

  const blocks = groupTranscriptItems(rows);
  assert.equal(blocks.length, 3);
  assert.deepEqual(
    blocks.map((b) => b.kind),
    ["message", "tools", "message"],
  );
  assert.equal(blocks[0].kind === "message" && blocks[0].role, "user");
  assert.equal(blocks[1].kind === "tools" && blocks[1].items.length, 2);
  assert.equal(blocks[1].kind === "tools" && blocks[1].items[0].name, "read_file");
  assert.equal(blocks[2].kind === "message" && blocks[2].text, "已修复并验证通过。");
});

test("formatModelOptionLabel formats quota percentages and clientSupportsModel enforces capabilities", () => {
  assert.equal(
    formatModelOptionLabel({ id: "neon", name: "Gemini 4 Neon", quota: { left: 0.846 } }, true),
    "Gemini 4 Neon · 剩 85%",
  );
  assert.equal(
    formatModelOptionLabel({ id: "ds", name: "DeepSeek V4.1" }, false),
    "DeepSeek V4.1",
  );

  assert.equal(
    clientSupportsModel({ client: "codex", models: [{ id: "gpt", name: "GPT" }], atStart: false, perMessage: false }, "start"),
    false,
  );
  assert.equal(
    clientSupportsModel({ client: "deepseek", models: [{ id: "ds", name: "DS" }], atStart: true, perMessage: true }, "send"),
    true,
  );
  assert.equal(
    clientSupportsModel({ client: "antigravity", models: [], atStart: true, perMessage: true }, "start"),
    false,
  );
});

test("buildStartPrompt attaches workspace context only for Antigravity Desktop without duplicating", () => {
  const ws: WorkspaceItem = {
    id: "ai-space",
    name: "演示空间",
    path: "C:\\Users\\alice\\Desktop\\Projects\\演示空间",
    extraPaths: [],
    note: "",
    pinned: false,
    archived: false,
    createdAtMs: 0,
  };

  assert.equal(buildStartPrompt("排查一下问题", "codex", ws, ws.path), "排查一下问题");
  const agPrompt = buildStartPrompt("排查一下问题", "antigravity", ws, ws.path);
  assert.ok(agPrompt.startsWith("[工作区: 演示空间"));
  assert.ok(agPrompt.endsWith("排查一下问题"));
  assert.equal(buildStartPrompt(agPrompt, "antigravity", ws, ws.path), agPrompt);

  const initZh = buildDefaultInitPrompt(ws, ws.path, true);
  assert.ok(initZh.includes("演示空间"));
  assert.ok(initZh.includes(ws.path));
  assert.ok(initZh.includes("不要读取文件"));
  assert.ok(initZh.includes("不要主动开始任何任务"));
  // Antigravity must not duplicate workspace prefix when init prompt already embeds the path
  assert.equal(buildStartPrompt(initZh, "antigravity", ws, ws.path), initZh);
});

test("assessSessionBloat triggers at >=65% context or >=15M cumulative tokens", () => {
  assert.equal(assessSessionBloat({ tokens: 2_000_000, contextPercent: 0.4 }, true).bloated, false);
  const byPct = assessSessionBloat({ tokens: 500_000, contextPercent: 0.72 }, true);
  assert.equal(byPct.bloated, true);
  assert.equal(byPct.metricLabel, "上下文 72%");

  const byTok = assessSessionBloat({ tokens: 83_877_809, contextPercent: null }, true);
  assert.equal(byTok.bloated, true);
  assert.equal(byTok.metricLabel, "累计 83.9M tok");
});

test("buildLocalHandoffSummary strips protocol envelopes and code fences cleanly", () => {
  const rows: SessionMessage[] = [
    msg({
      id: "u1",
      role: "user",
      isPrompt: true,
      text: "[工作区: 演示空间 · C:\\Users\\alice\\Desktop\\演示空间]\n修好双滚动条和图标裁切",
    }),
    msg({
      id: "a1",
      role: "assistant",
      text: "### 已完成\n双滚动条与图标裁切已修复。\n```css\n.a { color: red; }\n```",
    }),
  ];

  const summary = buildLocalHandoffSummary({
    title: "GUI 精修",
    messages: rows,
    workspaceName: "演示空间",
    zh: true,
  });
  assert.ok(summary.includes("【接续前序会话 · 演示空间】GUI 精修"));
  assert.ok(summary.includes("- 修好双滚动条和图标裁切"));
  assert.ok(summary.includes("双滚动条与图标裁切已修复"));
  assert.ok(summary.includes("不要读取文件"));
  assert.ok(!summary.includes("```"));
  assert.ok(!summary.includes("###"));
});
