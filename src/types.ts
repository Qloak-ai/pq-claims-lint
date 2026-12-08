export type Level = "error" | "warn" | "off";
export type Severity = "error" | "warn";

/** How a file is read: the whole text, or only its comments. */
export type Mode = "full" | "comments" | "markdown" | "html" | "skip";

export interface Finding {
  /** Path relative to the directory the linter was run from, with forward slashes. */
  file: string;
  line: number;
  column: number;
  rule: string;
  severity: Severity;
  message: string;
  /** The exact text that matched. */
  match: string;
  /** The sentence around the match, shortened. */
  excerpt: string;
  /** What to write instead. */
  hint: string;
}

export interface Context {
  /** The sentence that holds the match (masked text: code, URLs inside code spans and markup are blank). */
  sentence: string;
  /** Where the match starts inside `sentence`. */
  index: number;
  /** The paragraph or comment block that holds the match. */
  block: string;
  /** The same paragraph before masking, so links and URLs are still there. */
  rawBlock: string;
  match: RegExpExecArray;
  /** True when the match sits in a Markdown heading. */
  heading: boolean;
}

export interface Rule {
  id: string;
  level: Severity;
  summary: string;
  message: (m: RegExpExecArray) => string;
  hint: string;
  pattern: RegExp;
  /** Return true to keep the finding. Called after the shared negation/quotation filter. */
  keep?: (ctx: Context) => boolean;
  /** If false, a negation in front of the match does not drop it. Default true. */
  negatable?: boolean;
}

export interface CustomRuleConfig {
  id: string;
  pattern: string;
  flags?: string;
  level?: Severity;
  message: string;
  hint?: string;
  /** Drop the finding when the sentence matches this pattern. */
  unlessSentence?: string;
  /** Drop the finding when the paragraph matches this pattern. */
  unlessBlock?: string;
  negatable?: boolean;
}

export interface Config {
  rules: Record<string, Level>;
  include: string[];
  exclude: string[];
  modes: Record<string, Mode>;
  /** Extra regular expressions that count as a source or measurement marker for security-bit numbers. */
  sourceMarkers: string[];
  customRules: CustomRuleConfig[];
  /** Read fenced code blocks in Markdown too. Default false. */
  markdownCode: boolean;
}

export interface Summary {
  files: number;
  errors: number;
  warnings: number;
}

export interface Report {
  tool: { name: string; version: string };
  summary: Summary;
  findings: Finding[];
}
