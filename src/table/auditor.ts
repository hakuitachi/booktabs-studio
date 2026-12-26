import * as fs from "node:fs";
import * as path from "node:path";
import { parseNumericCell } from "./converter";
import { TableAuditIssue, TableAuditReport } from "./types";

const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  "build",
  "out",
  "dist",
  ".vscode",
  ".vscode-test",
  "coverage",
]);

function countColumnsInSpec(spec: string): number {
  let s = spec;
  s = s.replace(/\*\{(\d+)\}\{([^}]*)\}/g, (_m, n: string, inner: string) =>
    inner.repeat(Number(n))
  );
  s = s.replace(/\[[^\]]*\]/g, "");
  s = s.replace(/[@><!pmb]\{[^}]*\}/g, (m) => (/[pmb]/.test(m[0]) ? "p" : ""));
  const matches = s.match(/[lcrSXpmb]/g);
  return matches ? matches.length : 0;
}

function splitLatexCells(line: string): string[] {
  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "\\" && i + 1 < line.length) {
      cur += ch + line[i + 1];
      i++;
      continue;
    }
    if (ch === "&") {
      cells.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function stripInlineMath(text: string): string {
  return text
    .replace(/\\\([\s\S]*?\\\)/g, "")
    .replace(/\$\$[\s\S]*?\$\$/g, "")
    .replace(/\$[^$]*\$/g, "");
}

export function auditTexContent(
  content: string,
  filePath: string
): { tablesFound: number; issues: TableAuditIssue[] } {
  const issues: TableAuditIssue[] = [];
  const lines = content.split(/\r?\n/);

  let tablesFound = 0;

  interface TableEnvState {
    startLine: number;
    hasCaption: boolean;
    captionLine: number | null;
    hasLabel: boolean;
    hasScaling: boolean;
    tabularEndLine: number | null;
    tabularStartLine: number | null;
  }

  let tableEnv: TableEnvState | null = null;
  let inTabular = false;
  let tabularStartLine = 0;
  let tabularColCount = 0;
  let tabularRows: { line: number; cells: string[] }[] = [];

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (trimmed.startsWith("%")) continue;

    if (/\\begin\{table\*?\}/.test(rawLine)) {
      tableEnv = {
        startLine: lineNum,
        hasCaption: false,
        captionLine: null,
        hasLabel: false,
        hasScaling: /\\(small|footnotesize|scriptsize|tiny|resizebox|adjustbox)\b/.test(rawLine),
        tabularStartLine: null,
        tabularEndLine: null,
      };
    }

    if (tableEnv) {
      if (/\\(small|footnotesize|scriptsize|tiny|resizebox|adjustbox)\b/.test(rawLine)) {
        tableEnv.hasScaling = true;
      }
      if (/\\caption(?:\[[^\]]*\])?\{/.test(rawLine)) {
        tableEnv.hasCaption = true;
        tableEnv.captionLine = lineNum;
      }
      if (/\\label\{/.test(rawLine)) {
        tableEnv.hasLabel = true;
      }
    }

    const tabMatch = rawLine.match(/\\begin\{tabular\}(?:\[[^\]]*\])?\{([^}]*)\}/);
    if (tabMatch) {
      tablesFound++;
      inTabular = true;
      tabularStartLine = lineNum;
      tabularRows = [];
      const spec = tabMatch[1];
      tabularColCount = countColumnsInSpec(spec);

      if (tableEnv && tableEnv.tabularStartLine === null) {
        tableEnv.tabularStartLine = lineNum;
      }

      if (spec.includes("|")) {
        issues.push({
          code: "TABLE_VERTICAL_RULES",
          severity: "warning",
          file: filePath,
          line: lineNum,
          column: rawLine.indexOf("|") + 1,
          message: `Vertical rule "|" found in tabular spec "{${spec}}". Top venues (NeurIPS/ICML/CVPR/IEEE) recommend booktabs without vertical rules.`,
          suggestion: "Remove vertical '|' rules and separate column groups with \\cmidrule.",
        });
      }

      if (
        tabularColCount >= 8 &&
        !tableEnv?.hasScaling &&
        !/\\(small|footnotesize|scriptsize|resizebox)\b/.test(rawLine)
      ) {
        issues.push({
          code: "TABLE_WIDE_UNSCALED",
          severity: "info",
          file: filePath,
          line: lineNum,
          column: 1,
          message: `Wide table (${tabularColCount} columns) has no \\small / \\footnotesize / \\resizebox scaling.`,
          suggestion: "Add \\small or \\resizebox{\\linewidth}{!}{...} to avoid margin overflow.",
        });
      }
      continue;
    }

    if (inTabular) {
      if (/\\end\{tabular\}/.test(rawLine)) {
        inTabular = false;
        if (tableEnv) {
          tableEnv.tabularEndLine = lineNum;
        }

        if (tabularRows.length >= 3) {
          const dataRows = tabularRows.slice(1);
          const maxCols = Math.max(...dataRows.map((r) => r.cells.length));
          for (let c = 0; c < maxCols; c++) {
            const decSet = new Set<number>();
            let firstDiffLine = tabularStartLine;
            let firstDec: number | null = null;
            for (const r of dataRows) {
              const cellRaw = r.cells[c] ?? "";
              const cleaned = cellRaw
                .replace(/\\(textbf|underline|bfseries)\s*/g, "")
                .replace(/[{}]/g, "")
                .trim();
              const parsed = parseNumericCell(cleaned);
              if (parsed) {
                decSet.add(parsed.decDigits);
                if (firstDec === null) firstDec = parsed.decDigits;
                else if (parsed.decDigits !== firstDec && firstDiffLine === tabularStartLine) {
                  firstDiffLine = r.line;
                }
              }
            }
            if (decSet.size > 1) {
              const list = Array.from(decSet).sort((a, b) => a - b).join(", ");
              issues.push({
                code: "TABLE_INCONSISTENT_DECIMALS",
                severity: "warning",
                file: filePath,
                line: firstDiffLine,
                column: 1,
                message: `Column ${c + 1} has inconsistent decimal precision (${list} decimal places across rows).`,
                suggestion: "Standardize decimal places (e.g. 2 decimals) and align with siunitx S[table-format=...].",
              });
            }
          }
        }
        continue;
      }

      const hlineMatch = rawLine.match(/\\(hline|cline)\b/);
      if (hlineMatch) {
        issues.push({
          code: "TABLE_LEGACY_HLINE",
          severity: "warning",
          file: filePath,
          line: lineNum,
          column: (hlineMatch.index ?? 0) + 1,
          message: `Legacy \\${hlineMatch[1]} used inside tabular instead of booktabs rules.`,
          suggestion: "Replace \\hline / \\cline with \\toprule, \\midrule, \\bottomrule, or \\cmidrule.",
        });
      }

      const unescapedPctIdx = rawLine.search(/(?<!\\)%/);
      if (unescapedPctIdx !== -1) {
        const afterPct = rawLine.slice(unescapedPctIdx + 1);
        if (afterPct.includes("&") || afterPct.includes("\\\\")) {
          issues.push({
            code: "TABLE_UNESCAPED_SPECIAL",
            severity: "error",
            file: filePath,
            line: lineNum,
            column: unescapedPctIdx + 1,
            message: 'Unescaped "%" inside table row comments out subsequent cells/line break.',
            suggestion: 'Escape literal percent signs as "\\%".',
          });
        }
      }

      const codePart =
        unescapedPctIdx !== -1 ? rawLine.slice(0, unescapedPctIdx) : rawLine;

      if (codePart.includes("&") || codePart.includes("\\\\")) {
        const nonMath = stripInlineMath(codePart).replace(
          /\\(label|ref|cite|includegraphics|input)\{[^}]*\}/g,
          ""
        );
        const unescapedUnderscore = nonMath.search(/(?<!\\)_/);
        if (unescapedUnderscore !== -1) {
          issues.push({
            code: "TABLE_UNESCAPED_SPECIAL",
            severity: "error",
            file: filePath,
            line: lineNum,
            column: unescapedUnderscore + 1,
            message: 'Unescaped "_" outside math mode in table cell will cause a LaTeX compile error.',
            suggestion: 'Escape underscores as "\\_" or wrap math expressions in $...$.',
          });
        }

        const rowClean = codePart.replace(/\\\\.*$/, "").trim();
        if (
          rowClean &&
          !/^\\(toprule|midrule|bottomrule|cmidrule|hline|cline|multicolumn)\b/.test(rowClean)
        ) {
          tabularRows.push({ line: lineNum, cells: splitLatexCells(rowClean) });
        }
      }
    }

    if (tableEnv && /\\end\{table\*?\}/.test(rawLine)) {
      if (!tableEnv.hasCaption) {
        issues.push({
          code: "TABLE_MISSING_CAPTION",
          severity: "error",
          file: filePath,
          line: tableEnv.startLine,
          column: 1,
          message: "Table environment is missing a \\caption{...}.",
          suggestion: "Add \\caption{...} above \\begin{tabular} (NeurIPS/IEEE/ICML convention).",
        });
      } else if (
        tableEnv.captionLine !== null &&
        tableEnv.tabularEndLine !== null &&
        tableEnv.captionLine > tableEnv.tabularEndLine
      ) {
        issues.push({
          code: "TABLE_CAPTION_BELOW",
          severity: "warning",
          file: filePath,
          line: tableEnv.captionLine,
          column: 1,
          message:
            "Table \\caption{...} is placed below \\end{tabular}. NeurIPS, ICML, CVPR, and IEEE conventions require table captions above the table.",
          suggestion: "Move \\caption{...} and \\label{...} above \\begin{tabular}.",
        });
      }

      if (!tableEnv.hasLabel) {
        issues.push({
          code: "TABLE_MISSING_LABEL",
          severity: "warning",
          file: filePath,
          line: tableEnv.startLine,
          column: 1,
          message: "Table environment is missing a \\label{tab:...} for cross-referencing.",
          suggestion: "Add \\label{tab:your_table_id} right after \\caption{...}.",
        });
      }

      tableEnv = null;
    }
  }

  return { tablesFound, issues };
}

function walkTexFiles(dir: string, out: string[]): void {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      walkTexFiles(path.join(dir, entry.name), out);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".tex")) {
      out.push(path.join(dir, entry.name));
    }
  }
}

export function auditWorkspaceTables(workspaceRoot: string): TableAuditReport {
  const texFiles: string[] = [];
  walkTexFiles(workspaceRoot, texFiles);
  texFiles.sort();

  const allIssues: TableAuditIssue[] = [];
  let totalTables = 0;

  for (const absPath of texFiles) {
    const content = fs.readFileSync(absPath, "utf8");
    const rel = path.relative(workspaceRoot, absPath).replace(/\\/g, "/");
    const res = auditTexContent(content, rel);
    totalTables += res.tablesFound;
    allIssues.push(...res.issues);
  }

  const counts = {
    error: allIssues.filter((i) => i.severity === "error").length,
    warning: allIssues.filter((i) => i.severity === "warning").length,
    info: allIssues.filter((i) => i.severity === "info").length,
  };

  const penalty = counts.error * 14 + counts.warning * 6 + counts.info * 2;
  const score = Math.max(0, 100 - penalty);

  return {
    scannedFiles: texFiles.length,
    tablesFound: totalTables,
    issues: allIssues,
    counts,
    score,
    generatedAt: new Date().toISOString(),
  };
}
