# Changelog

## 0.1.1 (2026-12-08)

- `undated-claim` no longer fires on interface wording such as "Recently opened" or "recently viewed" (found by
  running the linter over a web app's source).

## 0.1.0 (2026-12-08)

First release.

- Ten rules: `absolute-security`, `fips-206-final`, `fips-number-mismatch`, `fips-validated`, `endorsement`,
  `unconditional-privacy`, `zero-knowledge-claim`, `unsourced-security-bits`, `undated-claim`, `audit-claim`.
- Reads Markdown and text as prose, HTML as visible text, JSX/TSX page copy, and comments in code files.
- Negation, quotation, date and source checks to keep false positives down.
- Ignore comments (`disable-next-line`, `disable-line`, `disable`/`enable` ranges, `disable-file`), each with an
  optional rule list and reason.
- `.pq-claims-lint.json` config with a JSON schema: rule levels, include/exclude globs, per-extension modes, extra
  source markers and custom rules.
- Text, JSON and SARIF 2.1.0 output; exit codes 0/1/2; `--max-warnings`, `--quiet`, `--stdin`.
- CI examples in `ci/`.
