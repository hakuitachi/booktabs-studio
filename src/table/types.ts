export type TableInputFormat = "csv" | "tsv" | "markdown" | "json";
export type ColumnAlignment = "l" | "c" | "r";
export type MetricDirection = "max" | "min" | "none";

export interface ParsedTable {
  format: TableInputFormat;
  headers: string[];
  rows: string[][];
  alignments?: ColumnAlignment[];
  sourceName?: string;
}

export interface ParsedNumericCell {
  raw: string;
  mean: number;
  meanStr: string;
  std?: number;
  stdStr?: string;
  hasSign: boolean;
  intDigits: number;
  decDigits: number;
  stdDigits: number;
  isPercent: boolean;
}

export interface SiunitxColumnSpec {
  columnIndex: number;
  isNumeric: boolean;
  hasSign: boolean;
  maxIntDigits: number;
  maxDecDigits: number;
  hasUncertainty: boolean;
  maxStdDigits: number;
  /** e.g. "S[table-format=2.2(2)]" or "S[table-format=3.1]" or "l" */
  spec: string;
}

export interface ConvertOptions {
  /** Wrap in \begin{table}[t]...\end{table} (default: true) */
  wrapTable?: boolean;
  /** Use table* for two-column papers (default: false) */
  twoColumn?: boolean;
  /** Caption text (default derived from sourceName or generic) */
  caption?: string;
  /** Label suffix without "tab:" prefix or full label (default derived from sourceName) */
  label?: string;
  /** Pro: Auto-bold best and underline second-best per metric column */
  ablationHighlight?: boolean;
  /** Pro: Use multi-column siunitx S[table-format=...] alignment */
  useSiunitx?: boolean;
  /** Optional explicit per-column direction overrides */
  columnDirections?: Record<number, MetricDirection>;
  /** Include preamble \usepackage comment hint (default: true) */
  includePreambleHint?: boolean;
}

export interface ConvertResult {
  latex: string;
  columnSpecs: SiunitxColumnSpec[];
  directions: MetricDirection[];
  highlightedCells: { row: number; col: number; rank: 1 | 2; value: number }[];
  warnings: string[];
}

export interface FormatTableOptions {
  /** Upgrade \hline -> \toprule / \midrule / \bottomrule (default: true) */
  upgradeHline?: boolean;
  /** Strip vertical | rules from tabular spec when upgrading (default: false) */
  stripVerticalRules?: boolean;
  /** Indent inside tabular (default: "  ") */
  indent?: string;
}

export interface FormatTableResult {
  text: string;
  tablesFormatted: number;
  hlinesUpgraded: number;
}

export type AuditSeverity = "error" | "warning" | "info";

export type AuditIssueCode =
  | "TABLE_VERTICAL_RULES"
  | "TABLE_LEGACY_HLINE"
  | "TABLE_MISSING_CAPTION"
  | "TABLE_MISSING_LABEL"
  | "TABLE_CAPTION_BELOW"
  | "TABLE_INCONSISTENT_DECIMALS"
  | "TABLE_UNESCAPED_SPECIAL"
  | "TABLE_WIDE_UNSCALED";

export interface TableAuditIssue {
  code: AuditIssueCode;
  severity: AuditSeverity;
  file: string;
  line: number; // 1-based
  column: number; // 1-based
  message: string;
  suggestion: string;
}

export interface TableAuditReport {
  scannedFiles: number;
  tablesFound: number;
  issues: TableAuditIssue[];
  counts: { error: number; warning: number; info: number };
  score: number; // 0..100
  generatedAt: string;
}

export interface BatchExportFileResult {
  sourceFile: string;
  outputFile: string;
  inputSnippet: string;
  rows: number;
  columns: number;
}

export interface BatchExportResult {
  inputDir: string;
  outputDir: string;
  exported: BatchExportFileResult[];
  skipped: { file: string; reason: string }[];
  masterSnippet: string;
}
