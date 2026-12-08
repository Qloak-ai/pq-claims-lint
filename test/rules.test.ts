import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lintText } from "../src/lint.ts";
import { BUILTIN_RULES } from "../src/rules.ts";
import type { Finding } from "../src/types.ts";

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const lint = (name: string) => lintText(fixture(name), name);
const brief = (fs: Finding[]) => fs.map((f) => `${f.line}:${f.rule}`);
const one = (text: string, file = "x.md") => brief(lintText(text, file));

test("bad.md: every built-in rule fires once, on the right line", () => {
  const got = lint("bad.md");
  assert.deepEqual(brief(got), [
    "3:absolute-security",
    "5:fips-206-final",
    "7:fips-number-mismatch",
    "9:fips-validated",
    "11:unconditional-privacy",
    "13:zero-knowledge-claim",
    "15:unsourced-security-bits",
    "17:undated-claim",
    "19:endorsement",
    "21:audit-claim",
  ]);
  const ids = new Set(got.map((f) => f.rule));
  for (const r of BUILTIN_RULES) assert.ok(ids.has(r.id), `rule ${r.id} has a bad.md case`);
});

test("good.md: hedged, negated, quoted, dated and sourced text gives no findings", () => {
  assert.deepEqual(lint("good.md"), []);
});

test("findings carry position, severity, match, excerpt and hint", () => {
  const [f] = lintText("Intro line.\n\nThe vault is quantum-proof.\n", "README.md");
  assert.ok(f);
  assert.equal(f.file, "README.md");
  assert.equal(f.line, 3);
  assert.equal(f.column, 14);
  assert.equal(f.severity, "error");
  assert.equal(f.match, "quantum-proof");
  assert.equal(f.excerpt, "The vault is quantum-proof.");
  assert.match(f.hint, /believed to resist/);
});

test("absolute-security variants", () => {
  for (const s of ["It is unhackable.", "Quantum proof keys.", "A quantumproof wallet.", "100% secure storage.", "Military-grade crypto.", "Guaranteed secure.", "Fully quantum-safe vaults.", "Quantum-safe forever."]) {
    assert.deepEqual(one(s), ["1:absolute-security"], s);
  }
  assert.deepEqual(one("This is not quantum-proof."), []);
  assert.deepEqual(one("Never call it unbreakable."), []);
  assert.deepEqual(one("No setup, quantum-proof vault."), ["1:absolute-security"], "the negation sits in another clause");
});

test("fips-206-final allows a draft label and the standardising process", () => {
  assert.deepEqual(one("Falcon, FIPS 206."), ["1:fips-206-final"]);
  assert.deepEqual(one("Falcon (draft FIPS 206)."), []);
  assert.deepEqual(one("FN-DSA (FIPS 206 initial public draft)."), []);
  assert.deepEqual(one("NIST is standardising it as FN-DSA (FIPS 206)."), []);
  assert.deepEqual(one("FIPS 206 is not yet final."), []);
});

test("fips-number-mismatch pairs each number with the nearest algorithm", () => {
  assert.deepEqual(one("ML-KEM (FIPS 203), ML-DSA (FIPS 204), SLH-DSA (FIPS 205)."), []);
  assert.deepEqual(one("SLH-DSA (FIPS 204)."), ["1:fips-number-mismatch"]);
  assert.deepEqual(one("Kyber is FIPS 205."), ["1:fips-number-mismatch"]);
  assert.deepEqual(one("FIPS 204 (ML-DSA) is final."), []);
  assert.deepEqual(one("FIPS 203 is a standard."), [], "no algorithm named: nothing to compare");
  assert.deepEqual(one("Dilithium, now FIPS 203."), ["1:fips-number-mismatch"]);
});

test("fips-validated", () => {
  assert.deepEqual(one("It is FIPS-certified."), ["1:fips-validated"]);
  assert.deepEqual(one("NIST certified signatures."), ["1:fips-validated"]);
  assert.deepEqual(one("Certified by NIST."), ["1:fips-validated"]);
  assert.deepEqual(one("It implements FIPS 203; it is not FIPS validated."), []);
});

test("unconditional-privacy and zero-knowledge-claim", () => {
  assert.deepEqual(one("Completely anonymous transfers."), ["1:unconditional-privacy"]);
  assert.deepEqual(one("Transfers are untraceable."), ["1:unconditional-privacy"]);
  assert.deepEqual(one("Transfers are not untraceable."), []);
  assert.deepEqual(one("A zero-knowledge proof of your balance."), ["1:zero-knowledge-claim"]);
  assert.deepEqual(one("A zero-knowledge proof that hides your balance."), []);
  assert.deepEqual(one("A zero-knowledge version needs trace randomisation."), []);
  assert.deepEqual(one("## Zero-knowledge for STARKs"), []);
  assert.deepEqual(one("**Zero-knowledge.**"), []);
});

test("unsourced-security-bits looks for a source in the whole paragraph", () => {
  assert.deepEqual(one("It has 128-bit security."), ["1:unsourced-security-bits"]);
  assert.deepEqual(one("Security of 256 bits."), ["1:unsourced-security-bits"]);
  assert.deepEqual(one("It has 128-bit security\n(NIST category 1)."), []);
  assert.deepEqual(one("It has 128 bits of security, see [the paper](https://example.org/p)."), []);
  assert.deepEqual(one("It has 100 bits of security (conjectured)."), []);
  assert.deepEqual(one("It has 128-bit security.\n\nNIST category 1."), ["1:unsourced-security-bits"], "another paragraph does not count");
});

test("undated-claim looks for a date in the paragraph", () => {
  assert.deepEqual(one("Coming soon."), ["1:undated-claim"]);
  assert.deepEqual(one("Ethereum recently picked a hash."), ["1:undated-claim"]);
  assert.deepEqual(one("Ethereum picked a hash on 2026-11-24, recently."), []);
  assert.deepEqual(one("It will ship in March 2027."), []);
  assert.deepEqual(one("It will ship next year."), ["1:undated-claim"]);
  assert.deepEqual(one("It will ship in Q1 2027."), []);
  assert.deepEqual(one("We sample recently active addresses."), []);
  assert.deepEqual(one("Recently opened coins stay in this list."), [], "UI wording, not a claim");
});

test("endorsement and audit-claim want a link", () => {
  assert.deepEqual(one("Trusted by leading exchanges."), ["1:endorsement"]);
  assert.deepEqual(one("In partnership with Google."), ["1:endorsement"]);
  assert.deepEqual(one("Backed by Coinbase ([post](https://example.com/post))."), []);
  assert.deepEqual(one("Fully audited."), ["1:audit-claim"]);
  assert.deepEqual(one("Formally verified, see <a href=\"https://x.example/r\">the report</a>."), []);
  assert.deepEqual(one("Not audited yet."), []);
  assert.deepEqual(one("It has not been audited by anyone."), []);
});

test("quoted mentions are not claims", () => {
  assert.deepEqual(one('Avoid words like "unbreakable" in docs.'), []);
  assert.deepEqual(one("We don’t write “quantum-proof”."), []);
  assert.deepEqual(one("Writing 'military-grade' is a red flag."), []);
});

test("Markdown: code fences, inline code, link targets and HTML comments are skipped", () => {
  assert.deepEqual(one("```\nquantum-proof\n```"), []);
  assert.deepEqual(one("Run `--quantum-proof` now."), []);
  assert.deepEqual(one("See [the page](https://example.com/unbreakable-crypto)."), []);
  assert.deepEqual(one("<!-- quantum-proof -->"), []);
  assert.deepEqual(one("See https://example.com/unbreakable now."), []);
});

test("Markdown: list items and table rows are separate contexts", () => {
  assert.deepEqual(one("- Released in 2026.\n- Coming soon."), ["2:undated-claim"]);
  assert.deepEqual(one("| a | b |\n|---|---|\n| 2026 | 128-bit security |"), ["3:unsourced-security-bits"]);
  assert.deepEqual(one("> Not proven\n> unbreakable."), [], "a block quote spanning lines is one paragraph");
});

test("CRLF files keep the right line numbers", () => {
  assert.deepEqual(one("Intro.\r\n\r\nIt is unhackable.\r\n"), ["3:absolute-security"]);
});
