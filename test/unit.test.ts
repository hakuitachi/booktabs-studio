import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { parseTable } from "../src/table/parser";
import * as proFooter from "../src/table/proFooter";
import { convertToBooktabs, inferColumnDirection, parseNumericCell } from "../src/table/converter";
import { formatLatexTables } from "../src/table/formatter";
import { auditTexContent, auditWorkspaceTables } from "../src/table/auditor";
import {
  batchExportTables,
  renderAuditReportJson,
  renderAuditReportMarkdown,
} from "../src/table/batch";
import {
  LicenseManager,
  OFFLINE_GRACE_MS,
  REVALIDATE_INTERVAL_MS,
  SecretStoreLike,
  StateStoreLike,
} from "../src/license/licenseManager";

function createMockStores() {
  const secretsMap = new Map<string, string>();
  const stateMap = new Map<string, unknown>();
  const secrets: SecretStoreLike = {
    async get(k) {
      return secretsMap.get(k);
    },
    async store(k, v) {
      secretsMap.set(k, v);
    },
    async delete(k) {
      secretsMap.delete(k);
    },
  };
  const state: StateStoreLike = {
    get<T>(k: string) {
      return stateMap.get(k) as T | undefined;
    },
    async update(k, v) {
      if (v === undefined) stateMap.delete(k);
      else stateMap.set(k, v);
    },
  };
  return { secrets, state, secretsMap, stateMap };
}

test("1. Free: CSV/TSV/Markdown/JSON parsing & booktabs conversion with LaTeX escaping", () => {
  const csv = [
    "Method_Name,Acc (%),Notes & Tags,Rank #",
    "Baseline_v1,88.4,CNN & ResNet,3",
    '"Ours, Full",94.2,100% local_run,1',
  ].join("\n");

  const parsed = parseTable(csv, { sourceName: "main_results.csv" });
  assert.equal(parsed.format, "csv");
  assert.equal(parsed.headers.length, 4);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[1][0], "Ours, Full");

  const res = convertToBooktabs(parsed, { wrapTable: true, ablationHighlight: false, useSiunitx: false });
  assert.match(res.latex, /\\begin\{table\}\[t\]/);
  assert.match(res.latex, /\\caption\{Main Results\}/);
  assert.match(res.latex, /\\label\{tab:main_results\}/);
  assert.match(res.latex, /\\toprule/);
  assert.match(res.latex, /\\midrule/);
  assert.match(res.latex, /\\bottomrule/);
  assert.match(res.latex, /Method\\_Name/);
  assert.match(res.latex, /Acc \(\\%\)/);
  assert.match(res.latex, /Notes \\& Tags/);
  assert.match(res.latex, /Rank \\#/);
  assert.match(res.latex, /100\\% local\\_run/);

  // Markdown pipe table with explicit alignments
  const md = [
    "| Model | Params (M) | Top-1 |",
    "|:---|:---:|---:|",
    "| ResNet-50 | 25.6 | 76.1 |",
    "| ViT-B/16 | 86.6 | 81.8 |",
  ].join("\n");
  const mdParsed = parseTable(md);
  assert.equal(mdParsed.format, "markdown");
  assert.deepEqual(mdParsed.alignments, ["l", "c", "r"]);
  const mdLatex = convertToBooktabs(mdParsed, { wrapTable: false });
  assert.match(mdLatex.latex, /\\begin\{tabular\}\{lcr\}/);

  // TSV & JSON
  const tsvParsed = parseTable("A\tB\n1\t2\n3\t4");
  assert.equal(tsvParsed.format, "tsv");
  assert.equal(tsvParsed.rows.length, 2);

  const jsonParsed = parseTable(
    JSON.stringify([
      { Model: "M1", "FID ↓": 12.4 },
      { Model: "M2", "FID ↓": 9.8 },
    ])
  );
  assert.equal(jsonParsed.format, "json");
  assert.deepEqual(jsonParsed.headers, ["Model", "FID ↓"]);
});

test("2. Free: Existing LaTeX tabular formatter aligns '&' and upgrades \\hline to booktabs", () => {
  const messy = String.raw`\begin{table}[t]
  \centering
  \begin{tabular}{lrr}
  \hline
  Method & Acc & FID \\
  \hline
  Baseline & 88.1 & 18.4 \\
  Ours (Full Model) & 94.2 & 10.7 \\
  \hline
  \end{tabular}
\end{table}`;

  const res = formatLatexTables(messy, { upgradeHline: true });
  assert.equal(res.tablesFormatted, 1);
  assert.equal(res.hlinesUpgraded, 3);
  assert.match(res.text, /\\toprule/);
  assert.match(res.text, /\\midrule/);
  assert.match(res.text, /\\bottomrule/);
  assert.doesNotMatch(res.text, /\\hline/);

  // Verify '&' alignment across header and rows
  const rowLines = res.text.split("\n").filter((l) => l.includes("&"));
  assert.equal(rowLines.length, 3);
  const firstAmpPositions = rowLines.map((l) => l.indexOf("&"));
  assert.equal(new Set(firstAmpPositions).size, 1, "First '&' delimiters should align vertically");
});

test("3. Pro: ML Ablation best/second-best auto-highlighting for ↑ and ↓ + mean ± std", () => {
  const csv = [
    "Variant,Acc (%) ↑,F1 ↑,FID ↓,Latency (ms) ↓",
    "Baseline,88.4 ± 0.5,86.1,18.4,14.2",
    "w/o Graph Attention,91.7 ± 0.4,90.3,12.9,11.8",
    "w/o Spectral Norm,92.5 ± 0.2,91.4,11.5,12.1",
    "Ours (Full),94.2 ± 0.3,93.1,10.2,11.8",
  ].join("\n");

  assert.equal(inferColumnDirection("Acc (%) ↑"), "max");
  assert.equal(inferColumnDirection("FID ↓"), "min");
  assert.equal(inferColumnDirection("Latency (ms) ↓"), "min");

  const parsed = parseTable(csv, { sourceName: "ablation_results.csv" });
  const res = convertToBooktabs(parsed, {
    ablationHighlight: true,
    useSiunitx: false,
    wrapTable: true,
  });

  // Acc (%) ↑: best 94.2 ± 0.3, second 92.5 ± 0.2
  assert.match(res.latex, /\\textbf\{94\.2\} \$\\pm\$ 0\.3/);
  assert.match(res.latex, /\\underline\{92\.5\} \$\\pm\$ 0\.2/);
  // F1 ↑: best 93.1, second 91.4
  assert.match(res.latex, /\\textbf\{93\.1\}/);
  assert.match(res.latex, /\\underline\{91\.4\}/);
  // FID ↓: best 10.2, second 11.5
  assert.match(res.latex, /\\textbf\{10\.2\}/);
  assert.match(res.latex, /\\underline\{11\.5\}/);
  // Latency (ms) ↓: tied best 11.8 (two rows), second 12.1
  const bestLatencyMatches = res.latex.match(/\\textbf\{11\.8\}/g) || [];
  assert.equal(bestLatencyMatches.length, 2, "Tied best values should both be bolded");
  assert.match(res.latex, /\\underline\{12\.1\}/);
});

test("4. Pro: Multi-column siunitx S[table-format=...] inference & braced headers", () => {
  const csv = [
    "Method,Acc (%) ↑,Delta,Latency (ms) ↓",
    "Baseline,88.40 ± 0.35,-1.20,142.5",
    "Ours,94.25 ± 0.12,+3.85,98.4",
    "Oracle,N/A,0.00,12.0",
  ].join("\n");

  const parsed = parseTable(csv, { sourceName: "siunitx_bench.csv" });
  const res = convertToBooktabs(parsed, {
    ablationHighlight: true,
    useSiunitx: true,
    wrapTable: true,
  });

  assert.equal(res.columnSpecs[0].spec, "l");
  assert.equal(res.columnSpecs[1].spec, "S[table-format=2.2(2)]");
  assert.equal(res.columnSpecs[2].spec, "S[table-format=-1.2]");
  assert.equal(res.columnSpecs[3].spec, "S[table-format=3.1]");

  assert.match(res.latex, /\\usepackage\{booktabs,siunitx\}/);
  assert.match(res.latex, /separate-uncertainty=true/);
  assert.match(res.latex, /detect-weight=true/);
  assert.match(res.latex, /\\begin\{tabular\}\{l S\[table-format=2\.2\(2\)\] S\[table-format=-1\.2\] S\[table-format=3\.1\]\}/);
  assert.match(res.latex, /\{Acc \(\\%\) \$\\uparrow\$\}/);
  assert.match(res.latex, /\{N\/A\}/);
  assert.match(res.latex, /\\bfseries 94\.25 \\pm 0\.12/);
});

test("5. Pro: Workspace .tex Table Typography Audit detects all 8 publication anti-patterns", () => {
  const badTex = String.raw`\begin{table}[t]
  \centering
  \begin{tabular}{|l|r|r|r|r|r|r|r|}
    \hline
    Method & A & B & C & D & E & F & G \\
    \hline
    Model_v1 & 91.2 & 10.0 & 1.1 & 2.2 & 3.3 & 4.4 & 5.5 \\
    Model\_v2 & 94.25% & 11.0 & 1.2 & 2.3 & 3.4 & 4.5 & 5.6 \\
    \hline
  \end{tabular}
  \caption{Caption placed below tabular.}
\end{table}

\begin{table}[t]
  \begin{tabular}{lr}
    \toprule
    X & Y \\
    \bottomrule
  \end{tabular}
\end{table}`;

  const { tablesFound, issues } = auditTexContent(badTex, "sections/experiments.tex");
  assert.equal(tablesFound, 2);
  const codes = new Set(issues.map((i) => i.code));
  assert.ok(codes.has("TABLE_VERTICAL_RULES"), "Should flag vertical |");
  assert.ok(codes.has("TABLE_LEGACY_HLINE"), "Should flag \\hline");
  assert.ok(codes.has("TABLE_CAPTION_BELOW"), "Should flag caption below tabular");
  assert.ok(codes.has("TABLE_MISSING_LABEL"), "Should flag missing \\label");
  assert.ok(codes.has("TABLE_MISSING_CAPTION"), "Should flag missing \\caption on 2nd table");
  assert.ok(codes.has("TABLE_INCONSISTENT_DECIMALS"), "Should flag 91.2 vs 94.25");
  assert.ok(codes.has("TABLE_UNESCAPED_SPECIAL"), "Should flag unescaped _ and %");
  assert.ok(codes.has("TABLE_WIDE_UNSCALED"), "Should flag 8-column unscaled table");

  // Workspace scan on temp directory
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "booktabs-audit-"));
  try {
    fs.mkdirSync(path.join(tmpDir, "sections"), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, "sections", "exp.tex"), badTex, "utf8");
    const report = auditWorkspaceTables(tmpDir);
    assert.equal(report.scannedFiles, 1);
    assert.equal(report.tablesFound, 2);
    assert.ok(report.score < 100);
    const md = renderAuditReportMarkdown(report);
    const json = renderAuditReportJson(report);
    assert.match(md, /TABLE_VERTICAL_RULES/);
    assert.equal(JSON.parse(json).tablesFound, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("6. Pro: One-click Batch Folder Export converts CSV/MD/JSON to tables/*.tex", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "booktabs-batch-"));
  const outDir = path.join(tmpDir, "tables");
  try {
    fs.writeFileSync(
      path.join(tmpDir, "01_ablation.csv"),
      "Variant,Acc (%) ↑,FID ↓\nBase,88.1,16.2\nOurs,94.3,9.8\n",
      "utf8"
    );
    fs.writeFileSync(
      path.join(tmpDir, "02_efficiency.md"),
      "| Model | Latency (ms) ↓ |\n|---|---:|\n| ResNet | 12.4 |\n| Ours | 8.1 |\n",
      "utf8"
    );
    fs.writeFileSync(
      path.join(tmpDir, "03_seeds.json"),
      JSON.stringify([
        { Run: "Seed-0", "F1 ↑": 91.2 },
        { Run: "Seed-1", "F1 ↑": 92.8 },
      ]),
      "utf8"
    );

    const res = batchExportTables(tmpDir, outDir, {
      ablationHighlight: true,
      useSiunitx: true,
      wrapTable: true,
    });
    assert.equal(res.exported.length, 3);
    assert.equal(res.skipped.length, 0);
    assert.match(res.masterSnippet, /\\input\{tables\/01_ablation\}/);
    assert.match(res.masterSnippet, /\\input\{tables\/02_efficiency\}/);
    assert.match(res.masterSnippet, /\\input\{tables\/03_seeds\}/);
    for (const item of res.exported) {
      assert.ok(fs.existsSync(item.outputFile));
      const tex = fs.readFileSync(item.outputFile, "utf8");
      assert.match(tex, /\\toprule/);
      assert.match(tex, /\\bfseries/);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("7. Creem /v1/client/licenses/* mock contract: isolated keys, zero API key, 24h cache, 7d grace, 404 revoke", async () => {
  const { secrets, state, secretsMap, stateMap } = createMockStores();
  const requests: { url: string; headers: Record<string, string>; body: string }[] = [];
  let now = 1_700_000_000_000;
  let mode: "ok" | "network_error" | "not_found" = "ok";

  const mockFetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = String(input);
    const headers = (init?.headers as Record<string, string>) || {};
    const body = String(init?.body || "");
    requests.push({ url, headers, body });

    // Security invariant: NEVER send x-api-key or Authorization header
    for (const hk of Object.keys(headers)) {
      const lower = hk.toLowerCase();
      assert.notEqual(lower, "x-api-key");
      assert.notEqual(lower, "authorization");
    }

    if (mode === "network_error") {
      throw new Error("ECONNREFUSED offline");
    }
    if (mode === "not_found") {
      return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
    }
    if (url.endsWith("/v1/client/licenses/activate")) {
      return new Response(
        JSON.stringify({
          status: "active",
          product_id: "prod_test_booktabs",
          activation: 1,
          activation_limit: 3,
          instance: { id: "inst_bt_001", status: "active" },
        }),
        { status: 200 }
      );
    }
    if (url.endsWith("/v1/client/licenses/validate")) {
      return new Response(
        JSON.stringify({
          status: "active",
          product_id: "prod_test_booktabs",
          activation: 1,
          activation_limit: 3,
          instance: { id: "inst_bt_001", status: "active" },
        }),
        { status: 200 }
      );
    }
    if (url.endsWith("/v1/client/licenses/deactivate")) {
      return new Response(JSON.stringify({ status: "inactive" }), { status: 200 });
    }
    return new Response("unexpected", { status: 500 });
  }) as typeof fetch;

  const mgr = new LicenseManager({
    secrets,
    state,
    getConfig: () => ({
      expectedProductId: "prod_test_booktabs",
      apiBaseUrl: "https://api.creem.io",
      allowLocalTestLicense: false,
    }),
    fetchFn: mockFetch,
    nowFn: () => now,
  });

  // Activate
  const act = await mgr.activate("BT-PRO-KEY-1234");
  assert.equal(act.isPro, true);
  assert.equal(act.source, "live");
  assert.ok(secretsMap.has("booktabsStudio.pro.licenseKey"), "Must use isolated booktabsStudio.pro.* key");
  assert.ok(secretsMap.has("booktabsStudio.pro.instanceId"));
  assert.ok(stateMap.has("booktabsStudio.pro.licenseCache"));
  assert.equal(requests.length, 1);

  // Within 24h -> cache_fresh, zero new network calls
  now += REVALIDATE_INTERVAL_MS - 10_000;
  const cached = await mgr.checkStatus(false);
  assert.equal(cached.isPro, true);
  assert.equal(cached.source, "cache_fresh");
  assert.equal(requests.length, 1);

  // Past 24h + offline -> offline_grace (within 7 days)
  now += 20_000;
  mode = "network_error";
  const grace = await mgr.checkStatus(false);
  assert.equal(grace.isPro, true);
  assert.equal(grace.source, "offline_grace");

  // Past 7 days + offline -> Pro revoked until online
  now += OFFLINE_GRACE_MS + 10_000;
  const expired = await mgr.checkStatus(false);
  assert.equal(expired.isPro, false);

  // Server returns 404 -> revoked & credentials cleared
  mode = "not_found";
  const revoked = await mgr.checkStatus(true);
  assert.equal(revoked.isPro, false);
  assert.equal(revoked.source, "revoked");
  assert.equal((stateMap.get("booktabsStudio.pro.licenseCache") as { status: string })?.status, "invalid");

  // Re-activate & deactivate cleanly
  mode = "ok";
  const act2 = await mgr.activate("BT-PRO-KEY-1234");
  assert.equal(act2.isPro, true);
  const deact = await mgr.deactivate();
  assert.equal(deact.ok, true);
  assert.equal(secretsMap.size, 0);
});

test("8. Production defaults & zero network calls in table engine modules", () => {
  const pkgPath = path.resolve(process.cwd(), "package.json");
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  assert.equal(pkg.publisher, "draftledger");
  assert.equal(pkg.name, "booktabs-studio");
  assert.equal(pkg.version, "0.1.7");
  assert.equal(
    pkg.contributes.configuration.properties["booktabsStudio.dev.allowLocalTestLicense"].default,
    false
  );

  const props = pkg.contributes.configuration.properties;
  assert.equal(props["booktabsStudio.creem.productId"].default, "prod_5mzvcxKSQvxVbeicZbp8so");
  assert.equal(props["booktabsStudio.creem.checkoutUrl"].default, "https://www.creem.io/payment/prod_5mzvcxKSQvxVbeicZbp8so");

  const extSrc = fs.readFileSync(path.resolve(process.cwd(), "src/extension.ts"), "utf8");
  assert.ok(extSrc.includes('"prod_5mzvcxKSQvxVbeicZbp8so"'), "extension fallback productId must be live");
  assert.ok(extSrc.includes('"https://www.creem.io/payment/prod_5mzvcxKSQvxVbeicZbp8so"'), "extension fallback checkout URL must be live");
  assert.doesNotMatch(extSrc, /CREEM_PRODUCT_ID_TBD/);

  const readme = fs.readFileSync(path.resolve(process.cwd(), "README.md"), "utf8");
  assert.ok(readme.includes("https://www.creem.io/payment/prod_5mzvcxKSQvxVbeicZbp8so"));
  assert.ok(readme.includes("https://draftledger.store/privacy/booktabs-studio"));
  assert.doesNotMatch(readme, /CREEM_PRODUCT_ID_TBD|pending deployment|placeholder pending/);

  // Static audit: zero fetch/http/https calls in src/table/*.ts
  const tableDir = path.resolve(process.cwd(), "src/table");
  for (const file of fs.readdirSync(tableDir)) {
    if (!file.endsWith(".ts")) continue;
    const src = fs.readFileSync(path.join(tableDir, file), "utf8");
    assert.doesNotMatch(src, /\bfetch\s*\(/, `${file} must not call fetch()`);
    assert.doesNotMatch(src, /from\s+["']node:https?["']/, `${file} must not import http/https`);
  }
});

test("9. parseNumericCell handles signed, percent, and mean ± std formats accurately", () => {
  const a = parseNumericCell("94.25 ± 0.12");
  assert.ok(a);
  assert.equal(a.mean, 94.25);
  assert.equal(a.std, 0.12);
  assert.equal(a.intDigits, 2);
  assert.equal(a.decDigits, 2);
  assert.equal(a.stdDigits, 2);

  const b = parseNumericCell("-3.5%");
  assert.ok(b);
  assert.equal(b.hasSign, true);
  assert.equal(b.isPercent, true);
  assert.equal(b.mean, -3.5);

  assert.equal(parseNumericCell("N/A"), null);
  assert.equal(parseNumericCell("Ours (Full)"), null);
});

test("10. Walkthrough manifest: 4 steps, packaged media, real command links, no startup popup", () => {
  const root = process.cwd();
  const pkg = JSON.parse(fs.readFileSync(path.resolve(root, "package.json"), "utf8"));
  const walks = pkg.contributes.walkthroughs;
  assert.ok(Array.isArray(walks) && walks.length === 1, "one walkthrough");
  const w = walks[0];
  assert.equal(w.id, "booktabsStudioGettingStarted");
  assert.ok(w.steps.length >= 3 && w.steps.length <= 4, "3-4 steps");

  const commandIds = new Set<string>(pkg.contributes.commands.map((c: { command: string }) => c.command));
  const builtin = new Set(["workbench.action.files.openFile"]);
  const ids = new Set<string>();
  for (const step of w.steps) {
    assert.ok(step.id && step.title && step.description, "step fields");
    assert.ok(!ids.has(step.id), "unique step id");
    ids.add(step.id);
    assert.ok(step.media && typeof step.media.markdown === "string", "markdown media");
    const mediaPath = path.resolve(root, step.media.markdown);
    assert.ok(fs.existsSync(mediaPath), `${step.media.markdown} exists`);
    const md = fs.readFileSync(mediaPath, "utf8");
    for (const m of md.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)) {
      const img = path.resolve(path.dirname(mediaPath), m[1]);
      assert.ok(fs.existsSync(img), `walkthrough image ${m[1]} exists`);
    }
    for (const m of step.description.matchAll(/\]\(command:([^)?\s]+)/g)) {
      assert.ok(commandIds.has(m[1]) || builtin.has(m[1]), `command link ${m[1]} is registered`);
    }
  }
  const allDesc = w.steps.map((s: { description: string }) => s.description).join("\n");
  assert.match(allDesc, /command:booktabsStudio\.convertToBooktabs/);
  assert.match(allDesc, /command:booktabsStudio\.unlockPro/);
  assert.match(allDesc, /command:booktabsStudio\.activateLicense/);
  assert.ok(commandIds.has("booktabsStudio.openGettingStarted"));

  const ignore = fs.readFileSync(path.resolve(root, ".vscodeignore"), "utf8");
  assert.doesNotMatch(ignore, /^\s*media/m, ".vscodeignore must not exclude media");
  assert.doesNotMatch(ignore, /walkthrough/);

  const extSrc = fs.readFileSync(path.resolve(root, "src/extension.ts"), "utf8");
  const activateBody = extSrc.slice(extSrc.indexOf("export function activate"));
  assert.doesNotMatch(activateBody, /openWalkthrough|openGettingStartedWalkthrough\(\)/);
  assert.match(extSrc, /draftledger\.booktabs-studio#booktabsStudioGettingStarted/);
  assert.ok(!pkg.activationEvents.some((e: string) => e === "*"), "no wildcard activation");
});

test("11. Quantified free footer and Pro prompts", async () => {
  const {
    countProOpportunities,
    freeConversionFooter,
    freeConversionNotice,
    freeFormatNotice,
    countVerticalRules,
    auditGateMessage,
    batchGateMessage,
    ablationGateMessage,
  } = proFooter;

  const csv = [
    "Method,Acc ↑,FID ↓",
    "Baseline,88.1,18.4",
    "Variant,91.0,14.2",
    "Ours,94.2,10.7",
  ].join("\n");
  const parsed = parseTable(csv, { sourceName: "ablation.csv" });
  const opp = countProOpportunities(parsed);
  assert.equal(opp.ablationHighlights, 4);
  assert.equal(opp.siunitxColumns, 2);

  const footer = freeConversionFooter(opp);
  assert.equal(footer.split("\n").length, 1);
  assert.ok(footer.startsWith("% "), "footer is a LaTeX comment");
  assert.match(footer, /Pro adds 4 ablation highlights and siunitx alignment for 2 numeric columns/);
  assert.match(footer, /Unlock Pro \(\$19\)/);

  const notice = freeConversionNotice(3, 3, opp);
  assert.match(notice, /Converted the full 3×3 table \(all rows and columns\)/);
  assert.match(notice, /Pro adds 4 ablation highlights/);
  assert.match(notice, /Unlock Pro \(\$19\)/);

  const none = freeConversionFooter({ ablationHighlights: 0, siunitxColumns: 0 });
  assert.match(none, /Pro adds workspace audit and batch export/);

  const tex = String.raw`\begin{tabular}{|l|c|r|}
\hline
A & B & C \\
\hline
\end{tabular}`;
  assert.equal(countVerticalRules(tex), 4);
  assert.match(freeFormatNotice(1, 2, 4), /4 vertical rules can be flagged by the Pro workspace audit/);
  assert.match(freeFormatNotice(1, 0, 0), /workspace audit and batch export available in Pro · Unlock Pro \(\$19\)/i);

  assert.match(auditGateMessage(3, 7), /7 table issues in 3 tables available in Pro · Unlock Pro \(\$19\)/);
  assert.match(auditGateMessage(1, 1), /1 table issue in 1 table available in Pro/);
  assert.match(batchGateMessage(5), /5 table files in this workspace available in Pro/);
  assert.match(ablationGateMessage(opp), /Pro adds 4 ablation highlights/);

  // Free conversion itself stays unchanged apart from the appended comment.
  const free = convertToBooktabs(parsed, { ablationHighlight: false, useSiunitx: false });
  assert.doesNotMatch(free.latex, /textbf|siunitx/);
});

test("12. LICENSE and public files carry no personal name, grant number, or email", () => {
  const root = process.cwd();
  const license = fs.readFileSync(path.resolve(root, "LICENSE"), "utf8");
  assert.match(license, /Copyright \(c\) 2026 Draft & Ledger/);
  const files = ["LICENSE", "README.md", "CHANGELOG.md", "package.json", "src/extension.ts", "src/table/proFooter.ts"];
  for (const f of files) {
    const text = fs.readFileSync(path.resolve(root, f), "utf8");
    assert.doesNotMatch(text, /NSFC\s+\d{8}|[a-z0-9._%+-]+@[a-z0-9.-]+\.edu\.cn/i, `${f} personal data`);
    assert.doesNotMatch(text, /[A-Za-z0-9._%+-]+@(gmail|qq|163|outlook|126)\.[a-z]+/i, `${f} personal email`);
  }
  const readme = fs.readFileSync(path.resolve(root, "README.md"), "utf8");
  for (const m of readme.matchAll(/\]\((https:\/\/(?:www\.creem\.io|draftledger\.store)[^)]*)\)/g)) {
    assert.match(m[1], /[?&]utm_source=github/, `${m[1]} has utm_source=github`);
  }
});
