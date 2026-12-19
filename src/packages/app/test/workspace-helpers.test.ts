import test from "node:test";
import assert from "node:assert/strict";
import {
  ALL_WORKSPACES_ID,
  INBOX_WORKSPACE_ID,
  buildWorkspaceContextPrefix,
  discoverCandidateFolders,
  isSystemJunkPath,
  isUnassignedSession,
  makeWorkspaceId,
  messageBelongsToWorkspace,
  normalizePath,
  partitionSessionsForWorkspace,
  pathStartsWith,
  resolveSeatsForWorkspace,
  sessionMatchKind,
} from "../src/settings/chat/workspace-helpers.ts";

test("normalizePath strips Windows verbatim prefix and trailing slashes", () => {
  assert.equal(normalizePath("\\\\?\\C:\\Users\\alice\\Desktop\\演示空间\\"), "C:\\Users\\alice\\Desktop\\演示空间");
  assert.equal(normalizePath("C:/Users/alice/proj/"), "C:\\Users\\alice\\proj");
  assert.equal(normalizePath("C:\\"), "C:\\");
});

test("pathStartsWith handles case-insensitive Windows roots and prevents partial segment collisions", () => {
  assert.equal(pathStartsWith("c:\\work\\演示空间\\lerche-hub", "C:\\Work\\演示空间"), true);
  assert.equal(pathStartsWith("C:\\Work\\演示空间-backup", "C:\\Work\\演示空间"), false);
  assert.equal(pathStartsWith("\\\\?\\C:\\Work\\演示空间", "C:\\Work\\演示空间"), true);
});

test("isSystemJunkPath separates real projects from home/AppData/internal paths", () => {
  assert.equal(isSystemJunkPath("C:\\Users\\alice"), true);
  assert.equal(isSystemJunkPath("C:\\Users\\alice\\AppData\\Local\\Programs\\Antigravity"), true);
  assert.equal(isSystemJunkPath("C:\\Users\\alice\\.lerchehub\\sessions\\antigravity\\abc"), true);
  assert.equal(isSystemJunkPath("C:\\Users\\alice\\Desktop\\Projects\\演示空间"), false);
});

test("sessionMatchKind supports mounted cwd:null sessions, extraPaths, and worktrees", () => {
  const ws = {
    id: "ws-ai",
    name: "演示空间",
    path: "C:\\Work\\演示空间",
    extraPaths: ["D:\\Extra\\AI"],
  };
  const mounts = { "ws-ai": ["antigravity:abc"] };
  assert.equal(sessionMatchKind({ id: "antigravity:abc", cwd: null }, ws, mounts), "mounted");
  assert.equal(sessionMatchKind({ id: "codex:1", cwd: "C:\\Work\\演示空间\\lerche-hub" }, ws, mounts), "path");
  assert.equal(sessionMatchKind({ id: "codex:2", cwd: "D:\\Extra\\AI\\sub" }, ws, mounts), "path");
  assert.equal(
    sessionMatchKind({ id: "codex:3", cwd: "C:\\Work\\演示空间-worktrees\\feat-ui" }, ws, mounts, [
      "C:\\Work\\演示空间-worktrees\\feat-ui",
    ]),
    "path",
  );
  assert.equal(sessionMatchKind({ id: "codex:4", cwd: null }, ws, mounts), null);
  assert.equal(isUnassignedSession({ id: "codex:4", cwd: null }, [ws], mounts), true);
  assert.equal(isUnassignedSession({ id: "antigravity:abc", cwd: null }, [ws], mounts), false);
});

test("discoverCandidateFolders deduplicates, excludes registered & ignored paths, and splits junk", () => {
  const workspaces = [{ id: "ws-1", name: "演示空间", path: "C:\\Work\\演示空间" }];
  const sessions = [
    { id: "s1", cwd: "C:\\Work\\演示空间\\sub", state: "running", updatedAt: "2026-12-18T10:00:00Z" },
    { id: "s2", cwd: "C:\\Work\\Blog", state: "idle", updatedAt: "2026-12-18T09:00:00Z" },
    { id: "s3", cwd: "c:/work/blog/", state: "running", updatedAt: "2026-12-18T11:00:00Z" },
    { id: "s4", cwd: "C:\\Work\\Ignored", state: "idle", updatedAt: "2026-12-18T08:00:00Z" },
    { id: "s5", cwd: "C:\\Users\\alice", state: "idle", updatedAt: "2026-12-18T07:00:00Z" },
  ];
  const { recommended, systemJunk } = discoverCandidateFolders(sessions, workspaces, ["C:\\Work\\Ignored"]);
  assert.equal(recommended.length, 1);
  assert.equal(recommended[0].name, "Blog");
  assert.equal(recommended[0].sessionCount, 2);
  assert.equal(recommended[0].runningCount, 1);
  assert.equal(systemJunk.length, 1);
  assert.equal(systemJunk[0].path, "C:\\Users\\alice");
});

test("resolveSeatsForWorkspace enforces strong per-workspace seat isolation", () => {
  const global = { deepseek: "d-global", codex: "c-global" };
  const perWs = { "ws-1": { deepseek: "d-ws1" } };
  assert.deepEqual(resolveSeatsForWorkspace(ALL_WORKSPACES_ID, global, perWs), global);
  assert.deepEqual(resolveSeatsForWorkspace(INBOX_WORKSPACE_ID, global, perWs), global);
  assert.deepEqual(resolveSeatsForWorkspace("ws-1", global, perWs), {
    deepseek: "d-ws1",
  });
  assert.deepEqual(resolveSeatsForWorkspace("ws-empty", global, perWs), {});
});

test("partitionSessionsForWorkspace separates local workspace sessions from borrowable cross-workspace ones", () => {
  const rows = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const scoped = new Set(["b"]);
  const strict = partitionSessionsForWorkspace(rows, scoped, true);
  assert.deepEqual(strict.inWorkspace, [{ id: "b" }]);
  assert.deepEqual(strict.crossWorkspace, [{ id: "a" }, { id: "c" }]);
  const loose = partitionSessionsForWorkspace(rows, scoped, false);
  assert.equal(loose.inWorkspace.length, 3);
  assert.equal(loose.crossWorkspace.length, 0);
});

test("buildWorkspaceContextPrefix and makeWorkspaceId work cleanly", () => {
  const ws = { id: "ws-ai", name: "演示空间", path: "C:\\Work\\演示空间", note: "Rust + React" };
  assert.equal(
    buildWorkspaceContextPrefix(ws),
    "[当前工作区: C:\\Work\\演示空间]\n[工作区备注: Rust + React]\n",
  );
  assert.equal(
    buildWorkspaceContextPrefix(ws, "C:\\Work\\演示空间-worktrees\\feat"),
    "[当前工作区: C:\\Work\\演示空间-worktrees\\feat]\n[工作区备注: Rust + React]\n",
  );
  assert.equal(makeWorkspaceId("C:\\Work\\演示空间", [ws]), "ws-演示空间");
  assert.equal(
    makeWorkspaceId("C:\\Work\\演示空间", [{ id: "ws-演示空间", name: "x", path: "C:\\x" }]),
    "ws-演示空间-2",
  );
});

test("messageBelongsToWorkspace matches by bound session or project path", () => {
  const ws = { id: "ws-1", name: "演示空间", path: "C:\\Work\\演示空间" };
  const ids = new Set(["antigravity:1"]);
  assert.equal(
    messageBelongsToWorkspace(
      {
        id: "m1",
        kind: "user",
        fromClient: "user",
        fromSessionId: "user",
        toClient: "antigravity",
        toSessionId: "antigravity:1",
        sentAtMs: 1,
        state: "started",
      },
      ws,
      ids,
    ),
    true,
  );
  assert.equal(
    messageBelongsToWorkspace(
      {
        id: "m2",
        kind: "agent",
        fromClient: "codex",
        fromSessionId: "codex:9",
        toClient: "deepseek",
        toSessionId: "deepseek:9",
        sentAtMs: 2,
        state: "started",
        project: "C:\\Work\\演示空间\\lerche-hub",
      },
      ws,
      ids,
    ),
    true,
  );
});
