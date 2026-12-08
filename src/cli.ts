import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ConfigError, findConfig, loadConfig } from "./config.ts";
import { collectFiles, lintFiles } from "./files.ts";
import { formatJson, formatSarif, formatText, summarize } from "./format.ts";
import { lintText } from "./lint.ts";
import { BUILTIN_RULES } from "./rules.ts";
import type { Config, Level, Report } from "./types.ts";

export const VERSION: string = (
  JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }
).version;

const HELP = `pq-claims-lint ${VERSION}
Find post-quantum overclaims in docs, READMEs, web pages and code comments.

Usage: pq-claims-lint [options] [paths...]        (default path: .)

Options:
  -f, --format <text|json|sarif>   output format (default: text)
  -o, --output <file>              write the report to a file instead of stdout
  -c, --config <file>              config file (default: ./.pq-claims-lint.json if present)
  -r, --rule <id>=<error|warn|off> override one rule; repeatable
      --max-warnings <n>           exit 1 when there are more than n warnings
      --quiet                      report errors only
      --no-git                     walk directories instead of using git ls-files
      --stdin                      read text from stdin
      --stdin-filename <name>      file name used for stdin (picks the mode, default: stdin.md)
      --list-rules                 print the rules and their default levels
      --color / --no-color         force colour on or off in text output
  -v, --version                    print the version
  -h, --help                       print this help

Exit codes: 0 no errors, 1 errors (or too many warnings), 2 bad usage or config.
Switch a rule off for one line with a comment: pq-claims-lint-disable-next-line <rule> -- reason
`;

interface Args {
  paths: string[];
  format: "text" | "json" | "sarif";
  output?: string;
  config?: string;
  rules: Record<string, Level>;
  maxWarnings?: number;
  quiet: boolean;
  git: boolean;
  stdin: boolean;
  stdinFilename: string;
  listRules: boolean;
  color?: boolean;
  help: boolean;
  version: boolean;
}

class UsageError extends Error {}

export function parseArgs(argv: string[]): Args {
  const a: Args = { paths: [], format: "text", rules: {}, quiet: false, git: true, stdin: false, stdinFilename: "stdin.md", listRules: false, help: false, version: false };
  const need = (i: number, flag: string) => {
    const v = argv[i + 1];
    if (v === undefined || (v.startsWith("-") && v !== "-")) throw new UsageError(`${flag} needs a value`);
    return v;
  };
  for (let i = 0; i < argv.length; i++) {
    let arg = argv[i]!;
    let inline: string | undefined;
    if (arg.startsWith("--") && arg.includes("=")) {
      inline = arg.slice(arg.indexOf("=") + 1);
      arg = arg.slice(0, arg.indexOf("="));
    }
    const value = (flag: string) => {
      if (inline !== undefined) return inline;
      const v = need(i, flag);
      i++;
      return v;
    };
    switch (arg) {
      case "-f":
      case "--format": {
        const v = value(arg);
        if (v !== "text" && v !== "json" && v !== "sarif") throw new UsageError(`unknown format "${v}"`);
        a.format = v;
        break;
      }
      case "-o":
      case "--output":
        a.output = value(arg);
        break;
      case "-c":
      case "--config":
        a.config = value(arg);
        break;
      case "-r":
      case "--rule": {
        const v = value(arg);
        const m = /^([a-z0-9-]+)=(error|warn|off)$/.exec(v);
        if (!m) throw new UsageError(`--rule wants <id>=<error|warn|off>, got "${v}"`);
        a.rules[m[1]!] = m[2] as Level;
        break;
      }
      case "--max-warnings": {
        const v = value(arg);
        if (!/^\d+$/.test(v)) throw new UsageError("--max-warnings wants a whole number");
        a.maxWarnings = Number(v);
        break;
      }
      case "--quiet":
        a.quiet = true;
        break;
      case "--no-git":
        a.git = false;
        break;
      case "--stdin":
        a.stdin = true;
        break;
      case "--stdin-filename":
        a.stdinFilename = value(arg);
        break;
      case "--list-rules":
        a.listRules = true;
        break;
      case "--color":
        a.color = true;
        break;
      case "--no-color":
        a.color = false;
        break;
      case "-h":
      case "--help":
        a.help = true;
        break;
      case "-v":
      case "--version":
        a.version = true;
        break;
      default:
        if (arg.startsWith("-") && arg !== "-") throw new UsageError(`unknown option ${arg}`);
        a.paths.push(arg);
    }
  }
  return a;
}

export interface Io {
  stdout: (s: string) => void;
  stderr: (s: string) => void;
  readStdin: () => string;
  cwd: string;
  isTty: boolean;
}

/** Run the CLI; returns the exit code. */
export function run(argv: string[], io: Io): number {
  let args: Args;
  try {
    args = parseArgs(argv);
  } catch (e) {
    io.stderr(`pq-claims-lint: ${(e as Error).message}\nTry --help.\n`);
    return 2;
  }
  if (args.help) {
    io.stdout(HELP);
    return 0;
  }
  if (args.version) {
    io.stdout(`${VERSION}\n`);
    return 0;
  }
  if (args.listRules) {
    for (const r of BUILTIN_RULES) io.stdout(`${r.id.padEnd(26)} ${r.level.padEnd(6)} ${r.summary}\n`);
    return 0;
  }

  let config: Config;
  try {
    config = args.config ? loadConfig(resolve(io.cwd, args.config)) : findConfig(io.cwd);
    const known = new Set([...BUILTIN_RULES.map((r) => r.id), ...config.customRules.map((c) => c.id)]);
    for (const id of Object.keys(args.rules)) if (!known.has(id)) throw new ConfigError(`unknown rule "${id}" in --rule`);
    config = { ...config, rules: { ...config.rules, ...args.rules } };
  } catch (e) {
    io.stderr(`pq-claims-lint: ${(e as Error).message}\n`);
    return 2;
  }

  let findings;
  let files: number;
  try {
    if (args.stdin) {
      findings = lintText(io.readStdin(), args.stdinFilename, { config });
      files = 1;
    } else {
      const list = collectFiles(args.paths, { config, git: args.git, cwd: io.cwd });
      ({ findings, files } = lintFiles(list, config, io.cwd));
    }
  } catch (e) {
    io.stderr(`pq-claims-lint: ${(e as Error).message}\n`);
    return 2;
  }
  if (args.quiet) findings = findings.filter((f) => f.severity === "error");

  const report: Report = { tool: { name: "pq-claims-lint", version: VERSION }, summary: summarize(findings, files), findings };
  const color = args.color ?? (io.isTty && !args.output && !process.env.NO_COLOR);
  const out = args.format === "json" ? formatJson(report) : args.format === "sarif" ? formatSarif(report) : formatText(report, { color });
  if (args.output) writeFileSync(resolve(io.cwd, args.output), out);
  else io.stdout(out);

  if (report.summary.errors > 0) return 1;
  if (args.maxWarnings !== undefined && report.summary.warnings > args.maxWarnings) return 1;
  return 0;
}
