import { FormatTableOptions, FormatTableResult } from "./types";

function splitLatexRow(rowBody: string): string[] {
  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < rowBody.length; i++) {
    const ch = rowBody[i];
    if (ch === "\\" && i + 1 < rowBody.length) {
      cur += ch + rowBody[i + 1];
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

export function formatLatexTables(
  latexText: string,
  opts: FormatTableOptions = {}
): FormatTableResult {
  const upgradeHline = opts.upgradeHline ?? true;
  const stripVerticalRules = opts.stripVerticalRules ?? false;
  const innerIndent = opts.indent ?? "  ";

  let tablesFormatted = 0;
  let hlinesUpgraded = 0;

  const tabularRegex =
    /([ \t]*)(\\begin\{tabular\}(?:\[[^\]]*\])?\{)([^}]*)(\})([\s\S]*?)([ \t]*\\end\{tabular\})/g;

  const text = latexText.replace(
    tabularRegex,
    (
      _match,
      leadingIndent: string,
      beginPrefix: string,
      colSpec: string,
      beginClose: string,
      body: string,
      endTag: string
    ) => {
      tablesFormatted++;
      const cleanSpec = stripVerticalRules ? colSpec.replace(/\|/g, "").trim() : colSpec;

      const entries = body
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);

      if (upgradeHline) {
        const hlineIndices: number[] = [];
        entries.forEach((l, idx) => {
          if (/^\\hline\b/.test(l)) hlineIndices.push(idx);
        });

        if (hlineIndices.length > 0) {
          hlineIndices.forEach((entryIdx, pos) => {
            let replacement = "\\midrule";
            if (pos === 0 && entryIdx === 0) {
              replacement = "\\toprule";
            } else if (pos === hlineIndices.length - 1 && entryIdx === entries.length - 1) {
              replacement = "\\bottomrule";
            }
            entries[entryIdx] = entries[entryIdx].replace(/^\\hline\b/, replacement);
            hlinesUpgraded++;
          });
        }
      }

      interface RowEntry {
        raw: string;
        isDataRow: boolean;
        cells?: string[];
        trailing?: string;
      }

      const parsedEntries: RowEntry[] = entries.map((line) => {
        if (
          line.startsWith("%") ||
          /^\\(toprule|midrule|bottomrule|cmidrule|hline|cline|addlinespace|rowcolor)\b/.test(line)
        ) {
          return { raw: line, isDataRow: false };
        }
        const breakMatch = line.match(/^(.*?)(\\\\(?:\s*\[[^\]]*\])?(?:\s*%.*)?)$/);
        const core = breakMatch ? breakMatch[1] : line;
        const trailing = breakMatch ? " " + breakMatch[2].trim() : "";

        if (/\\multicolumn\b/.test(core)) {
          return { raw: line, isDataRow: false };
        }
        if (!/(?<!\\)&/.test(core)) {
          return { raw: line, isDataRow: false };
        }

        const cells = splitLatexRow(core);
        return { raw: line, isDataRow: true, cells, trailing };
      });

      const maxCols = parsedEntries.reduce(
        (m, e) => (e.isDataRow && e.cells ? Math.max(m, e.cells.length) : m),
        0
      );
      const colWidths = Array.from({ length: maxCols }, () => 0);

      for (const e of parsedEntries) {
        if (e.isDataRow && e.cells) {
          e.cells.forEach((cell, idx) => {
            if (cell.length > colWidths[idx]) colWidths[idx] = cell.length;
          });
        }
      }

      const formattedBodyLines = parsedEntries.map((e) => {
        if (!e.isDataRow || !e.cells) {
          return `${leadingIndent}${innerIndent}${e.raw}`;
        }
        const aligned = e.cells
          .map((cell, idx) => (idx === e.cells!.length - 1 ? cell : cell.padEnd(colWidths[idx], " ")))
          .join(" & ");
        return `${leadingIndent}${innerIndent}${aligned}${e.trailing || ""}`;
      });

      return `${leadingIndent}${beginPrefix}${cleanSpec}${beginClose}\n${formattedBodyLines.join("\n")}\n${endTag}`;
    }
  );

  return { text, tablesFormatted, hlinesUpgraded };
}
