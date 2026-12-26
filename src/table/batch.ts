import * as fs from "node:fs";
import * as path from "node:path";
import { convertToBooktabs } from "./converter";
import { parseTable } from "./parser";
import {
  BatchExportFileResult,
  BatchExportResult,
  ConvertOptions,
  TableAuditReport,
} from "./types";

const SUPPORTED_EXTS = new Set([".csv", ".tsv", ".md", ".markdown", ".json"]);

function slugifyFile(filename: string): string {
  return (
    filename
      .replace(/\.[^.]+$/, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || "table"
  );
}

export function batchExportTables(
  inputDir: string,
  outputDir: string,
  opts: ConvertOptions = {}
): BatchExportResult {
  fs.mkdirSync(outputDir, { recursive: true });
  const entries = fs
    .readdirSync(inputDir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name));

  const exported: BatchExportFileResult[] = [];
  const skipped: { file: string; reason: string }[] = [];

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (!SUPPORTED_EXTS.has(ext)) continue;

    const sourcePath = path.join(inputDir, entry.name);
    try {
      const raw = fs.readFileSync(sourcePath, "utf8");
      const parsed = parseTable(raw, { sourceName: entry.name });
      const slug = slugifyFile(entry.name);
      const converted = convertToBooktabs(parsed, {
        ...opts,
        label: opts.label ?? `tab:${slug}`,
      });

      const outName = `${slug}.tex`;
      const outPath = path.join(outputDir, outName);
      fs.writeFileSync(outPath, converted.latex, "utf8");

      const relInputDir = path.basename(outputDir);
      const inputSnippet = `\\input{${relInputDir}/${slug}}`;

      exported.push({
        sourceFile: sourcePath,
        outputFile: outPath,
        inputSnippet,
        rows: parsed.rows.length,
        columns: parsed.headers.length,
      });
    } catch (err) {
      skipped.push({
        file: sourcePath,
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const masterSnippet = exported.map((e) => e.inputSnippet).join("\n");
  return {
    inputDir,
    outputDir,
    exported,
    skipped,
    masterSnippet,
  };
}

export function renderAuditReportMarkdown(report: TableAuditReport): string {
  const lines: string[] = [
    "# Booktabs Studio — Workspace Table Typography Audit",
    "",
    `- **Typography Score**: ${report.score} / 100`,
    `- **Scanned Files**: ${report.scannedFiles} \`.tex\` files`,
    `- **Tables Found**: ${report.tablesFound}`,
    `- **Issues**: ${report.counts.error} errors · ${report.counts.warning} warnings · ${report.counts.info} info`,
    `- **Generated**: ${report.generatedAt}`,
    "",
  ];

  if (report.issues.length === 0) {
    lines.push("All scanned tables follow publication-grade `booktabs` typography guidelines.");
    return lines.join("\n") + "\n";
  }

  lines.push("| Severity | Location | Code | Message |");
  lines.push("|---|---|---|---|");
  for (const issue of report.issues) {
    const msg = issue.message.replace(/\|/g, "\\|");
    lines.push(`| ${issue.severity} | \`${issue.file}:${issue.line}\` | \`${issue.code}\` | ${msg} |`);
  }
  lines.push("");
  return lines.join("\n");
}

export function renderAuditReportJson(report: TableAuditReport): string {
  return JSON.stringify(report, null, 2) + "\n";
}
