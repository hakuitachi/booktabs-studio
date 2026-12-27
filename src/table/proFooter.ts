import { convertToBooktabs } from "./converter";
import { ParsedTable } from "./types";

export const UNLOCK_PRO_LABEL = "Unlock Pro ($19)";

export interface ProOpportunity {
  /** Cells that Pro ablation highlighting would bold or underline in this table. */
  ablationHighlights: number;
  /** Numeric columns that Pro would align with siunitx S[table-format=...]. */
  siunitxColumns: number;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * Counts Pro-only improvements for a table without changing the free output.
 * Runs the Pro conversion in memory and discards its LaTeX.
 */
export function countProOpportunities(table: ParsedTable): ProOpportunity {
  const pro = convertToBooktabs(table, {
    wrapTable: false,
    ablationHighlight: true,
    useSiunitx: true,
    includePreambleHint: false,
  });
  return {
    ablationHighlights: pro.highlightedCells.length,
    siunitxColumns: pro.columnSpecs.filter((s) => s.isNumeric).length,
  };
}

/** Short quantified phrase, e.g. "6 more ablation highlights and 3 siunitx columns available in Pro". */
export function describeProOpportunity(opp: ProOpportunity): string {
  const parts: string[] = [];
  if (opp.ablationHighlights > 0) {
    parts.push(`${plural(opp.ablationHighlights, "ablation highlight", "ablation highlights")}`);
  }
  if (opp.siunitxColumns > 0) {
    parts.push(`siunitx alignment for ${plural(opp.siunitxColumns, "numeric column", "numeric columns")}`);
  }
  if (parts.length === 0) {
    return "Pro adds workspace audit and batch export";
  }
  return `Pro adds ${parts.join(" and ")}`;
}

/** One LaTeX comment line appended to the end of a free conversion. */
export function freeConversionFooter(opp: ProOpportunity): string {
  return `% Booktabs Studio: ${describeProOpportunity(opp)} · ${UNLOCK_PRO_LABEL}`;
}

/** Notification text shown after a free conversion (user-initiated only). */
export function freeConversionNotice(rows: number, cols: number, opp: ProOpportunity): string {
  return `Booktabs Studio: Converted the full ${rows}×${cols} table (all rows and columns) to booktabs LaTeX. ${capitalize(describeProOpportunity(opp))} · ${UNLOCK_PRO_LABEL}.`;
}

/** Notification text shown after formatting existing LaTeX tables. */
export function freeFormatNotice(tablesFormatted: number, hlinesUpgraded: number, verticalRules: number): string {
  const base =
    `Booktabs Studio: Formatted ${plural(tablesFormatted, "table", "tables")}` +
    (hlinesUpgraded > 0 ? ` and upgraded ${plural(hlinesUpgraded, "\\hline rule", "\\hline rules")}` : "") +
    ".";
  const pro =
    verticalRules > 0
      ? `${plural(verticalRules, "vertical rule", "vertical rules")} can be flagged by the Pro workspace audit`
      : "workspace audit and batch export available in Pro";
  return `${base} ${capitalize(pro)} · ${UNLOCK_PRO_LABEL}.`;
}

/** Counts "|" column separators inside \\begin{tabular}{...} specs. */
export function countVerticalRules(latexText: string): number {
  const re = /\\begin\{tabular\*?\}(?:\[[^\]]*\])?\{([^}]*)\}/g;
  let count = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(latexText)) !== null) {
    count += (m[1].match(/\|/g) || []).length;
  }
  return count;
}

/** Pro-gate prompt for the workspace audit, quantified with the issues found locally. */
export function auditGateMessage(tablesFound: number, issues: number): string {
  if (tablesFound === 0) {
    return `Workspace Table Typography Audit requires Booktabs Studio Pro ($19 one-time). ${UNLOCK_PRO_LABEL} or activate a license key.`;
  }
  return (
    `Workspace Table Typography Audit requires Booktabs Studio Pro ($19 one-time). ` +
    `${plural(issues, "table issue", "table issues")} in ${plural(tablesFound, "table", "tables")} available in Pro · ${UNLOCK_PRO_LABEL}.`
  );
}

/** Pro-gate prompt for ablation conversion, quantified for the active table. */
export function ablationGateMessage(opp: ProOpportunity | null): string {
  const head = "ML Ablation Auto-Highlight & siunitx Alignment requires Booktabs Studio Pro ($19 one-time).";
  if (!opp) return `${head} ${UNLOCK_PRO_LABEL} or activate a license key.`;
  return `${head} ${capitalize(describeProOpportunity(opp))} · ${UNLOCK_PRO_LABEL}.`;
}

/** Pro-gate prompt for batch export, quantified with convertible files in the workspace. */
export function batchGateMessage(candidateFiles: number | null): string {
  const head = "One-Click Batch Table Export requires Booktabs Studio Pro ($19 one-time).";
  if (candidateFiles === null || candidateFiles === 0) {
    return `${head} ${UNLOCK_PRO_LABEL} or activate a license key.`;
  }
  return `${head} ${plural(candidateFiles, "table file", "table files")} in this workspace available in Pro · ${UNLOCK_PRO_LABEL}.`;
}

function capitalize(s: string): string {
  return s.length ? s[0].toUpperCase() + s.slice(1) : s;
}
