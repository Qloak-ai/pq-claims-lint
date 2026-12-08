import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { lintText } from "../src/lint.ts";
import { collectFiles, lintFiles } from "../src/files.ts";
import { findConfig, globToRegExp, matchesAny, parseConfig, ConfigError, DEFAULT_CONFIG } from "../src/config.ts";
import { maskComments, syntaxFor } from "../src/extract.ts";
import type { Finding } from "../src/types.ts";

const dir = fileURLToPath(new URL("./fixtures/", import.meta.url));
const fixture = (name: string) => readFileSync(dir + name, "utf8");
const brief = (fs: Finding[]) => fs.map((f) => `${f.line}:${f.rule}`);

test("TypeScript: comments are read, strings and template literals are not", () => {
  assert.deepEqual(brief(lintText(fixture("code.ts"), "code.ts")), ["1:absolute-security", "5:fips-number-mismatch"]);
});

test("Rust: doc comments read, lifetimes don't confuse the string scanner", () => {
  assert.deepEqual(brief(lintText(fixture("code.rs"), "code.rs")), ["1:fips-206-final", "3:unconditional-privacy"]);
});

test("Python: docstrings and # comments are read", () => {
  assert.deepEqual(brief(lintText(fixture("script.py"), "script.py")), ["2:fips-validated", "3:undated-claim"]);
});

test("HTML: text and alt attributes are read; scripts, styles, comments and URLs are not", () => {
  assert.deepEqual(brief(lintText(fixture("page.html"), "page.html")), ["9:absolute-security", "10:absolute-security"]);
});

test("TSX: user-facing JSX text is read; imports and class names are not", () => {
  assert.deepEqual(brief(lintText(fixture("Banner.tsx"), "Banner.tsx")), ["6:absolute-security", "7:unconditional-privacy"]);
});

test("unknown and binary-ish extensions are skipped", () => {
  assert.deepEqual(lintText("quantum-proof", "data.json"), []);
  assert.deepEqual(lintText("quantum-proof", "image.png"), []);
});

test("ignore comments: next-line, line, ranges and rule lists", () => {
  assert.deepEqual(brief(lintText(fixture("ignore.md"), "ignore.md")), ["14:undated-claim", "17:absolute-security"]);
});

test("disable-file switches rules off for the whole file", () => {
  assert.deepEqual(lintText("<!-- pq-claims-lint-disable-file -->\nIt is unhackable. Coming soon.", "a.md"), []);
  assert.deepEqual(
    brief(lintText("<!-- pq-claims-lint-disable-file undated-claim -->\nIt is unhackable. Coming soon.", "a.md")),
    ["2:absolute-security"],
  );
});

test("maskComments keeps the length and the newlines", () => {
  const src = 'const a = "x"; // hello\n/* block\n * more */ b();\n';
  const out = maskComments(src, syntaxFor(".ts")!);
  assert.equal(out.length, src.length);
  assert.equal(out.split("\n").length, src.split("\n").length);
  assert.match(out, /hello/);
  assert.match(out, /more/);
  assert.doesNotMatch(out, /const|b\(\)/);
});

test("globs", () => {
  assert.ok(globToRegExp("**/node_modules/**").test("a/node_modules/b/c.md"));
  assert.ok(globToRegExp("**/node_modules/**").test("node_modules/x.md"));
  assert.ok(globToRegExp("docs/*.md").test("docs/a.md"));
  assert.ok(!globToRegExp("docs/*.md").test("docs/sub/a.md"));
  assert.ok(matchesAny("deep/dir/README.md", ["*.md"]));
  assert.ok(!matchesAny("deep/dir/README.txt", ["*.md"]));
});

test("config: validation errors are readable", () => {
  assert.throws(() => parseConfig({ rules: { nope: "warn" } }), (e: unknown) => e instanceof ConfigError && /unknown rule "nope"/.test(e.message));
  assert.throws(() => parseConfig({ rules: { "undated-claim": "loud" } }), ConfigError);
  assert.throws(() => parseConfig({ surprise: 1 }), /unknown key/);
  assert.throws(() => parseConfig({ customRules: [{ id: "x", pattern: "(", message: "m" }] }), /not a valid regular expression/);
  assert.throws(() => parseConfig({ customRules: [{ id: "absolute-security", pattern: "a", message: "m" }] }), /clashes/);
  assert.throws(() => parseConfig({ modes: { tsx: "full" } }), /extensions/);
  assert.throws(() => parseConfig([]), /JSON object/);
  assert.deepEqual(parseConfig({}), DEFAULT_CONFIG);
});

test("config: levels, custom rules, modes and source markers apply", () => {
  const config = parseConfig({
    rules: { "absolute-security": "warn", "undated-claim": "off" },
    modes: { ".ts": "full" },
    sourceMarkers: ["\\bper our spec\\b"],
    customRules: [{ id: "no-forever", pattern: "\\bforever safe\\b", message: "m", unlessSentence: "\\bnot\\b" }],
  });
  const fs = lintText("It is unhackable. Coming soon. It is forever safe. It is not forever safe.", "a.md", { config });
  assert.deepEqual(fs.map((f) => `${f.rule}:${f.severity}`), ["absolute-security:warn", "no-forever:warn"]);
  assert.deepEqual(brief(lintText('const s = "a quantum-proof vault";', "a.ts", { config })), ["1:absolute-security"], "full mode reads strings");
  assert.deepEqual(lintText("It has 128-bit security per our spec.", "a.md", { config }), []);
});

test("collectFiles + lintFiles on a fixture tree: default and config excludes, binary skip", () => {
  const root = dir + "repo";
  const config = findConfig(root);
  const files = collectFiles(["."], { config, git: false, cwd: root });
  const rel = files.map((f) => f.slice(root.length + 1)).sort();
  assert.deepEqual(rel, [".pq-claims-lint.json", "README.md", "docs/blob.md", "docs/guide.md"]);
  const { findings } = lintFiles(files, config, root);
  assert.deepEqual(
    findings.map((f) => `${f.file}:${f.line}:${f.rule}:${f.severity}`),
    ["README.md:5:audit-claim:error", "README.md:7:no-safe-forever:warn"],
  );
});
