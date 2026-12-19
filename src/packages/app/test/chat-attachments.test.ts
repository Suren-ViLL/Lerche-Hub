import test from "node:test";
import assert from "node:assert/strict";
import {
  buildOutgoingMessage,
  matchSlashCommand,
  pickLightModel,
  type ChatAttachment,
} from "../src/settings/chat/chat-attachments.ts";
import {
  buildForwardDraft,
  displayName,
  filterMessagesForChannel,
  groupMessagesForTimeline,
  pickBoundSession,
  type ChatMember,
  type ChatRecord,
} from "../src/settings/chat/chat-helpers.ts";
import {
  extractBriefSummary,
  parseNaturalMessage,
} from "../src/settings/chat/natural-chat.ts";
import {
  inferDefaultParentDir,
  messageBelongsToWorkspace,
  sessionMatchKind,
} from "../src/settings/chat/workspace-helpers.ts";

const sampleMembers: ChatMember[] = [
  {
    id: "antigravity",
    baseName: "Antigravity",
    alias: "小飞",
    hasAlias: true,
    sessions: [],
    boundSession: { id: "antigravity:s1", client: "antigravity", reachable: true },
  },
  {
    id: "deepseek",
    baseName: "DeepSeek Harness",
    alias: "DeepSeek",
    hasAlias: false,
    sessions: [],
    boundSession: { id: "deepseek:s2", client: "deepseek", reachable: true },
  },
  {
    id: "codex",
    baseName: "Codex",
    alias: "GPT",
    hasAlias: true,
    sessions: [],
    boundSession: { id: "codex-s3", client: "codex", reachable: true },
  },
];

test("pickLightModel selects lightest model over pro/reasoner", () => {
  const picked = pickLightModel({
    client: "antigravity",
    perMessage: true,
    models: [
      { id: "gemini-4-carbon", name: "Gemini 4 Carbon" },
      { id: "gemini-4-neon", name: "Gemini 4 Neon" },
      {
        id: "gemini-4-hydrogen",
        name: "Gemini 4 Hydrogen",
        supportedReasoningEfforts: [{ id: "low", name: "Low" }],
      },
    ],
  });
  assert.equal(picked?.model, "gemini-4-hydrogen");
  assert.equal(picked?.effort, "low");
});

test("buildOutgoingMessage respects casual mode, teammate roster, attachments, and review", () => {
  const ws = { id: "ws-1", name: "演示空间", path: "C:\\Work\\演示空间" };
  const att: ChatAttachment = {
    path: "C:\\Work\\img.png",
    name: "img.png",
    kind: "image",
    size: 1200,
  };
  const taskMsg = buildOutgoingMessage({
    cleanText: "请看一下",
    workspace: ws,
    includeContext: true,
    includeRoster: true,
    casualMode: false,
    members: sampleMembers,
    recipientClient: "codex",
    attachments: [att],
    zh: true,
  });
  assert.match(taskMsg.wireText, /\[当前工作区: C:\\Work\\演示空间\]/);
  assert.match(taskMsg.wireText, /\[Lerche协作:/);
  assert.match(taskMsg.wireText, /小飞\(antigravity:s1\)/);
  assert.doesNotMatch(taskMsg.wireText, /codex-s3/);
  assert.match(taskMsg.wireText, /\[附件图片: C:\\Work\\img\.png\]/);
  assert.equal(taskMsg.displayText, "请看一下");

  const casualMsg = buildOutgoingMessage({
    cleanText: "随便聊聊",
    workspace: ws,
    includeContext: true,
    includeRoster: true,
    casualMode: true,
    members: sampleMembers,
    recipientClient: "deepseek",
    attachments: [],
    zh: true,
  });
  assert.match(casualMsg.wireText, /\[闲聊模式:/);
  assert.doesNotMatch(casualMsg.wireText, /\[Lerche协作:/);
  assert.doesNotMatch(casualMsg.wireText, /\[当前工作区:/);
});

test("natural-chat strips casual, collab, attachment markers, and Codex directives", () => {
  const raw = [
    "[当前工作区: C:\\Work\\AI chat]",
    "[Lerche协作: 队友: DeepSeek(deepseek:s2)]",
    "[附件图片: C:\\Work\\pic.png]",
    "正文第一句。",
    '::browser-complete{title="找到了 DeepSeek Harness 会话"}',
  ].join("\n");
  const parsed = parseNaturalMessage(raw);
  assert.equal(parsed.workspaceBadge, "AI chat");
  assert.equal(parsed.blocks.length, 1);
  assert.equal(parsed.blocks[0].kind, "paragraph");
});

test("groupMessagesForTimeline collapses broadcast records by batchId and supports user nickname", () => {
  assert.equal(displayName("user", { user: "船长" }, true), "船长");
  const base: Omit<ChatRecord, "id" | "toClient" | "toSessionId"> = {
    kind: "user",
    fromClient: "user",
    fromSessionId: "",
    text: "hello",
    batchId: "b-1",
    sentAtMs: 1000,
    state: "queued",
  };
  const items = groupMessagesForTimeline([
    { ...base, id: "u-1", toClient: "deepseek", toSessionId: "d1" },
    { ...base, id: "u-2", toClient: "codex", toSessionId: "c1" },
    {
      id: "a-u-1",
      kind: "reply",
      fromClient: "deepseek",
      fromSessionId: "d1",
      toClient: "user",
      toSessionId: "",
      text: "hi",
      sentAtMs: 2000,
      state: "completed",
    },
  ]);
  assert.equal(items.length, 2);
  assert.equal(items[0].recipients.length, 2);
  assert.equal(items[1].recipients.length, 1);
});

test("folderless workspace matches only mounted sessions and inferDefaultParentDir works", () => {
  const pureWs = { id: "ws-chat", name: "闲聊房", path: "" };
  assert.equal(
    sessionMatchKind({ id: "s1", cwd: "C:\\Work\\Other" }, pureWs, {}, []),
    null,
  );
  assert.equal(
    sessionMatchKind(
      { id: "s1", cwd: "C:\\Work\\Other" },
      pureWs,
      { "ws-chat": ["s1"] },
      [],
    ),
    "mounted",
  );
  const parent = inferDefaultParentDir([
    { id: "1", name: "A", path: "C:\\Users\\u\\Desktop\\Projects\\A" },
    { id: "2", name: "B", path: "C:\\Users\\u\\Desktop\\Projects\\B" },
    { id: "3", name: "Pure", path: "" },
  ]);
  assert.equal(parent, "C:\\Users\\u\\Desktop\\Projects");
  assert.ok(matchSlashCommand("/闲")?.some((c) => c.id === "casual"));
});

test("buildForwardDraft strips hidden wire envelopes and uses displayText first", () => {
  const withDisplay: ChatRecord = {
    id: "u-1",
    kind: "user",
    fromClient: "user",
    fromSessionId: "",
    toClient: "codex",
    toSessionId: "c1",
    text: "[当前工作区: C:\\Secret]\n[Lerche协作: 队友: DeepSeek(d1)]\n真实正文",
    displayText: "真实正文",
    sentAtMs: 1000,
    state: "started",
  };
  assert.equal(buildForwardDraft(withDisplay, "我"), "[转自 我]\n> 真实正文\n\n");

  const legacyWire: ChatRecord = {
    ...withDisplay,
    id: "u-2",
    displayText: null,
  };
  const fwd = buildForwardDraft(legacyWire, "我");
  assert.doesNotMatch(fwd, /当前工作区|Lerche协作/);
  assert.match(fwd, /> 真实正文/);
});

test("explicit saved seat never silently falls back to another session when missing", () => {
  const sessions = [
    { id: "codex:other", client: "codex", reachable: true },
  ];
  assert.equal(
    pickBoundSession("codex", sessions, { codex: "codex:offline-missing" }),
    null,
  );
  assert.equal(
    pickBoundSession("codex", sessions, {})?.id,
    "codex:other",
  );
});

test("filterMessagesForChannel isolates 1:1 direct channels, projects broadcasts, and excludes agent-to-agent", () => {
  const msgs: ChatRecord[] = [
    {
      id: "u-b1",
      kind: "user",
      fromClient: "user",
      fromSessionId: "",
      toClient: "deepseek",
      toSessionId: "d1",
      text: "群发消息",
      batchId: "b-1",
      workspaceId: "ws-1",
      sentAtMs: 1000,
      state: "started",
    },
    {
      id: "u-b2",
      kind: "user",
      fromClient: "user",
      fromSessionId: "",
      toClient: "codex",
      toSessionId: "c1",
      text: "群发消息",
      batchId: "b-1",
      workspaceId: "ws-1",
      sentAtMs: 1000,
      state: "started",
    },
    {
      id: "a-u-b1",
      kind: "reply",
      fromClient: "deepseek",
      fromSessionId: "d1",
      toClient: "user",
      toSessionId: "",
      text: "DeepSeek 回复",
      replyTo: "u-b1",
      workspaceId: "ws-1",
      sentAtMs: 1500,
      state: "completed",
    },
    {
      id: "m-a2a",
      kind: "agent",
      fromClient: "deepseek",
      fromSessionId: "d1",
      toClient: "codex",
      toSessionId: "c1",
      text: "AI 互发内部协作",
      workspaceId: "ws-1",
      sentAtMs: 1800,
      state: "started",
    },
  ];

  // Feed shows everything
  assert.equal(filterMessagesForChannel(msgs, { channel: "feed" }).length, 4);

  // Direct DeepSeek channel shows ONLY user <-> deepseek:d1 (projects its branch, excludes agent-to-agent & codex)
  const dsDirect = filterMessagesForChannel(msgs, {
    channel: "deepseek",
    boundSessionId: "d1",
  });
  assert.deepEqual(
    dsDirect.map((m) => m.id),
    ["u-b1", "a-u-b1"],
  );

  // Explicit workspaceId prevents cross-workspace leakage
  assert.equal(
    messageBelongsToWorkspace(msgs[0], { id: "ws-2", name: "Other", path: "" }, new Set(["d1"])),
    false,
  );
  assert.equal(
    messageBelongsToWorkspace(msgs[0], { id: "ws-1", name: "Main", path: "" }, new Set()),
    true,
  );

  // Direct channel with null boundSessionId OR empty session IDs must NEVER leak into 1:1
  const withEmpty: ChatRecord[] = [
    ...msgs,
    {
      id: "u-empty",
      kind: "user",
      fromClient: "user",
      fromSessionId: "",
      toClient: "deepseek",
      toSessionId: "",
      text: "无会话ID记录",
      workspaceId: "ws-1",
      sentAtMs: 1900,
      state: "queued",
    },
  ];
  assert.equal(
    filterMessagesForChannel(withEmpty, { channel: "deepseek", boundSessionId: null }).length,
    0,
  );
  assert.deepEqual(
    filterMessagesForChannel(withEmpty, { channel: "deepseek", boundSessionId: "d1" }).map(
      (m) => m.id,
    ),
    ["u-b1", "a-u-b1"],
  );
});

test("groupMessagesForTimeline collapses initOnly prompt and reply into one initPair item", () => {
  const items = groupMessagesForTimeline([
    {
      id: "u-init",
      kind: "user",
      fromClient: "user",
      fromSessionId: "",
      toClient: "codex",
      toSessionId: "c1",
      text: "仅初始化",
      initOnly: true,
      sentAtMs: 1000,
      state: "started",
    },
    {
      id: "a-u-init",
      kind: "reply",
      fromClient: "codex",
      fromSessionId: "c1",
      toClient: "user",
      toSessionId: "",
      text: "已就绪，等待指令。",
      replyTo: "u-init",
      initOnly: true,
      sentAtMs: 1500,
      state: "completed",
    },
    {
      id: "u-normal",
      kind: "user",
      fromClient: "user",
      fromSessionId: "",
      toClient: "codex",
      toSessionId: "c1",
      text: "已就绪，开始干活",
      sentAtMs: 2000,
      state: "started",
    },
  ]);
  assert.equal(items.length, 2);
  assert.ok(items[0].initPair);
  assert.equal(items[0].initPair?.prompt.id, "u-init");
  assert.equal(items[0].initPair?.reply?.id, "a-u-init");
  // Normal message containing "已就绪" without initOnly flag must NOT be collapsed!
  assert.equal(items[1].initPair, undefined);
});

test("extractBriefSummary leaves short messages intact and distills long messages", () => {
  const shortRes = extractBriefSummary("已就绪，等待指令。");
  assert.equal(shortRes.isTruncated, false);
  assert.deepEqual(shortRes.lines, ["已就绪，等待指令。"]);

  const longText = [
    "这是结论第一行，说明已完成全部修复。",
    "这是第二段补充细节。",
    "- 要点一：移除了冗余边框",
    "- 要点二：升级为现代白灰极简布局",
    "- 要点三：折叠长消息并支持一键展开",
    "- 要点四：保留 0.2.3 所有稳定性修复",
    "```ts",
    "const x = 1;",
    "```",
  ].join("\n\n");
  const longRes = extractBriefSummary(longText, 120, 3);
  assert.equal(longRes.isTruncated, true);
  assert.equal(longRes.hasCode, true);
  assert.equal(longRes.lines.length <= 3, true);
  assert.ok(longRes.totalChars > 60);
});
