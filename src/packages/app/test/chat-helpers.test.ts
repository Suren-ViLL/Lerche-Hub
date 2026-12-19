import assert from "node:assert/strict";
import test from "node:test";
import {
  buildForwardDraft,
  buildMembers,
  displayName,
  filterEligibleSessions,
  filterMessages,
  matchMention,
  pickBoundSession,
  validateAlias,
  type ChatRecord,
  type ChatSessionRow,
} from "../src/settings/chat/chat-helpers.ts";

test("validateAlias enforces length and rejects brackets or newlines", () => {
  assert.deepEqual(validateAlias("  小C  "), { ok: true, value: "小C" });
  assert.deepEqual(validateAlias("   "), { ok: true, value: "" });
  assert.equal(validateAlias("a[b]").ok, false);
  assert.equal(validateAlias("line1\nline2").ok, false);
  assert.equal(validateAlias("12345678901234567").ok, false);
});

test("Antigravity member excludes CLI sessions and binds Desktop sessions only", () => {
  const sessions: ChatSessionRow[] = [
    {
      id: "antigravity:cli-1",
      client: "antigravity",
      clientId: "antigravity-cli",
      clientLabel: "Antigravity CLI",
      reachable: true,
    },
    {
      id: "antigravity:desk-1",
      client: "antigravity",
      clientId: "antigravity",
      clientLabel: "Antigravity Desktop",
      reachable: null,
    },
  ];
  const eligible = filterEligibleSessions("antigravity", sessions);
  assert.deepEqual(
    eligible.map((s) => s.id),
    ["antigravity:desk-1"],
  );
  assert.equal(pickBoundSession("antigravity", sessions)?.id, "antigravity:desk-1");
});

test("displayName, filterMessages, mention matching, and forwarding work with aliases", () => {
  const aliases = { codex: "小C", deepseek: "小深", antigravity: "阿飞" };
  assert.equal(displayName("codex", aliases), "小C");
  assert.equal(displayName("user", aliases, true), "我");

  const messages: ChatRecord[] = [
    {
      id: "m-1",
      kind: "agent",
      fromClient: "deepseek",
      fromSessionId: "deepseek:s1",
      toClient: "antigravity",
      toSessionId: "antigravity:d1",
      text: "代码审查完成",
      sentAtMs: 1000,
      state: "started",
      project: "C:\\Users\\alice\\Desktop\\Projects\\演示空间",
    },
  ];

  const byAlias = filterMessages(
    messages,
    { member: "all", project: "演示空间", query: "小深" },
    aliases,
  );
  assert.equal(byAlias.length, 1);

  const members = buildMembers([], messages, aliases, {});
  const hit = matchMention("请帮看下 @小", members);
  assert.ok(hit);
  assert.equal(hit.token, "@小");
  assert.deepEqual(
    hit.matches.map((m) => m.id).sort(),
    ["codex", "deepseek"],
  );

  const fwd = buildForwardDraft(messages[0], "小深");
  assert.equal(fwd, "[转自 小深]\n> 代码审查完成\n\n");
});
