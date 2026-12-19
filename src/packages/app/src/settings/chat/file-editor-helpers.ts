import { isHtmlFile, isMarkdownFile, isSvgFile } from "./editor-helpers";

export interface DirEntryRow {
  name: string;
  rel: string;
  isDir: boolean;
  size: number;
  modifiedMs: number;
  gitStatus?: string | null;
}

export interface ReadFileResponse {
  kind: "text" | "image" | "binary";
  rel: string;
  fullPath?: string;
  size: number;
  modifiedMs?: number;
  hash?: string;
  content?: string;
  eol?: "crlf" | "lf";
  editable?: boolean;
  truncated?: boolean;
  dataUrl?: string;
  svgDataUrl?: string | null;
  reason?: string;
}

export type ViewMode = "edit" | "split" | "preview" | "diff" | "conflict";

export interface OpenFileTab {
  rel: string;
  name: string;
  kind: "text" | "image" | "binary";
  size: number;
  hash: string;
  eol: "crlf" | "lf";
  editable: boolean;
  truncated: boolean;
  savedContent: string;
  draftContent: string;
  dataUrl?: string;
  svgDataUrl?: string | null;
  reason?: string;
  mode: ViewMode;
  loading?: boolean;
  error?: string | null;
  saving?: boolean;
  savedNotice?: boolean;
  syncedNotice?: boolean;
  conflict?: { diskHash: string; diskContent: string } | null;
  gitDiff?: {
    loaded: boolean;
    isGit: boolean;
    tracked: boolean;
    headContent: string | null;
  };
}

export function defaultModeFor(rel: string, kind: "text" | "image" | "binary"): ViewMode {
  if (kind !== "text") return "preview";
  if (isMarkdownFile(rel) || isHtmlFile(rel)) return "split";
  if (isSvgFile(rel)) return "preview";
  return "edit";
}

export function parentDirOf(rel: string): string {
  const idx = rel.lastIndexOf("/");
  return idx >= 0 ? rel.slice(0, idx) : "";
}

export function fileNameOf(rel: string): string {
  const idx = rel.lastIndexOf("/");
  return idx >= 0 ? rel.slice(idx + 1) : rel;
}
