<p align="center"><img src=".github/preview.png" alt="pq-claims-lint" width="100%"></p>

A linter that catches post-quantum overclaims in READMEs, docs, web pages and code comments, and suggests honest
wording.

[qloak-ai.xyz](https://qloak-ai.xyz) · [X](https://x.com/qloakai) · [All repos](https://github.com/Qloak-ai)

Security copy tends to grow bolder than the maths behind it. A vault becomes `quantum-proof`, Falcon gets cited as
`FIPS 206` as if it were final, a page says `FIPS validated` or `128-bit security` with nothing to back it, and a
changelog promises a network `will launch` with no date attached. pq-claims-lint flags those phrases and tells you
what to write instead. Status: 0.1.1, beta.

```text
$ pq-claims-lint docs/
docs/vault.md:3:14  error  absolute-security  "quantum-proof" is an absolute claim that no scheme can back up.
    > Our vault is quantum-proof.
    fix: Say what it resists and on what assumption, e.g. "believed to resist known quantum attacks (hash-based)".
docs/vault.md:5:30  error  fips-206-final  FIPS 206 (FN-DSA / Falcon) is cited as final; it is a draft.
    > Keys are signed with Falcon (FIPS 206) on every device.
    fix: Write "Falcon (FN-DSA, draft FIPS 206)" and date it, or leave the number out.

2 errors, 0 warnings in 1 file (12 files checked)
```

## What it does

- Ten wording rules, from absolute claims and wrong FIPS numbers to unsourced security levels and undated promises.
- Reads Markdown and plain text as prose, HTML as visible text, JSX/TSX page copy, and comments in code files.
- Skips quoted and negated phrases, and accepts a date, link or source marker in the same paragraph.
- Ignore comments with an optional rule list and reason, a JSON config with a schema, and custom rules.
- Text, JSON and SARIF 2.1.0 output, so it drops into CI and code scanning.

## Quick start

From a checkout (no runtime dependencies; Node.js 20.19 or newer):

```sh
git clone https://github.com/Qloak-ai/pq-claims-lint.git
cd pq-claims-lint
npm ci
npm run build
node dist/bin.js --help
```

Or run a tagged version straight from GitHub:

```sh
npx -y github:Qloak-ai/pq-claims-lint#v0.1.1 .
```

Typical runs:

```sh
pq-claims-lint                         # the current directory
pq-claims-lint README.md docs/ src/    # files and directories
pq-claims-lint --format json .         # machine-readable report
pq-claims-lint --format sarif -o pq.sarif .
pq-claims-lint --max-warnings 0 .      # warnings fail the run too
pq-claims-lint --quiet .               # errors only
pq-claims-lint --rule undated-claim=off --rule audit-claim=error .
cat page.md | pq-claims-lint --stdin --stdin-filename page.md
```

Exit codes: `0` no errors, `1` errors (or more warnings than `--max-warnings`), `2` bad usage or a bad config file.

## How it works

### Rules

| Rule | Default | Flags | Doesn't flag |
|---|---|---|---|
| `absolute-security` | error | `quantum-proof`, `unbreakable`, `unhackable`, `100% secure`, `military-grade`, `fully quantum-safe` | the word in quotes, or after a negation in the same clause (`is not ...`, `never call it ...`) |
| `fips-206-final` | error | `FIPS 206` cited as a finished standard | `draft FIPS 206`, `FIPS 206 (initial public draft)`, `being standardised as` |
| `fips-number-mismatch` | error | an algorithm next to the wrong number, e.g. `ML-KEM (FIPS 204)` | ML-KEM 203, ML-DSA 204, SLH-DSA 205, FN-DSA draft 206 |
| `fips-validated` | error | `FIPS validated`, `FIPS 140-3 certified`, `NIST certified` | `not FIPS validated` |
| `endorsement` | error | `endorsed by NIST`, `backed by Coinbase`, `partnered with`, `trusted by leading ...` | the same paragraph links to the evidence |
| `unconditional-privacy` | warn | `fully private`, `completely anonymous`, `untraceable` | negated text |
| `zero-knowledge-claim` | warn | `zero-knowledge` with no word on what is hidden | sentences that say what is hidden or revealed, headings, plans (`a zero-knowledge version needs ...`) |
| `unsourced-security-bits` | warn | `128 bits of security`, `256-bit security` | a source in the same paragraph: a link, a footnote, `measured`, `proven`, `conjectured`, a NIST category, an RFC/FIPS/SP number |
| `undated-claim` | warn | `will launch`, `recently`, `coming soon`, `next year`, `just announced` | a date in the same paragraph: `2026-12-08`, `March 2027`, `Q1 2027`, a year |
| `audit-claim` | warn | `audited by`, `fully audited`, `formally verified` | the same paragraph links to the report; `not audited` |

`pq-claims-lint --list-rules` prints this list. Every rule is a wording check: it points at a phrase that needs a
qualifier, a date or a source. Whether the claim itself is true is still for a person to judge.

### Files it reads

Inside a Git work tree it reads the files `git ls-files` lists (tracked and untracked, minus ignored); `--no-git` walks
the directory instead. `node_modules`, `dist`, `build`, `target`, `vendor`, `coverage` and lock files are always
skipped, as are binary files and files over 2 MB.

| Files | Read as |
|---|---|
| `.md`, `.mdx`, `.txt`, `.rst`, `.adoc` | prose; fenced code, inline code, link targets, bare URLs, HTML tags and comments are skipped |
| `.html`, `.vue`, `.svelte`, `.astro`, `.svg` | visible text plus `alt`, `title`, `aria-label` and `content` attributes; scripts, styles and comments are skipped |
| `.tsx`, `.jsx` | everything except imports, URLs and `className` strings (that is where page copy lives) |
| `.ts`, `.js`, `.rs`, `.go`, `.sol`, `.cairo`, `.java`, `.py`, `.sh`, `.toml`, `.yml` and other code | comments only (and Python docstrings) |
| `.json`, lock files, images, archives | skipped |

Each paragraph (or block of comment lines) is one context: a date or a link anywhere in that paragraph counts.
Markdown list items, headings and table rows are their own contexts.

### Ignore comments

Use the comment syntax of the file. Anything after ` -- ` is a reason and is ignored by the linter.

<!-- pq-claims-lint-disable -->
```md
<!-- pq-claims-lint-disable-next-line absolute-security -- quoting the vendor's own page -->
The vendor calls its product unbreakable.

Coming soon. <!-- pq-claims-lint-disable-line undated-claim -->

<!-- pq-claims-lint-disable undated-claim, audit-claim -->
... a block that quotes an old announcement ...
<!-- pq-claims-lint-enable -->

<!-- pq-claims-lint-disable-file -->
```
<!-- pq-claims-lint-enable -->

```ts
// pq-claims-lint-disable-next-line undated-claim -- quoted from an issue title
```

No rule list means every rule.

### Configuration

Put `.pq-claims-lint.json` in the working directory, or pass `--config <file>`. The schema lives in
[schema/pq-claims-lint.schema.json](schema/pq-claims-lint.schema.json).

```json
{
  "$schema": "https://raw.githubusercontent.com/Qloak-ai/pq-claims-lint/main/schema/pq-claims-lint.schema.json",
  "rules": { "undated-claim": "error", "zero-knowledge-claim": "off" },
  "include": ["**/*.md", "site/**"],
  "exclude": ["docs/quotes/**"],
  "modes": { ".mdx": "markdown", ".ts": "full" },
  "sourceMarkers": ["\\bper the spec\\b"],
  "customRules": [
    {
      "id": "no-safe-for-decades",
      "pattern": "\\bsafe for (?:decades|ever)\\b",
      "level": "warn",
      "message": "Nobody can promise a time span.",
      "hint": "Say what it resists today and on what assumption."
    }
  ]
}
```

An unknown key, an unknown rule id or a regular expression that does not compile stops the run with exit code 2,
so a typo cannot quietly switch a check off.

### CI

[ci/github-actions.yml](ci/github-actions.yml) is a GitHub Actions workflow ready to copy: a plain run plus an
optional SARIF upload to the code-scanning tab. [ci/pre-commit.sh](ci/pre-commit.sh) is a Git hook that lints only
staged files. Both pin a tag of this repository; swap in the commit you have reviewed.

### As a library

```ts
import { lintText, parseConfig } from "@qloak/pq-claims-lint";

const config = parseConfig({ rules: { "undated-claim": "off" } });
const findings = lintText(markdown, "README.md", { config });
// [{ file, line, column, rule, severity, message, match, excerpt, hint }]
```

## Limits

- English only and pattern-based. It reads wording, not meaning: a claim phrased in a way no rule expects slips
  through, and a fine sentence can still be flagged (silence it with an ignore comment and a reason).
- The negation check only looks at the clause before the match (`not`, `never`, `no`, `without`, ...). Double
  negatives and sarcasm fool it.
- `undated-claim` takes any year in the paragraph as a date, so an old year next to `will launch` passes.
- Links are not fetched: a link counts as a source without being checked.
- Beta and not audited. See [SECURITY.md](SECURITY.md).

## Development

```sh
npm ci
npm test            # type check + node:test suites (Node.js 22.18+ runs the TypeScript tests directly)
npm run lint:self   # lint this repository with itself
npm run build       # dist/
```

## License

MIT, see [LICENSE](LICENSE).
