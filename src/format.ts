import { BUILTIN_RULES } from "./rules.ts";
import type { Finding, Report, Summary } from "./types.ts";

export function summarize(findings: Finding[], files: number): Summary {
  return {
    files,
    errors: findings.filter((f) => f.severity === "error").length,
    warnings: findings.filter((f) => f.severity === "warn").length,
  };
}

export function formatText(report: Report, opts: { color?: boolean } = {}): string {
  const c = (code: string, s: string) => (opts.color ? `\u001b[${code}m${s}\u001b[0m` : s);
  const lines: string[] = [];
  for (const f of report.findings) {
    const sev = f.severity === "error" ? c("31", "error") : c("33", "warn ");
    lines.push(`${f.file}:${f.line}:${f.column}  ${sev}  ${c("2", f.rule)}  ${f.message}`);
    lines.push(`    ${c("2", ">")} ${f.excerpt}`);
    if (f.hint) lines.push(`    ${c("2", "fix:")} ${f.hint}`);
  }
  const s = report.summary;
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const filesWith = new Set(report.findings.map((f) => f.file)).size;
  if (lines.length) lines.push("");
  lines.push(
    report.findings.length
      ? `${plural(s.errors, "error")}, ${plural(s.warnings, "warning")} in ${plural(filesWith, "file")} (${plural(s.files, "file")} checked)`
      : `No findings (${plural(s.files, "file")} checked)`,
  );
  return `${lines.join("\n")}\n`;
}

export function formatJson(report: Report): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}

/** SARIF 2.1.0, for code-scanning dashboards. */
export function formatSarif(report: Report): string {
  const rules = [...new Set(report.findings.map((f) => f.rule))];
  const sarif = {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: report.tool.name,
            version: report.tool.version,
            informationUri: "https://github.com/Qloak-ai/pq-claims-lint",
            rules: rules.map((id) => {
              const b = BUILTIN_RULES.find((r) => r.id === id);
              return { id, shortDescription: { text: b?.summary ?? id }, help: { text: b?.hint ?? "" } };
            }),
          },
        },
        results: report.findings.map((f) => ({
          ruleId: f.rule,
          ruleIndex: rules.indexOf(f.rule),
          level: f.severity === "error" ? "error" : "warning",
          message: { text: `${f.message} ${f.hint}`.trim() },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: f.file },
                region: f.match.includes("\n")
                  ? { startLine: f.line, startColumn: f.column }
                  : { startLine: f.line, startColumn: f.column, endColumn: f.column + f.match.length },
              },
            },
          ],
        })),
      },
    ],
  };
  return `${JSON.stringify(sarif, null, 2)}\n`;
}
