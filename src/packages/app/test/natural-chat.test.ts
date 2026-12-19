import test from "node:test";
import assert from "node:assert/strict";
import {
  parseInlineSegments,
  parseNaturalMessage,
  stripSystemNoise,
  summarizePlainPreview,
} from "../src/settings/chat/natural-chat.ts";

test("stripSystemNoise removes Lerche headers, workspace prefix, XML wrappers, and reply footer", () => {
  const raw = `[Lerche Hub · 来自 Codex · m-12345 · 发送方 abc]

[工作区: 演示空间 · C:\\Users\\alice\\Desktop\\Projects\\演示空间]
请帮我看一下页面样式。

做完后用 agent-hud 的 send_message 工具 回复，reply_to: m-12345，只说一句“完成”也行。`;

  const res = stripSystemNoise(raw);
  assert.equal(res.workspaceBadge, "演示空间");
  assert.equal(res.cleaned, "请帮我看一下页面样式。");

  const wrapped = `<USER_REQUEST>\r\n直接回答结论\r\n</USER_REQUEST>\n<ADDITIONAL_METADATA>time: 123</ADDITIONAL_METADATA>`;
  assert.equal(stripSystemNoise(wrapped).cleaned, "直接回答结论");
});

test("parseNaturalMessage folds fenced code blocks and parses clean prose without raw Markdown", () => {
  const raw = `### 排查结论

我已修好 [workspace.rs](file:///C:/Users/alice/Desktop/Projects/演示空间/lerche-hub/src/crates/host/src/workspace.rs) 的**预览隔离**问题。

\`\`\`rust
fn ok() -> bool {
    true
}
\`\`\`

- 不再暴露隐藏文件
- 路径缩短为 \`C:\\Users\\alice\\Desktop\\Projects\\演示空间\\index.html\``;

  const parsed = parseNaturalMessage(raw);
  assert.deepEqual(
    parsed.blocks.map((b) => b.kind),
    ["heading", "paragraph", "code", "list"],
  );
  const codeBlock = parsed.blocks[2];
  assert.equal(codeBlock.kind, "code");
  assert.equal(codeBlock.lang, "Rust");
  assert.equal(codeBlock.lines, 3);

  const listBlock = parsed.blocks[3];
  assert.equal(listBlock.kind, "list");
  const secondItemText = listBlock.items[1].map((s) => s.text).join("");
  assert.equal(secondItemText, "路径缩短为 index.html");
});

test("parseInlineSegments shortens bare Windows paths and summarizes clean quote previews", () => {
  const segs = parseInlineSegments(
    "已更新 C:\\Users\\alice\\Desktop\\Projects\\演示空间\\lerche-hub\\LERCHE.md 的说明。",
  );
  const term = segs.find((s) => s.kind === "term");
  assert.equal(term?.text, "LERCHE.md");
  assert.ok(term?.title?.endsWith("LERCHE.md"));

  const preview = summarizePlainPreview(
    "[工作区: 演示空间 · C:\\Users\\alice\\Desktop\\演示空间]\n### 1. **已完成修复**\n```ts\nconst x = 1;\n```",
  );
  assert.equal(preview, "1. 已完成修复 [代码片段]");
});
