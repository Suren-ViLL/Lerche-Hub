import test from "node:test";
import assert from "node:assert/strict";
import {
  buildFileQuote,
  detectLanguage,
  isHtmlFile,
  isMarkdownFile,
  isSvgFile,
  renderMarkdownSafe,
} from "../src/settings/chat/editor-helpers.ts";

test("detectLanguage maps common code and config extensions cleanly", () => {
  assert.equal(detectLanguage("src/App.tsx"), "tsx");
  assert.equal(detectLanguage("crates/host/src/workspace.rs"), "rust");
  assert.equal(detectLanguage("docs/README.md"), "markdown");
  assert.equal(detectLanguage("config/app.yaml"), "yaml");
  assert.equal(detectLanguage("scripts/run.py"), "python");
  assert.equal(detectLanguage(".env.local"), "plain");
  assert.equal(isMarkdownFile("notes/todo.MD"), true);
  assert.equal(isHtmlFile("report/list.html"), true);
  assert.equal(isHtmlFile("report/index.HTM"), true);
  assert.equal(isHtmlFile("icons/logo.svg"), false);
  assert.equal(isSvgFile("icons/logo.svg"), true);
});

test("buildFileQuote formats bare paths and line-ranged code excerpts", () => {
  assert.equal(buildFileQuote("src\\foo.ts"), "`@src/foo.ts` ");
  assert.equal(
    buildFileQuote("src/foo.ts", { startLine: 12, endLine: 12, text: "const x = 1;" }),
    "`@src/foo.ts#L12`\n```ts\nconst x = 1;\n```\n",
  );
  assert.equal(
    buildFileQuote("src/foo.ts", { startLine: 10, endLine: 14, text: "a\nb" }),
    "`@src/foo.ts#L10-L14`\n```ts\na\nb\n```\n",
  );
});

test("renderMarkdownSafe escapes HTML/XSS and renders headings, code, tasks, and tables", () => {
  const html = renderMarkdownSafe(
    [
      "# Title <script>alert(1)</script>",
      "",
      "- [x] Done item",
      "- [ ] Pending **bold** `code`",
      "",
      "| Key | Value |",
      "| --- | --- |",
      "| a | [link](https://example.com) |",
      "",
      "```ts",
      "const x = 1 < 2;",
      "```",
    ].join("\n"),
  );
  assert.equal(html.includes("<script>"), false);
  assert.equal(html.includes("&lt;script&gt;"), true);
  assert.equal(html.includes("<h1>Title"), true);
  assert.equal(html.includes("checked"), true);
  assert.equal(html.includes("<strong>bold</strong>"), true);
  assert.equal(html.includes("<code>code</code>"), true);
  assert.equal(html.includes("<table>"), true);
  assert.equal(html.includes('href="https://example.com"'), true);
  assert.equal(html.includes("const x = 1 &lt; 2;"), true);
});
