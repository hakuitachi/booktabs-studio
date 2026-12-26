import {
  ColumnAlignment,
  ConvertOptions,
  ConvertResult,
  MetricDirection,
  ParsedNumericCell,
  ParsedTable,
  SiunitxColumnSpec,
} from "./types";

/**
 * Parses a numeric cell including optional sign, decimal, percent, and mean ± std uncertainty.
 * Supports: "94.2", "-1.35", "94.2%", "94.2 ± 0.3", "94.2 +/- 0.3", "94.2 \pm 0.3"
 */
export function parseNumericCell(raw: string): ParsedNumericCell | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Strip optional surrounding $ ... $ for math-wrapped numbers
  const unwrapped = trimmed.replace(/^\$(.*)\$$/, "$1").trim();

  // Match mean ± std
  const uncMatch = unwrapped.match(
    /^([+-]?\d+(?:\.\d+)?)\s*(?:±|\+\/-|\\pm|\$\\pm\$)\s*(\d+(?:\.\d+)?)\s*(%)?$/
  );
  if (uncMatch) {
    const meanStr = uncMatch[1];
    const stdStr = uncMatch[2];
    const isPercent = Boolean(uncMatch[3]);
    const mean = Number(meanStr);
    const std = Number(stdStr);
    if (!Number.isFinite(mean) || !Number.isFinite(std)) return null;
    const unsignedMean = meanStr.replace(/^[+-]/, "");
    const [intPart, decPart = ""] = unsignedMean.split(".");
    const stdUnsigned = stdStr.replace(/^0\./, "").replace(/\./g, "");
    return {
      raw: trimmed,
      mean,
      meanStr,
      std,
      stdStr,
      hasSign: meanStr.startsWith("-") || meanStr.startsWith("+"),
      intDigits: intPart.length,
      decDigits: decPart.length,
      stdDigits: stdUnsigned.length,
      isPercent,
    };
  }

  // Match plain number (with optional trailing %)
  const plainMatch = unwrapped.match(/^([+-]?\d+(?:\.\d+)?)\s*(%)?$/);
  if (plainMatch) {
    const meanStr = plainMatch[1];
    const isPercent = Boolean(plainMatch[2]);
    const mean = Number(meanStr);
    if (!Number.isFinite(mean)) return null;
    const unsignedMean = meanStr.replace(/^[+-]/, "");
    const [intPart, decPart = ""] = unsignedMean.split(".");
    return {
      raw: trimmed,
      mean,
      meanStr,
      hasSign: meanStr.startsWith("-") || meanStr.startsWith("+"),
      intDigits: intPart.length,
      decDigits: decPart.length,
      stdDigits: 0,
      isPercent,
    };
  }

  return null;
}

/**
 * Infers optimization direction for a column from its header.
 * Explicit ↑ / ↓ arrows always take priority over keyword heuristics.
 */
export function inferColumnDirection(header: string): MetricDirection {
  const h = header.trim();
  if (/↑|\\uparrow|\(\s*higher\s*\)/i.test(h)) return "max";
  if (/↓|\\downarrow|\(\s*lower\s*\)/i.test(h)) return "min";

  const lower = h.toLowerCase();
  if (
    /\b(fid|loss|err|error|mae|mse|rmse|mape|latency|time|flops|gflops|params|memory|vram|ppl|perplexity|wer|cer|ece|nll|cost)\b/.test(
      lower
    )
  ) {
    return "min";
  }
  if (
    /\b(acc|accuracy|f1|auc|auroc|ap|map|psnr|ssim|bleu|rouge|precision|recall|iou|miou|score|top-?1|top-?5|r2|throughput|fps)\b/.test(
      lower
    )
  ) {
    return "max";
  }

  return "none";
}

/**
 * Escapes LaTeX special characters in ordinary text cells while preserving
 * clean math arrows (↑/↓ -> $\uparrow$/$\downarrow$) and ± -> $\pm$.
 */
export function escapeLatexText(text: string): string {
  const UP_TOKEN = "\uE001";
  const DOWN_TOKEN = "\uE002";
  const PM_TOKEN = "\uE003";

  let s = text
    .replace(/↑/g, UP_TOKEN)
    .replace(/↓/g, DOWN_TOKEN)
    .replace(/±/g, PM_TOKEN);

  s = s
    .replace(/(?<!\\)&/g, "\\&")
    .replace(/(?<!\\)%/g, "\\%")
    .replace(/(?<!\\)_/g, "\\_")
    .replace(/(?<!\\)#/g, "\\#")
    .replace(/(?<!\\)\$/g, "\\$")
    .replace(/\^/g, "\\textasciicircum{}")
    .replace(/~/g, "\\textasciitilde{}");

  s = s
    .replace(new RegExp(UP_TOKEN, "g"), "$\\uparrow$")
    .replace(new RegExp(DOWN_TOKEN, "g"), "$\\downarrow$")
    .replace(new RegExp(PM_TOKEN, "g"), "$\\pm$");

  return s;
}

/**
 * Analyzes every column to determine numeric status and exact siunitx S[table-format=...] spec.
 */
export function analyzeColumns(
  table: ParsedTable,
  fallbackAlignments?: ColumnAlignment[]
): {
  parsedGrid: (ParsedNumericCell | null)[][];
  specs: SiunitxColumnSpec[];
} {
  const numCols = table.headers.length;
  const parsedGrid: (ParsedNumericCell | null)[][] = table.rows.map((row) =>
    Array.from({ length: numCols }, (_, c) => parseNumericCell(row[c] ?? ""))
  );

  const specs: SiunitxColumnSpec[] = [];
  for (let c = 0; c < numCols; c++) {
    const colCells = parsedGrid.map((r) => r[c]);
    const nonEmptyCount = table.rows.filter((r) => (r[c] ?? "").trim().length > 0).length;
    const numericCells = colCells.filter((x): x is ParsedNumericCell => x !== null);
    const isNumeric = nonEmptyCount > 0 && numericCells.length / nonEmptyCount >= 0.6;

    if (!isNumeric) {
      const align = fallbackAlignments?.[c] ?? table.alignments?.[c] ?? "l";
      specs.push({
        columnIndex: c,
        isNumeric: false,
        hasSign: false,
        maxIntDigits: 0,
        maxDecDigits: 0,
        hasUncertainty: false,
        maxStdDigits: 0,
        spec: align,
      });
      continue;
    }

    const hasSign = numericCells.some((x) => x.hasSign);
    const maxIntDigits = Math.max(1, ...numericCells.map((x) => x.intDigits));
    const maxDecDigits = Math.max(0, ...numericCells.map((x) => x.decDigits));
    const hasUncertainty = numericCells.some((x) => x.std !== undefined);
    const maxStdDigits = hasUncertainty
      ? Math.max(1, ...numericCells.map((x) => x.stdDigits))
      : 0;

    let fmt = `${hasSign ? "-" : ""}${maxIntDigits}`;
    if (maxDecDigits > 0) {
      fmt += `.${maxDecDigits}`;
    }
    if (hasUncertainty) {
      fmt += `(${maxStdDigits})`;
    }

    specs.push({
      columnIndex: c,
      isNumeric: true,
      hasSign,
      maxIntDigits,
      maxDecDigits,
      hasUncertainty,
      maxStdDigits,
      spec: `S[table-format=${fmt}]`,
    });
  }

  return { parsedGrid, specs };
}

function slugify(name: string): string {
  return (
    name
      .replace(/\.[^.]+$/, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || "results"
  );
}

function titleFromName(name: string): string {
  const base = name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
  if (!base) return "Experimental Results";
  return base.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/**
 * Converts a ParsedTable into publication-grade booktabs (+ optional Pro ablation highlight & siunitx) LaTeX.
 */
export function convertToBooktabs(
  table: ParsedTable,
  opts: ConvertOptions = {}
): ConvertResult {
  const wrapTable = opts.wrapTable ?? true;
  const twoColumn = opts.twoColumn ?? false;
  const ablationHighlight = opts.ablationHighlight ?? false;
  const useSiunitx = opts.useSiunitx ?? false;
  const includePreambleHint = opts.includePreambleHint ?? true;

  const numCols = table.headers.length;
  const warnings: string[] = [];
  const { parsedGrid, specs } = analyzeColumns(table);

  const directions: MetricDirection[] = table.headers.map((h, c) => {
    if (opts.columnDirections && opts.columnDirections[c] !== undefined) {
      return opts.columnDirections[c];
    }
    if (!specs[c].isNumeric) return "none";
    return inferColumnDirection(h);
  });

  const rankMap = new Map<string, 1 | 2>();
  const highlightedCells: { row: number; col: number; rank: 1 | 2; value: number }[] = [];

  if (ablationHighlight) {
    for (let c = 0; c < numCols; c++) {
      const dir = directions[c];
      if (dir === "none" || !specs[c].isNumeric) continue;

      const vals: { row: number; val: number }[] = [];
      for (let r = 0; r < table.rows.length; r++) {
        const cell = parsedGrid[r][c];
        if (cell !== null) vals.push({ row: r, val: cell.mean });
      }
      if (vals.length < 2) continue;

      const uniqueSorted = Array.from(new Set(vals.map((v) => v.val))).sort((a, b) =>
        dir === "max" ? b - a : a - b
      );
      const bestVal = uniqueSorted[0];
      const secondVal = uniqueSorted.length >= 2 ? uniqueSorted[1] : undefined;

      for (const item of vals) {
        if (item.val === bestVal) {
          rankMap.set(`${item.row}:${c}`, 1);
          highlightedCells.push({ row: item.row, col: c, rank: 1, value: item.val });
        } else if (secondVal !== undefined && item.val === secondVal) {
          rankMap.set(`${item.row}:${c}`, 2);
          highlightedCells.push({ row: item.row, col: c, rank: 2, value: item.val });
        }
      }
    }
  }

  const formattedHeaders = table.headers.map((h, c) => {
    const escaped = escapeLatexText(h);
    if (useSiunitx && specs[c].isNumeric) {
      return `{${escaped}}`;
    }
    return escaped;
  });

  const formattedRows: string[][] = table.rows.map((row, r) =>
    Array.from({ length: numCols }, (_, c) => {
      const raw = (row[c] ?? "").trim();
      const parsed = parsedGrid[r][c];
      const rank = rankMap.get(`${r}:${c}`);

      if (useSiunitx && specs[c].isNumeric) {
        if (!parsed) {
          return `{${escapeLatexText(raw || "--")}}`;
        }
        const pct = parsed.isPercent ? "\\%" : "";
        if (parsed.stdStr !== undefined) {
          const core = `${parsed.meanStr} \\pm ${parsed.stdStr}${pct}`;
          if (rank === 1) return `\\bfseries ${core}`;
          if (rank === 2) return `\\underline{${parsed.meanStr}} \\pm ${parsed.stdStr}${pct}`;
          return core;
        } else {
          const core = `${parsed.meanStr}${pct}`;
          if (rank === 1) return `\\bfseries ${core}`;
          if (rank === 2) return `\\underline{${core}}`;
          return core;
        }
      }

      if (parsed) {
        const pct = parsed.isPercent ? "\\%" : "";
        if (parsed.stdStr !== undefined) {
          if (rank === 1) {
            return `\\textbf{${parsed.meanStr}} $\\pm$ ${parsed.stdStr}${pct}`;
          }
          if (rank === 2) {
            return `\\underline{${parsed.meanStr}} $\\pm$ ${parsed.stdStr}${pct}`;
          }
          return `${parsed.meanStr} $\\pm$ ${parsed.stdStr}${pct}`;
        } else {
          if (rank === 1) return `\\textbf{${parsed.meanStr}${pct}}`;
          if (rank === 2) return `\\underline{${parsed.meanStr}${pct}}`;
          return `${parsed.meanStr}${pct}`;
        }
      }

      return escapeLatexText(raw);
    })
  );

  const colWidths = Array.from({ length: numCols }, (_, c) => {
    const headerLen = formattedHeaders[c].length;
    const maxRowLen = formattedRows.reduce((m, r) => Math.max(m, r[c].length), 0);
    return Math.max(headerLen, maxRowLen);
  });

  const padRow = (cells: string[]): string =>
    cells
      .map((cell, c) => {
        if (c === numCols - 1) return cell;
        return cell.padEnd(colWidths[c], " ");
      })
      .join(" & ") + " \\\\";

  const colSpecStr = specs
    .map((s, c) => {
      if (useSiunitx) return s.spec;
      if (table.alignments?.[c]) return table.alignments[c];
      return s.isNumeric ? "r" : "l";
    })
    .join(useSiunitx ? " " : "");

  const lines: string[] = [];
  if (includePreambleHint) {
    if (useSiunitx) {
      const anyUnc = specs.some((s) => s.hasUncertainty);
      lines.push("% Requires: \\usepackage{booktabs,siunitx}");
      if (anyUnc || ablationHighlight) {
        const optsList: string[] = [];
        if (anyUnc) optsList.push("separate-uncertainty=true");
        if (ablationHighlight) optsList.push("detect-weight=true", "mode=text");
        lines.push(`% Recommended: \\sisetup{${optsList.join(", ")}}`);
      }
    } else {
      lines.push("% Requires: \\usepackage{booktabs}");
    }
  }

  const envName = twoColumn ? "table*" : "table";
  const baseIndent = wrapTable ? "  " : "";
  const innerIndent = baseIndent + "  ";

  if (wrapTable) {
    const caption = opts.caption ?? titleFromName(table.sourceName || "Experimental Results");
    const rawLabel = opts.label ?? slugify(table.sourceName || "results");
    const label = rawLabel.startsWith("tab:") ? rawLabel : `tab:${rawLabel}`;
    lines.push(`\\begin{${envName}}[t]`);
    lines.push(`${baseIndent}\\centering`);
    lines.push(`${baseIndent}\\caption{${escapeLatexText(caption)}}`);
    lines.push(`${baseIndent}\\label{${label}}`);
    if (numCols >= 8) {
      lines.push(`${baseIndent}\\small`);
      warnings.push("Wide table (>=8 columns): added \\small for venue column fit.");
    }
  }

  lines.push(`${baseIndent}\\begin{tabular}{${colSpecStr}}`);
  lines.push(`${innerIndent}\\toprule`);
  lines.push(`${innerIndent}${padRow(formattedHeaders)}`);
  lines.push(`${innerIndent}\\midrule`);
  for (const r of formattedRows) {
    lines.push(`${innerIndent}${padRow(r)}`);
  }
  lines.push(`${innerIndent}\\bottomrule`);
  lines.push(`${baseIndent}\\end{tabular}`);

  if (wrapTable) {
    lines.push(`\\end{${envName}}`);
  }

  return {
    latex: lines.join("\n") + "\n",
    columnSpecs: specs,
    directions,
    highlightedCells,
    warnings,
  };
}
