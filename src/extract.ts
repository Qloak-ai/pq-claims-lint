import type { Mode } from "./types.ts";

/**
 * Every extractor returns a string of exactly the same length as its input, with every character that should not be
 * read replaced by a space (newlines are kept). Offsets in the masked text are therefore offsets in the file.
 */

const blank = (s: string) => s.replace(/[^\n]/g, " ");

function maskRegex(text: string, re: RegExp, keepGroup?: number): string {
  return text.replace(re, (...args) => {
    const whole = args[0] as string;
    if (keepGroup === undefined) return blank(whole);
    const kept = args[keepGroup] as string | undefined;
    if (!kept) return blank(whole);
    const at = whole.indexOf(kept);
    return blank(whole.slice(0, at)) + kept + blank(whole.slice(at + kept.length));
  });
}

/** Markdown: skip fenced code, HTML comments, inline code, link targets and bare URLs. */
export function maskMarkdown(text: string, readCode = false): string {
  const lines = text.split("\n");
  let fence: string | null = null;
  const out = lines.map((line) => {
    const m = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      if (m && m[1]![0] === fence[0] && m[1]!.length >= fence.length) fence = null;
      return readCode && !m ? line : blank(line);
    }
    if (m) {
      fence = m[1]!;
      return blank(line);
    }
    return line;
  });
  let t = out.join("\n");
  t = maskRegex(t, /<!--[\s\S]*?-->/g);
  t = maskRegex(t, /(`+)[^`\n]*?\1/g);
  t = maskRegex(t, /\]\([^)\s]*(?:\s+"[^"]*")?\)/g);
  t = maskRegex(t, /<https?:\/\/[^>\s]+>/g);
  t = maskRegex(t, /https?:\/\/[^\s)>\]]+/g);
  t = maskRegex(t, /<\/?[a-zA-Z][^>]*>/g);
  return t;
}

/** HTML: skip tags, scripts, styles and comments; keep the text people read and alt/title attributes. */
export function maskHtml(text: string): string {
  let t = text;
  t = maskRegex(t, /<!--[\s\S]*?-->/g);
  t = maskRegex(t, /<(script|style)\b[\s\S]*?<\/\1\s*>/gi);
  t = t.replace(/<[a-zA-Z!/][^>]*>/g, (tag) => {
    // Keep alt="..." and title="..." text, blank the rest of the tag.
    const chars = blank(tag).split("");
    for (const m of tag.matchAll(/\b(?:alt|title|aria-label|content)\s*=\s*"([^"]*)"/gi)) {
      const start = (m.index ?? 0) + m[0].indexOf(m[1]!);
      for (let i = 0; i < m[1]!.length; i++) chars[start + i] = tag[start + i]!;
    }
    return chars.join("");
  });
  t = maskRegex(t, /https?:\/\/[^\s"'<>]+/g);
  t = t.replace(/&quot;/g, '"     ').replace(/&#34;/g, '"    ').replace(/&nbsp;/g, "      ");
  return t;
}

interface Syntax {
  line: string[];
  block: Array<[string, string]>;
  strings: string[];
  /** Python-style triple-quoted strings count as comments (docstrings). */
  docstrings?: boolean;
}

const C_LIKE: Syntax = { line: ["//"], block: [["/*", "*/"]], strings: ['"', "'", "`"] };
const RUST_LIKE: Syntax = { line: ["//"], block: [["/*", "*/"]], strings: ['"'] };
const HASH: Syntax = { line: ["#"], block: [], strings: ['"', "'"] };
const PY: Syntax = { line: ["#"], block: [], strings: ['"', "'"], docstrings: true };
const SQL: Syntax = { line: ["--"], block: [["/*", "*/"]], strings: ["'"] };

const SYNTAX_BY_EXT: Record<string, Syntax> = {
  ".ts": C_LIKE, ".mts": C_LIKE, ".cts": C_LIKE, ".js": C_LIKE, ".mjs": C_LIKE, ".cjs": C_LIKE,
  ".tsx": C_LIKE, ".jsx": C_LIKE, ".go": C_LIKE, ".java": C_LIKE, ".kt": C_LIKE, ".swift": C_LIKE,
  ".c": C_LIKE, ".h": C_LIKE, ".cc": C_LIKE, ".cpp": C_LIKE, ".hpp": C_LIKE, ".cs": C_LIKE, ".scala": C_LIKE,
  ".dart": C_LIKE, ".proto": C_LIKE, ".sol": C_LIKE, ".css": C_LIKE, ".scss": C_LIKE,
  ".rs": RUST_LIKE, ".cairo": RUST_LIKE, ".move": RUST_LIKE, ".zig": RUST_LIKE,
  ".py": PY, ".sh": HASH, ".bash": HASH, ".zsh": HASH, ".rb": HASH, ".pl": HASH, ".r": HASH,
  ".toml": HASH, ".yml": HASH, ".yaml": HASH, ".tf": HASH, ".nix": HASH, ".conf": HASH, ".cfg": HASH,
  ".ini": HASH, ".dockerfile": HASH, ".caddyfile": HASH,
  ".sql": SQL, ".lua": SQL,
};

export function syntaxFor(ext: string): Syntax | undefined {
  return SYNTAX_BY_EXT[ext];
}

/** Code: keep comment text only (markers blanked), everything else becomes spaces. */
export function maskComments(text: string, syntax: Syntax): string {
  const out = blank(text).split("");
  let i = 0;
  const n = text.length;
  const startsWith = (s: string) => text.startsWith(s, i);
  while (i < n) {
    if (syntax.docstrings && (startsWith('"""') || startsWith("'''"))) {
      const q = text.slice(i, i + 3);
      const end = text.indexOf(q, i + 3);
      const stop = end < 0 ? n : end;
      for (let k = i + 3; k < stop; k++) out[k] = text[k]!;
      i = end < 0 ? n : end + 3;
      continue;
    }
    const lc = syntax.line.find((m) => startsWith(m));
    if (lc) {
      let j = i + lc.length;
      while (j < n && "/!#".includes(text[j]!) ) j++;
      let end = text.indexOf("\n", j);
      if (end < 0) end = n;
      for (let k = j; k < end; k++) out[k] = text[k]!;
      i = end;
      continue;
    }
    const bc = syntax.block.find(([open]) => startsWith(open));
    if (bc) {
      const [open, close] = bc;
      const end = text.indexOf(close, i + open.length);
      const stop = end < 0 ? n : end;
      let atLineStart = false;
      for (let k = i + open.length; k < stop; k++) {
        const ch = text[k]!;
        if (ch === "\n") {
          atLineStart = true;
          continue;
        }
        if (atLineStart && (ch === " " || ch === "\t")) continue;
        if (atLineStart && ch === "*") {
          atLineStart = false;
          continue;
        }
        atLineStart = false;
        if (k === i + open.length && (ch === "*" || ch === "!")) continue;
        out[k] = ch;
      }
      i = end < 0 ? n : end + close.length;
      continue;
    }
    const q = syntax.strings.find((s) => text[i] === s);
    if (q) {
      let j = i + 1;
      while (j < n && text[j] !== q) {
        if (text[j] === "\\") j++;
        else if (text[j] === "\n" && q !== "`") break;
        j++;
      }
      i = j + 1;
      continue;
    }
    i++;
  }
  // Leave newlines in place so line numbers match.
  for (let k = 0; k < n; k++) if (text[k] === "\n") out[k] = "\n";
  return out.join("");
}

const MD_EXT = new Set([".md", ".mdx", ".markdown", ".txt", ".rst", ".adoc", ".text", ""]);
const HTML_EXT = new Set([".html", ".htm", ".xhtml", ".vue", ".svelte", ".astro", ".svg"]);
/** Files where user-facing text lives in the code itself (JSX). Read whole, not only comments. */
const FULL_EXT = new Set([".tsx", ".jsx"]);
const SKIP_EXT = new Set([
  ".json", ".lock", ".csv", ".tsv", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".pdf", ".woff", ".woff2",
  ".ttf", ".otf", ".mp4", ".mp3", ".wasm", ".so", ".bin", ".zip", ".gz", ".tar", ".map", ".snap", ".sum",
]);

export function defaultMode(ext: string): Mode {
  if (SKIP_EXT.has(ext)) return "skip";
  if (MD_EXT.has(ext)) return "markdown";
  if (HTML_EXT.has(ext)) return "html";
  if (FULL_EXT.has(ext)) return "full";
  if (SYNTAX_BY_EXT[ext]) return "comments";
  return "skip";
}

/** JSX/TSX "full" mode: read everything except import lines, URLs and obvious class-name strings. */
export function maskFull(text: string): string {
  let t = text;
  t = maskRegex(t, /^\s*import\b[^\n]*$/gm);
  t = maskRegex(t, /https?:\/\/[^\s"'`<>)]+/g);
  t = maskRegex(t, /className\s*=\s*(?:"[^"]*"|'[^']*'|\{`[^`]*`\})/g);
  return t;
}

export function mask(text: string, mode: Mode, ext: string, readMarkdownCode = false): string {
  switch (mode) {
    case "markdown":
      return maskMarkdown(text, readMarkdownCode);
    case "html":
      return maskHtml(text);
    case "full":
      return maskFull(text);
    case "comments": {
      const syntax = SYNTAX_BY_EXT[ext] ?? C_LIKE;
      return maskComments(text, syntax);
    }
    case "skip":
      return blank(text);
  }
}
