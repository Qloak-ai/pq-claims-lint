import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { DEFAULT_EXCLUDE, matchesAny } from "./config.ts";
import { lintText } from "./lint.ts";
import type { Config, Finding } from "./types.ts";

const MAX_BYTES = 2 * 1024 * 1024;

const toPosix = (p: string) => p.split(sep).join("/");

function gitFiles(dir: string): string[] | null {
  try {
    const out = execFileSync("git", ["-C", dir, "ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 64 * 1024 * 1024,
    });
    return out.split("\0").filter(Boolean).map((f) => join(dir, f));
  } catch {
    return null;
  }
}

function walk(dir: string, out: string[]) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      walk(p, out);
    } else if (entry.isFile()) out.push(p);
  }
}

export interface CollectOptions {
  config: Config;
  /** Use `git ls-files` inside Git work trees (default true). */
  git?: boolean;
  cwd?: string;
}

/** Expand the paths given on the command line into the files to read, relative to cwd. */
export function collectFiles(paths: string[], opts: CollectOptions): string[] {
  const cwd = opts.cwd ?? process.cwd();
  const exclude = [...DEFAULT_EXCLUDE, ...opts.config.exclude];
  const files = new Set<string>();
  for (const p of paths.length ? paths : ["."]) {
    const abs = resolve(cwd, p);
    const st = statSync(abs);
    if (st.isFile()) {
      // A file named on the command line is always read.
      files.add(abs);
      continue;
    }
    const listed = (opts.git ?? true) ? gitFiles(abs) : null;
    const all: string[] = [];
    if (listed) all.push(...listed);
    else walk(abs, all);
    for (const f of all) {
      const rel = toPosix(relative(abs, f));
      const relCwd = toPosix(relative(cwd, f));
      if (matchesAny(rel, exclude) || matchesAny(relCwd, exclude)) continue;
      if (opts.config.include.length && !matchesAny(rel, opts.config.include) && !matchesAny(relCwd, opts.config.include)) continue;
      files.add(f);
    }
  }
  return [...files].sort();
}

export interface LintFilesResult {
  findings: Finding[];
  files: number;
}

export function lintFiles(files: string[], config: Config, cwd = process.cwd()): LintFilesResult {
  const findings: Finding[] = [];
  let count = 0;
  for (const f of files) {
    let buf: Buffer;
    try {
      const st = statSync(f);
      if (!st.isFile() || st.size > MAX_BYTES) continue;
      buf = readFileSync(f);
    } catch {
      continue;
    }
    if (buf.subarray(0, 8000).includes(0)) continue;
    count++;
    const r = relative(cwd, f);
    const rel = r && !r.startsWith("..") ? toPosix(r) : toPosix(f);
    findings.push(...lintText(buf.toString("utf8"), rel, { config }));
  }
  return { findings, files: count };
}
