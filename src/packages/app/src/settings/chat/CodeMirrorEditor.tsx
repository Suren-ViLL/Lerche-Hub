import { useEffect, useRef } from "react";
import { basicSetup } from "codemirror";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { MergeView } from "@codemirror/merge";
import { tags } from "@lezer/highlight";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { python } from "@codemirror/lang-python";
import { rust } from "@codemirror/lang-rust";
import { yaml } from "@codemirror/lang-yaml";
import { detectLanguage, type EditorLanguage } from "./editor-helpers";

export interface EditorSelectionRange {
  startLine: number;
  endLine: number;
  text: string;
}

function languageExtension(lang: EditorLanguage): Extension[] {
  switch (lang) {
    case "ts":
      return [javascript({ typescript: true })];
    case "tsx":
      return [javascript({ typescript: true, jsx: true })];
    case "js":
      return [javascript()];
    case "jsx":
      return [javascript({ jsx: true })];
    case "json":
      return [json()];
    case "markdown":
      return [markdown()];
    case "css":
      return [css()];
    case "html":
      return [html()];
    case "python":
      return [python()];
    case "rust":
      return [rust()];
    case "yaml":
      return [yaml()];
    default:
      return [];
  }
}

/** Lerche Hub 纸与墨 (Paper & Ink) CodeMirror 6 theme — crisp contrast in both light & dark modes. */
function lercheTheme(dark: boolean): Extension[] {
  const editorTheme = EditorView.theme(
    {
      "&": {
        height: "100%",
        fontSize: "12.5px",
        backgroundColor: "var(--background)",
        color: "var(--foreground)",
      },
      ".cm-scroller": {
        fontFamily:
          'ui-monospace, "Cascadia Code", "SF Mono", Menlo, Consolas, monospace',
        lineHeight: "1.6",
        overflow: "auto",
      },
      ".cm-gutters": {
        backgroundColor: "var(--card)",
        color: "var(--muted-foreground)",
        borderRight: "1px solid var(--border)",
        minWidth: "38px",
      },
      ".cm-activeLineGutter": {
        backgroundColor: "var(--accent)",
        color: "var(--foreground)",
      },
      ".cm-activeLine": {
        backgroundColor: dark
          ? "rgba(255, 255, 255, 0.045)"
          : "rgba(32, 33, 31, 0.035)",
      },
      ".cm-selectionBackground, ::selection": {
        backgroundColor: dark
          ? "rgba(96, 165, 250, 0.28) !important"
          : "rgba(37, 99, 235, 0.18) !important",
      },
      ".cm-cursor": {
        borderLeftColor: "var(--foreground)",
      },
      ".cm-panels": {
        backgroundColor: "var(--card)",
        color: "var(--foreground)",
        borderColor: "var(--border)",
      },
      ".cm-searchMatch": {
        backgroundColor: dark
          ? "rgba(250, 204, 21, 0.26)"
          : "rgba(250, 204, 21, 0.42)",
      },
      ".cm-changedLine": {
        backgroundColor: dark
          ? "rgba(34, 197, 94, 0.14)"
          : "rgba(34, 197, 94, 0.12)",
      },
      ".cm-deletedChunk": {
        backgroundColor: dark
          ? "rgba(239, 68, 68, 0.16)"
          : "rgba(239, 68, 68, 0.12)",
      },
    },
    { dark },
  );

  const highlight = HighlightStyle.define(
    dark
      ? [
          { tag: [tags.keyword, tags.operatorKeyword], color: "#c084fc" },
          { tag: [tags.string, tags.special(tags.string)], color: "#86efac" },
          { tag: [tags.number, tags.bool, tags.null], color: "#fbbf24" },
          { tag: [tags.comment], color: "#8a8a82", fontStyle: "italic" },
          { tag: [tags.function(tags.variableName), tags.propertyName], color: "#60a5fa" },
          { tag: [tags.typeName, tags.className, tags.tagName], color: "#38bdf8" },
          { tag: [tags.heading], color: "#f2f0e9", fontWeight: "700" },
        ]
      : [
          { tag: [tags.keyword, tags.operatorKeyword], color: "#7c3aed" },
          { tag: [tags.string, tags.special(tags.string)], color: "#15803d" },
          { tag: [tags.number, tags.bool, tags.null], color: "#b45309" },
          { tag: [tags.comment], color: "#787872", fontStyle: "italic" },
          { tag: [tags.function(tags.variableName), tags.propertyName], color: "#1d4ed8" },
          { tag: [tags.typeName, tags.className, tags.tagName], color: "#0369a1" },
          { tag: [tags.heading], color: "#20211f", fontWeight: "700" },
        ],
  );

  return [editorTheme, syntaxHighlighting(highlight)];
}

export function CodeMirrorEditor({
  rel,
  value,
  readOnly = false,
  dark = false,
  onChange,
  onSave,
  onSelectionChange,
}: {
  rel: string;
  value: string;
  readOnly?: boolean;
  dark?: boolean;
  onChange?: (next: string) => void;
  onSave?: () => void;
  onSelectionChange?: (sel: EditorSelectionRange | null) => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSave);
  const onSelRef = useRef(onSelectionChange);
  onChangeRef.current = onChange;
  onSaveRef.current = onSave;
  onSelRef.current = onSelectionChange;

  const lang = detectLanguage(rel);

  useEffect(() => {
    const parent = hostRef.current;
    if (!parent) return;

    const state = EditorState.create({
      doc: value,
      extensions: [
        basicSetup,
        EditorView.lineWrapping,
        ...languageExtension(lang),
        ...lercheTheme(dark),
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
        keymap.of([
          {
            key: "Mod-s",
            run: () => {
              onSaveRef.current?.();
              return true;
            },
          },
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current?.(update.state.doc.toString());
          }
          if (update.selectionSet || update.docChanged) {
            const main = update.state.selection.main;
            if (main.empty) {
              onSelRef.current?.(null);
            } else {
              const startLine = update.state.doc.lineAt(main.from).number;
              const endLine = update.state.doc.lineAt(main.to).number;
              const text = update.state.sliceDoc(main.from, main.to);
              onSelRef.current?.({ startLine, endLine, text });
            }
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [rel, lang, readOnly, dark]);

  // Keep external updates (reload / revert / AI sync) reflected cleanly without recreating the editor
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
    }
  }, [value]);

  return <div ref={hostRef} className="ws-cm-host" />;
}

/** Side-by-side CodeMirror 6 MergeView: left = original (Git HEAD or Disk AI version), right = live editable buffer. */
export function CodeMirrorMerge({
  rel,
  original,
  modified,
  readOnly = false,
  dark = false,
  onChange,
  onSave,
}: {
  rel: string;
  original: string;
  modified: string;
  readOnly?: boolean;
  dark?: boolean;
  onChange?: (next: string) => void;
  onSave?: () => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const mergeRef = useRef<MergeView | null>(null);
  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSave);
  onChangeRef.current = onChange;
  onSaveRef.current = onSave;

  const lang = detectLanguage(rel);

  useEffect(() => {
    const parent = hostRef.current;
    if (!parent) return;

    const shared = [
      basicSetup,
      EditorView.lineWrapping,
      ...languageExtension(lang),
      ...lercheTheme(dark),
    ];

    const merge = new MergeView({
      parent,
      a: {
        doc: original,
        extensions: [
          ...shared,
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
        ],
      },
      b: {
        doc: modified,
        extensions: [
          ...shared,
          EditorState.readOnly.of(readOnly),
          EditorView.editable.of(!readOnly),
          keymap.of([
            {
              key: "Mod-s",
              run: () => {
                onSaveRef.current?.();
                return true;
              },
            },
          ]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              onChangeRef.current?.(update.state.doc.toString());
            }
          }),
        ],
      },
      revertControls: readOnly ? undefined : "a-to-b",
      highlightChanges: true,
      gutter: true,
    });

    mergeRef.current = merge;
    return () => {
      merge.destroy();
      mergeRef.current = null;
    };
  }, [rel, lang, original, readOnly, dark]);

  useEffect(() => {
    const merge = mergeRef.current;
    if (!merge) return;
    const currentB = merge.b.state.doc.toString();
    if (currentB !== modified) {
      merge.b.dispatch({
        changes: { from: 0, to: currentB.length, insert: modified },
      });
    }
  }, [modified]);

  return <div ref={hostRef} className="ws-cm-merge-host" />;
}
