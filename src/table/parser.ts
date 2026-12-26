import { ColumnAlignment, ParsedTable, TableInputFormat } from "./types";

/**
 * Auto-detects whether raw text is JSON, Markdown pipe table, TSV, or CSV.
 */
export function detectFormat(raw: string, filename?: string): TableInputFormat {
  const ext = filename ? filename.toLowerCase().split(".").pop() : undefined;
  if (ext === "json") return "json";
  if (ext === "md" || ext === "markdown") return "markdown";
  if (ext === "tsv") return "tsv";
  if (ext === "csv") return "csv";

  const trimmed = raw.trim();
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    try {
      JSON.parse(trimmed);
      return "json";
    } catch {
      // fall through
    }
  }

  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length >= 2 && isMarkdownSeparator(lines[1])) {
    return "markdown";
  }

  if (lines.length >= 1) {
    const tabCount = (lines[0].match(/\t/g) || []).length;
    const commaCount = (lines[0].match(/,/g) || []).length;
    if (tabCount > 0 && tabCount >= commaCount) {
      return "tsv";
    }
  }

  return "csv";
}

function isMarkdownSeparator(line: string): boolean {
  const cleaned = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  if (!cleaned.includes("-")) return false;
  const cells = cleaned.split("|").map((c) => c.trim());
  return cells.length >= 1 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

/**
 * RFC 4180 CSV/TSV parser supporting quoted fields and escaped double-quotes.
 */
export function parseDelimited(raw: string, delimiter: "," | "\t"): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  const text = raw.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else {
      if (ch === '"' && field.length === 0) {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(field.trim());
        field = "";
      } else if (ch === "\r") {
        if (text[i + 1] === "\n") i++;
        row.push(field.trim());
        if (row.some((c) => c.length > 0)) rows.push(row);
        row = [];
        field = "";
      } else if (ch === "\n") {
        row.push(field.trim());
        if (row.some((c) => c.length > 0)) rows.push(row);
        row = [];
        field = "";
      } else {
        field += ch;
      }
    }
  }
  row.push(field.trim());
  if (row.some((c) => c.length > 0)) {
    rows.push(row);
  }
  return rows;
}

/**
 * Parses a GitHub-Flavored Markdown pipe table.
 */
export function parseMarkdownTable(raw: string): ParsedTable {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && l.includes("|"));

  if (lines.length < 2) {
    throw new Error("Markdown table requires at least a header row and a separator row.");
  }

  const splitPipeRow = (line: string): string[] => {
    const stripped = line.replace(/^\|/, "").replace(/\|$/, "");
    const cells: string[] = [];
    let cur = "";
    for (let i = 0; i < stripped.length; i++) {
      if (stripped[i] === "\\" && stripped[i + 1] === "|") {
        cur += "|";
        i++;
      } else if (stripped[i] === "|") {
        cells.push(cur.trim());
        cur = "";
      } else {
        cur += stripped[i];
      }
    }
    cells.push(cur.trim());
    return cells;
  };

  let sepIdx = lines.findIndex((l) => isMarkdownSeparator(l));
  if (sepIdx <= 0) {
    throw new Error("Valid Markdown table separator row (e.g. |---|---|) not found.");
  }

  const headers = splitPipeRow(lines[sepIdx - 1]);
  const sepCells = splitPipeRow(lines[sepIdx]);
  const alignments: ColumnAlignment[] = headers.map((_, idx) => {
    const s = (sepCells[idx] || "").trim();
    if (s.startsWith(":") && s.endsWith(":")) return "c";
    if (s.endsWith(":")) return "r";
    return "l";
  });

  const rows: string[][] = [];
  for (let i = sepIdx + 1; i < lines.length; i++) {
    if (isMarkdownSeparator(lines[i])) continue;
    const cells = splitPipeRow(lines[i]);
    const normalized = headers.map((_, idx) => cells[idx] ?? "");
    rows.push(normalized);
  }

  return { format: "markdown", headers, rows, alignments };
}

/**
 * Parses a JSON experiment log:
 * - Array of flat objects: [{ "Method": "Baseline", "Acc (%) ↑": "91.2 ± 0.4" }, ...]
 * - Object with { headers: string[], rows: (string|number)[][] }
 * - Object with { results: [...] } or { runs: [...] }
 */
export function parseJsonTable(raw: string): ParsedTable {
  const parsed = JSON.parse(raw);

  if (parsed && !Array.isArray(parsed) && Array.isArray(parsed.headers) && Array.isArray(parsed.rows)) {
    const headers = parsed.headers.map((h: unknown) => String(h));
    const rows = parsed.rows.map((r: unknown[]) =>
      headers.map((_: string, idx: number) => (r[idx] == null ? "" : String(r[idx])))
    );
    return { format: "json", headers, rows };
  }

  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.results)
      ? parsed.results
      : Array.isArray(parsed?.runs)
        ? parsed.runs
        : null;

  if (!list || list.length === 0 || typeof list[0] !== "object" || list[0] === null) {
    throw new Error("JSON input must be a non-empty array of row objects or { headers, rows }.");
  }

  const headerSet = new Set<string>();
  for (const item of list) {
    if (item && typeof item === "object") {
      for (const k of Object.keys(item)) headerSet.add(k);
    }
  }
  const headers = Array.from(headerSet);
  const rows = list.map((item: Record<string, unknown>) =>
    headers.map((h) => (item[h] == null ? "" : String(item[h])))
  );

  return { format: "json", headers, rows };
}

/**
 * Unified table parser for CSV, TSV, Markdown, and JSON experiment logs.
 */
export function parseTable(raw: string, opts?: { format?: TableInputFormat; sourceName?: string }): ParsedTable {
  const format = opts?.format || detectFormat(raw, opts?.sourceName);

  let table: ParsedTable;
  if (format === "markdown") {
    table = parseMarkdownTable(raw);
  } else if (format === "json") {
    table = parseJsonTable(raw);
  } else {
    const delimiter = format === "tsv" ? "\t" : ",";
    const grid = parseDelimited(raw, delimiter);
    if (grid.length < 1) {
      throw new Error("Input table is empty.");
    }
    const headers = grid[0];
    const rows = grid.slice(1).map((r) => headers.map((_, idx) => r[idx] ?? ""));
    table = { format, headers, rows };
  }

  if (opts?.sourceName) {
    table.sourceName = opts.sourceName;
  }
  return table;
}
