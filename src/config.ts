import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { BUILTIN_RULES } from "./rules.ts";
import type { Config, CustomRuleConfig, Level, Mode } from "./types.ts";

export const CONFIG_FILE = ".pq-claims-lint.json";

export const DEFAULT_EXCLUDE = [
  "**/node_modules/**",
  "**/.git/**",
  "**/dist/**",
  "**/build/**",
  "**/target/**",
  "**/vendor/**",
  "**/coverage/**",
  "**/.next/**",
  "**/out/**",
  "**/*.min.js",
  "**/package-lock.json",
  "**/pnpm-lock.yaml",
  "**/yarn.lock",
  "**/Cargo.lock",
];

export const DEFAULT_CONFIG: Config = {
  rules: {},
  include: [],
  exclude: [],
  modes: {},
  sourceMarkers: [],
  customRules: [],
  markdownCode: false,
};

export class ConfigError extends Error {}

const LEVELS = new Set<Level>(["error", "warn", "off"]);
const MODES = new Set<Mode>(["full", "comments", "markdown", "html", "skip"]);
const KEYS = new Set(["$schema", "rules", "include", "exclude", "modes", "sourceMarkers", "customRules", "markdownCode"]);

function strings(v: unknown, what: string): string[] {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) throw new ConfigError(`${what} must be an array of strings`);
  return v as string[];
}

function checkRegex(src: string, what: string) {
  try {
    new RegExp(src);
  } catch (e) {
    throw new ConfigError(`${what} is not a valid regular expression: ${(e as Error).message}`);
  }
}

/** Validate a parsed config object and fill in defaults. Throws ConfigError with a readable message. */
export function parseConfig(input: unknown, where = CONFIG_FILE): Config {
  if (typeof input !== "object" || input === null || Array.isArray(input)) throw new ConfigError(`${where}: must be a JSON object`);
  const o = input as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!KEYS.has(k)) throw new ConfigError(`${where}: unknown key "${k}"`);

  const custom: CustomRuleConfig[] = [];
  if (o.customRules !== undefined) {
    if (!Array.isArray(o.customRules)) throw new ConfigError(`${where}: customRules must be an array`);
    for (const [i, c] of o.customRules.entries()) {
      const r = c as Partial<CustomRuleConfig>;
      const at = `${where}: customRules[${i}]`;
      if (typeof r.id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(r.id)) throw new ConfigError(`${at}.id must be lower-case letters, digits and dashes`);
      if (BUILTIN_RULES.some((b) => b.id === r.id)) throw new ConfigError(`${at}.id "${r.id}" clashes with a built-in rule`);
      if (typeof r.pattern !== "string") throw new ConfigError(`${at}.pattern must be a string`);
      if (typeof r.message !== "string") throw new ConfigError(`${at}.message must be a string`);
      if (r.level !== undefined && r.level !== "error" && r.level !== "warn") throw new ConfigError(`${at}.level must be "error" or "warn"`);
      if (r.flags !== undefined && (typeof r.flags !== "string" || !/^[imsu]*$/.test(r.flags))) throw new ConfigError(`${at}.flags may only use i, m, s, u`);
      checkRegex(r.pattern, `${at}.pattern`);
      if (r.unlessSentence !== undefined) checkRegex(r.unlessSentence, `${at}.unlessSentence`);
      if (r.unlessBlock !== undefined) checkRegex(r.unlessBlock, `${at}.unlessBlock`);
      custom.push(r as CustomRuleConfig);
    }
  }

  const known = new Set([...BUILTIN_RULES.map((r) => r.id), ...custom.map((c) => c.id)]);
  const rules: Record<string, Level> = {};
  if (o.rules !== undefined) {
    if (typeof o.rules !== "object" || o.rules === null || Array.isArray(o.rules)) throw new ConfigError(`${where}: rules must be an object`);
    for (const [id, level] of Object.entries(o.rules as Record<string, unknown>)) {
      if (!known.has(id)) throw new ConfigError(`${where}: unknown rule "${id}"`);
      if (!LEVELS.has(level as Level)) throw new ConfigError(`${where}: rule "${id}" must be "error", "warn" or "off"`);
      rules[id] = level as Level;
    }
  }

  const modes: Record<string, Mode> = {};
  if (o.modes !== undefined) {
    if (typeof o.modes !== "object" || o.modes === null || Array.isArray(o.modes)) throw new ConfigError(`${where}: modes must be an object`);
    for (const [ext, mode] of Object.entries(o.modes as Record<string, unknown>)) {
      if (!ext.startsWith(".")) throw new ConfigError(`${where}: modes keys are extensions like ".tsx"`);
      if (!MODES.has(mode as Mode)) throw new ConfigError(`${where}: mode for "${ext}" must be one of ${[...MODES].join(", ")}`);
      modes[ext.toLowerCase()] = mode as Mode;
    }
  }

  const sourceMarkers = strings(o.sourceMarkers, `${where}: sourceMarkers`);
  sourceMarkers.forEach((s, i) => checkRegex(s, `${where}: sourceMarkers[${i}]`));
  if (o.markdownCode !== undefined && typeof o.markdownCode !== "boolean") throw new ConfigError(`${where}: markdownCode must be true or false`);

  return {
    rules,
    include: strings(o.include, `${where}: include`),
    exclude: strings(o.exclude, `${where}: exclude`),
    modes,
    sourceMarkers,
    customRules: custom,
    markdownCode: (o.markdownCode as boolean | undefined) ?? false,
  };
}

export function loadConfig(path: string): Config {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (e) {
    throw new ConfigError(`cannot read ${path}: ${(e as Error).message}`);
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (e) {
    throw new ConfigError(`${path}: not valid JSON: ${(e as Error).message}`);
  }
  return parseConfig(json, path);
}

/** The config file in `dir`, or the defaults if there is none. */
export function findConfig(dir: string): Config {
  const p = join(dir, CONFIG_FILE);
  return existsSync(p) ? loadConfig(p) : DEFAULT_CONFIG;
}

/** Minimal glob: `**` any number of directories, `*` anything but `/`, `?` one character. */
export function globToRegExp(glob: string): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === "*") {
      if (glob[i + 1] === "*") {
        const slash = glob[i + 2] === "/";
        re += slash ? "(?:.*/)?" : ".*";
        i += slash ? 2 : 1;
      } else re += "[^/]*";
    } else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

export function matchesAny(path: string, globs: string[]): boolean {
  return globs.some((g) => {
    const re = globToRegExp(g);
    // A pattern without a slash also matches the base name anywhere ("*.md").
    return re.test(path) || (!g.includes("/") && re.test(path.split("/").pop() ?? path));
  });
}
