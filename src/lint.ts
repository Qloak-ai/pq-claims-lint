import { extname, basename } from "node:path";
import { defaultMode, mask } from "./extract.ts";
import { BUILTIN_RULES, isNegated, isQuoted, withSourceMarkers } from "./rules.ts";
import type { Config, Context, Finding, Mode, Rule, Severity } from "./types.ts";
import { DEFAULT_CONFIG } from "./config.ts";

interface Span {
  start: number;
  end: number;
}

/** File extension used to pick a mode; Dockerfile and Caddyfile have none. */
export function extOf(file: string): string {
  const base = basename(file).toLowerCase();
  if (base === "dockerfile" || base.startsWith("dockerfile.")) return ".dockerfile";
  if (base === "caddyfile") return ".caddyfile";
  return extname(base);
}

function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") starts.push(i + 1);
  return starts;
}

function position(starts: number[], offset: number): { line: number; column: number } {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid]! <= offset) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo + 1, column: offset - starts[lo]! + 1 };
}

const MD_BREAK = /^\s{0,3}(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|\||>|<\/?(?:p|div|h[1-6]|li|ul|ol|table|tr|td|br|img|sub|details|summary)\b)/i;
const MD_SINGLE = /^\s{0,3}(?:#{1,6}\s|\|)/;

/** Paragraphs (or comment blocks): runs of lines that still have text after masking. */
export function blocks(raw: string, masked: string, mode: Mode): Span[] {
  const out: Span[] = [];
  const rawLines = raw.split("\n");
  const maskedLines = masked.split("\n");
  let offset = 0;
  let cur: Span | null = null;
  const close = () => {
    if (cur) out.push(cur);
    cur = null;
  };
  let prevQuote = false;
  for (let i = 0; i < maskedLines.length; i++) {
    const m = maskedLines[i]!;
    const r = rawLines[i]!;
    const quote = /^\s{0,3}>/.test(r);
    const quoteCont = quote && prevQuote;
    prevQuote = quote;
    const lineEnd = offset + m.length;
    if (m.trim() === "") {
      close();
    } else {
      const structural = mode === "markdown" && !quoteCont && MD_BREAK.test(r);
      if (structural) close();
      if (!cur) cur = { start: offset, end: lineEnd };
      else cur.end = lineEnd;
      if (mode === "markdown" && MD_SINGLE.test(r)) close();
    }
    offset = lineEnd + 1;
  }
  close();
  return out;
}

const SENTENCE_END = /[.!?]+["'”’)\]*_]*\s+(?=[A-Z0-9"“(\[*_`]|$)|\s\|\s|\s[—–]\s/g;

export function sentences(block: string): Span[] {
  const out: Span[] = [];
  let start = 0;
  SENTENCE_END.lastIndex = 0;
  for (let m = SENTENCE_END.exec(block); m; m = SENTENCE_END.exec(block)) {
    const end = m.index + m[0].length;
    out.push({ start, end });
    start = end;
  }
  if (start < block.length) out.push({ start, end: block.length });
  return out;
}

type Disabled = Map<number, Set<string> | "all">;

const DIRECTIVE = /pq-claims-lint-(disable-file|disable-next-line|disable-line|disable|enable)\b([^\n]*)/g;

function directiveRules(rest: string): Set<string> | "all" {
  const cut = rest.split(/-->|\*\/|\s--\s/)[0] ?? "";
  const ids = cut.split(/[\s,]+/).filter((t) => /^[a-z0-9][a-z0-9-]*$/.test(t));
  return ids.length ? new Set(ids) : "all";
}

function addDisabled(map: Disabled, line: number, rules: Set<string> | "all") {
  const cur = map.get(line);
  if (cur === "all" || rules === "all") map.set(line, "all");
  else map.set(line, new Set([...(cur ?? []), ...rules]));
}

/** Lines (1-based) where rules are switched off by comments in the file. */
export function disabledLines(raw: string): Disabled {
  const map: Disabled = new Map();
  const lines = raw.split("\n");
  const open: Array<{ rules: Set<string> | "all"; from: number }> = [];
  const fileWide: Array<Set<string> | "all"> = [];
  lines.forEach((text, i) => {
    const line = i + 1;
    DIRECTIVE.lastIndex = 0;
    for (let m = DIRECTIVE.exec(text); m; m = DIRECTIVE.exec(text)) {
      const kind = m[1]!;
      const rules = directiveRules(m[2] ?? "");
      if (kind === "disable-file") fileWide.push(rules);
      else if (kind === "disable-line") addDisabled(map, line, rules);
      else if (kind === "disable-next-line") addDisabled(map, line + 1, rules);
      else if (kind === "disable") open.push({ rules, from: line });
      else if (kind === "enable") {
        const closing = open.splice(0, open.length);
        for (const o of closing) for (let l = o.from; l <= line; l++) addDisabled(map, l, o.rules);
      }
    }
  });
  for (const o of open) for (let l = o.from; l <= lines.length; l++) addDisabled(map, l, o.rules);
  for (const rules of fileWide) for (let l = 1; l <= lines.length; l++) addDisabled(map, l, rules);
  return map;
}

function isDisabled(map: Disabled, line: number, rule: string): boolean {
  const d = map.get(line);
  return d === "all" || (d !== undefined && d.has(rule));
}

function excerpt(raw: string, s: Span): string {
  const t = raw.slice(s.start, s.end).replace(/\s+/g, " ").trim();
  return t.length > 200 ? `${t.slice(0, 197)}...` : t;
}

/** Turn the configuration into the list of active rules with their severities. */
export function activeRules(config: Config): Array<{ rule: Rule; severity: Severity }> {
  const extraMarkers = config.sourceMarkers.map((s) => new RegExp(s, "i"));
  const custom: Rule[] = config.customRules.map((c) => {
    const unlessS = c.unlessSentence ? new RegExp(c.unlessSentence, "i") : undefined;
    const unlessB = c.unlessBlock ? new RegExp(c.unlessBlock, "i") : undefined;
    const flags = new Set((c.flags ?? "i").split(""));
    flags.add("g");
    return {
      id: c.id,
      level: c.level ?? "warn",
      summary: c.message,
      pattern: new RegExp(c.pattern, [...flags].join("")),
      message: () => c.message,
      hint: c.hint ?? "",
      negatable: c.negatable ?? true,
      keep: (ctx: Context) => !(unlessS?.test(ctx.sentence) ?? false) && !(unlessB?.test(ctx.rawBlock) ?? false),
    };
  });
  const rules = [...withSourceMarkers(BUILTIN_RULES, extraMarkers), ...custom];
  const out: Array<{ rule: Rule; severity: Severity }> = [];
  for (const rule of rules) {
    const level = config.rules[rule.id] ?? rule.level;
    if (level === "off") continue;
    out.push({ rule, severity: level });
  }
  return out;
}

export interface LintTextOptions {
  config?: Config;
  /** Override the mode picked from the file extension. */
  mode?: Mode;
}

/** Lint one file's text. `file` is only used for the extension and the report. */
export function lintText(text: string, file: string, opts: LintTextOptions = {}): Finding[] {
  const config = opts.config ?? DEFAULT_CONFIG;
  const ext = extOf(file);
  const mode = opts.mode ?? config.modes[ext] ?? defaultMode(ext);
  if (mode === "skip") return [];
  const raw = text.replace(/\r\n?/g, (m) => (m.length === 2 ? " \n" : "\n"));
  const masked = mask(raw, mode, ext, config.markdownCode);
  const starts = lineStarts(raw);
  const off = disabledLines(raw);
  const rules = activeRules(config);
  const findings: Finding[] = [];
  const seen = new Set<string>();

  for (const b of blocks(raw, masked, mode)) {
    const blockText = masked.slice(b.start, b.end);
    const rawBlock = raw.slice(b.start, b.end);
    const sents = sentences(blockText);
    for (const { rule, severity } of rules) {
      const re = new RegExp(rule.pattern.source, rule.pattern.flags.includes("g") ? rule.pattern.flags : `${rule.pattern.flags}g`);
      for (let m = re.exec(blockText); m; m = re.exec(blockText)) {
        if (m[0].length === 0) {
          re.lastIndex++;
          continue;
        }
        const s = sents.find((x) => m!.index >= x.start && m!.index < x.end) ?? { start: 0, end: blockText.length };
        const ctx: Context = {
          sentence: blockText.slice(s.start, s.end),
          index: m.index - s.start,
          block: blockText,
          rawBlock,
          match: m,
          heading: mode === "markdown" && /^\s{0,3}#{1,6}\s/.test(rawBlock),
        };
        if (isQuoted(ctx)) continue;
        if (rule.negatable !== false && isNegated(ctx)) continue;
        if (rule.keep && !rule.keep(ctx)) continue;
        const abs = b.start + m.index;
        const pos = position(starts, abs);
        if (isDisabled(off, pos.line, rule.id)) continue;
        // One finding per rule per sentence is enough to point at it.
        const key = `${rule.id}:${b.start + s.start}`;
        if (seen.has(key)) continue;
        seen.add(key);
        findings.push({
          file,
          line: pos.line,
          column: pos.column,
          rule: rule.id,
          severity,
          message: rule.message(m),
          match: m[0],
          excerpt: excerpt(raw, { start: b.start + s.start, end: b.start + s.end }),
          hint: rule.hint,
        });
      }
    }
  }
  findings.sort((a, b) => a.line - b.line || a.column - b.column || a.rule.localeCompare(b.rule));
  return findings;
}
