import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { run, VERSION, type Io } from "../src/cli.ts";

const dir = fileURLToPath(new URL("./fixtures/", import.meta.url));
const bin = fileURLToPath(new URL("../src/bin.ts", import.meta.url));

function call(argv: string[], opts: { cwd?: string; stdin?: string } = {}) {
  let out = "";
  let err = "";
  const io: Io = {
    stdout: (s) => (out += s),
    stderr: (s) => (err += s),
    readStdin: () => opts.stdin ?? "",
    cwd: opts.cwd ?? dir,
    isTty: false,
  };
  const code = run(argv, io);
  return { code, out, err };
}

test("exit 1 on errors, 0 when clean", () => {
  assert.equal(call(["bad.md"]).code, 1);
  assert.equal(call(["good.md"]).code, 0);
});

test("warnings alone exit 0, unless --max-warnings is exceeded", () => {
  const warnOnly = ["--rule", "absolute-security=off", "--rule", "fips-206-final=off", "--rule", "fips-number-mismatch=off", "--rule", "fips-validated=off", "--rule", "endorsement=off", "bad.md"];
  assert.equal(call(warnOnly).code, 0);
  assert.equal(call([...warnOnly, "--max-warnings", "5"]).code, 0);
  assert.equal(call([...warnOnly, "--max-warnings", "4"]).code, 1);
});

test("exit 2 on bad usage or a bad config", () => {
  assert.equal(call(["--format", "xml", "bad.md"]).code, 2);
  assert.equal(call(["--nope"]).code, 2);
  assert.equal(call(["--rule", "made-up=warn", "bad.md"]).code, 2);
  assert.equal(call(["--rule", "absolute-security"]).code, 2);
  assert.equal(call(["--config", "missing.json", "bad.md"]).code, 2);
  assert.equal(call(["no-such-file.md"]).code, 2);
  const tmp = mkdtempSync(join(tmpdir(), "pqcl-"));
  try {
    writeFileSync(join(tmp, ".pq-claims-lint.json"), "{ not json");
    const r = call(["."], { cwd: tmp });
    assert.equal(r.code, 2);
    assert.match(r.err, /not valid JSON/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("text output: location, rule, excerpt, fix and a summary line", () => {
  const { out } = call(["bad.md"]);
  assert.match(out, /^bad\.md:3:14 {2}error {2}absolute-security {2}"quantum-proof" is an absolute claim/m);
  assert.match(out, /^ {4}> Our vault is quantum-proof\.$/m);
  assert.match(out, /^ {4}fix: /m);
  assert.match(out, /5 errors, 5 warnings in 1 file \(1 file checked\)\n$/);
  assert.equal(call(["good.md"]).out, "No findings (1 file checked)\n");
});

test("--quiet keeps errors only", () => {
  const { out } = call(["--quiet", "--format", "json", "bad.md"]);
  const report = JSON.parse(out);
  assert.equal(report.summary.warnings, 0);
  assert.equal(report.summary.errors, 5);
});

test("JSON output has a stable shape", () => {
  const { out, code } = call(["--format", "json", "bad.md", "code.ts"]);
  assert.equal(code, 1);
  const report = JSON.parse(out);
  assert.deepEqual(report.tool, { name: "pq-claims-lint", version: VERSION });
  assert.deepEqual(report.summary, { files: 2, errors: 7, warnings: 5 });
  assert.deepEqual(Object.keys(report.findings[0]).sort(), ["column", "excerpt", "file", "hint", "line", "match", "message", "rule", "severity"]);
  assert.equal(report.findings[0].file, "bad.md");
});

test("SARIF output is 2.1.0 with one result per finding", () => {
  const { out } = call(["--format", "sarif", "bad.md"]);
  const sarif = JSON.parse(out);
  assert.equal(sarif.version, "2.1.0");
  const run0 = sarif.runs[0];
  assert.equal(run0.tool.driver.name, "pq-claims-lint");
  assert.equal(run0.results.length, 10);
  for (const r of run0.results) {
    assert.ok(["error", "warning"].includes(r.level));
    assert.equal(run0.tool.driver.rules[r.ruleIndex].id, r.ruleId);
    assert.ok(r.locations[0].physicalLocation.region.startLine > 0);
  }
});

test("SARIF leaves endColumn out when a match spans lines", () => {
  const { out } = call(["--format", "sarif", "--stdin"], { stdin: "Payments are fully\nprivate." });
  const region = JSON.parse(out).runs[0].results[0].locations[0].physicalLocation.region;
  assert.deepEqual(region, { startLine: 1, startColumn: 14 });
});

test("--output writes the report to a file", () => {
  const tmp = mkdtempSync(join(tmpdir(), "pqcl-"));
  try {
    const r = call(["--format", "json", "--output", join(tmp, "r.json"), join(dir, "bad.md")], { cwd: tmp });
    assert.equal(r.out, "");
    assert.equal(JSON.parse(readFileSync(join(tmp, "r.json"), "utf8")).summary.errors, 5);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("--stdin with a file name that picks the mode", () => {
  assert.equal(call(["--stdin"], { stdin: "It is unhackable." }).code, 1);
  assert.equal(call(["--stdin", "--stdin-filename", "a.ts"], { stdin: 'const s = "unhackable";' }).code, 0);
  assert.equal(call(["--stdin", "--stdin-filename=a.ts"], { stdin: "// unhackable" }).code, 1);
});

test("config file in the working directory is picked up", () => {
  const r = call(["--format", "json", "."], { cwd: join(dir, "repo") });
  const report = JSON.parse(r.out);
  assert.deepEqual(report.findings.map((f: { rule: string }) => f.rule), ["audit-claim", "no-safe-forever"]);
});

test("--help, --version and --list-rules", () => {
  assert.match(call(["--help"]).out, /Usage: pq-claims-lint/);
  assert.equal(call(["--version"]).out, `${VERSION}\n`);
  const list = call(["--list-rules"]).out;
  assert.match(list, /^absolute-security +error /m);
  assert.match(list, /^undated-claim +warn /m);
});

test("the bin runs as a process and sets the exit code", () => {
  const ok = spawnSync(process.execPath, [bin, "good.md"], { cwd: dir, encoding: "utf8" });
  assert.equal(ok.status, 0);
  const bad = spawnSync(process.execPath, [bin, "--format", "json", "bad.md"], { cwd: dir, encoding: "utf8" });
  assert.equal(bad.status, 1);
  assert.equal(JSON.parse(bad.stdout).summary.errors, 5);
  const piped = execFileSync(process.execPath, [bin, "--stdin"], { input: "Fine text.", encoding: "utf8" });
  assert.equal(piped, "No findings (1 file checked)\n");
});
