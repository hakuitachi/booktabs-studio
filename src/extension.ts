import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import { LicenseManager, LicenseStatusReport } from "./license/licenseManager";
import { auditWorkspaceTables } from "./table/auditor";
import {
  batchExportTables,
  renderAuditReportJson,
  renderAuditReportMarkdown,
} from "./table/batch";
import { convertToBooktabs } from "./table/converter";
import { formatLatexTables } from "./table/formatter";
import { parseTable } from "./table/parser";
import { TableAuditReport } from "./table/types";
import {
  ablationGateMessage,
  auditGateMessage,
  batchGateMessage,
  countProOpportunities,
  countVerticalRules,
  freeConversionFooter,
  freeConversionNotice,
  freeFormatNotice,
  ProOpportunity,
} from "./table/proFooter";

let diagnosticCollection: vscode.DiagnosticCollection;
let statusBarItem: vscode.StatusBarItem;
let licenseManager: LicenseManager;
let lastAuditReport: TableAuditReport | null = null;

function getCreemConfig() {
  const cfg = vscode.workspace.getConfiguration("booktabsStudio");
  return {
    expectedProductId: cfg.get<string>("creem.productId", "prod_5mzvcxKSQvxVbeicZbp8so"),
    checkoutUrl: cfg.get<string>(
      "creem.checkoutUrl",
      "https://www.creem.io/payment/prod_5mzvcxKSQvxVbeicZbp8so"
    ),
    apiBaseUrl: cfg.get<string>("creem.apiBaseUrl", "https://api.creem.io"),
    allowLocalTestLicense: cfg.get<boolean>("dev.allowLocalTestLicense", false),
  };
}

function getTableConfig() {
  const cfg = vscode.workspace.getConfiguration("booktabsStudio");
  return {
    wrapTable: cfg.get<boolean>("wrapTableEnv", true),
    twoColumn: cfg.get<boolean>("twoColumn", false),
    upgradeHline: cfg.get<boolean>("upgradeHlineOnFormat", true),
  };
}

async function ensurePro(featureName: string, quantifiedMessage?: string): Promise<boolean> {
  const status = await licenseManager.checkStatus(false);
  if (status.isPro) return true;

  const creemCfg = getCreemConfig();
  const choice = await vscode.window.showInformationMessage(
    quantifiedMessage ??
      `${featureName} requires Booktabs Studio Pro ($19 one-time). Activate a Creem license key or get Pro.`,
    "Activate License",
    "Unlock Pro ($19)"
  );

  if (choice === "Activate License") {
    await runActivateLicense();
    const after = await licenseManager.checkStatus(false);
    return after.isPro;
  }
  if (choice === "Unlock Pro ($19)") {
    await vscode.env.openExternal(vscode.Uri.parse(creemCfg.checkoutUrl));
  }
  return false;
}

async function runActivateLicense(): Promise<void> {
  const key = await vscode.window.showInputBox({
    prompt: "Enter your Booktabs Studio Pro license key from Creem",
    placeHolder: "XXXX-XXXX-XXXX-XXXX",
    ignoreFocusOut: true,
    password: true,
  });
  if (!key) return;

  const res: LicenseStatusReport = await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: "Activating Booktabs Studio Pro license...",
    },
    () => licenseManager.activate(key)
  );

  if (res.isPro) {
    vscode.window.showInformationMessage(`Booktabs Studio: ${res.message}`);
  } else {
    vscode.window.showErrorMessage(`Booktabs Studio: ${res.message}`);
  }
  await refreshStatusBar();
}

const WALKTHROUGH_ID = "draftledger.booktabs-studio#booktabsStudioGettingStarted";
const ONBOARDING_SEEN_KEY = "booktabsStudio.onboarding.seen";
let showFirstInstallHint = false;

async function openGettingStartedWalkthrough(): Promise<void> {
  if (showFirstInstallHint) {
    showFirstInstallHint = false;
    await refreshStatusBar();
  }
  await vscode.commands.executeCommand("workbench.action.openWalkthrough", WALKTHROUGH_ID, false);
}

async function isProUser(): Promise<boolean> {
  try {
    return (await licenseManager.checkStatus(false)).isPro;
  } catch {
    return false;
  }
}

/** Shows a result notice; free users get a click-only Unlock Pro button. Never shown on startup. */
async function showResultNotice(message: string, isPro: boolean): Promise<void> {
  if (isPro) {
    vscode.window.showInformationMessage(message);
    return;
  }
  const choice = await vscode.window.showInformationMessage(message, "Unlock Pro ($19)");
  if (choice === "Unlock Pro ($19)") {
    await openProCheckout();
  }
}

function countWorkspaceTableFiles(): number | null {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) return null;
  const exts = new Set([".csv", ".tsv", ".md", ".markdown", ".json"]);
  let count = 0;
  const walk = (dir: string, depth: number) => {
    if (depth > 6 || count > 5000) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith(".") || e.name === "node_modules" || e.name === "tables") continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full, depth + 1);
      else if (e.isFile() && exts.has(path.extname(e.name).toLowerCase())) count++;
    }
  };
  for (const f of folders) walk(f.uri.fsPath, 0);
  return count;
}

async function openProCheckout(): Promise<void> {
  const creemCfg = getCreemConfig();
  await vscode.env.openExternal(vscode.Uri.parse(creemCfg.checkoutUrl));
}

async function refreshStatusBar(): Promise<void> {
  const status = await licenseManager.checkStatus(false);
  if (status.isPro) {
    statusBarItem.command = "booktabsStudio.auditWorkspaceTables";
    if (lastAuditReport) {
      statusBarItem.text = `$(table) Booktabs Pro · ${lastAuditReport.score}/100`;
      statusBarItem.tooltip = `${lastAuditReport.tablesFound} tables, ${lastAuditReport.counts.error} errors, ${lastAuditReport.counts.warning} warnings`;
    } else {
      statusBarItem.text = "$(table) Booktabs Pro";
      statusBarItem.tooltip = status.message;
    }
  } else if (showFirstInstallHint) {
    // Passive, one-time first-install entry in the status bar. No modal or toast.
    statusBarItem.command = "booktabsStudio.openGettingStarted";
    statusBarItem.text = "$(mortar-board) Booktabs: Quick Start";
    statusBarItem.tooltip = "New to Booktabs Studio? Click to open the 4-step Getting Started guide.";
  } else {
    // Visible, click-only entry. No startup popup.
    statusBarItem.command = "booktabsStudio.unlockPro";
    statusBarItem.text = "$(table) Booktabs Free · Unlock Pro ($19)";
    statusBarItem.tooltip = "Unlock Booktabs Studio Pro ($19 one-time) on Creem";
  }
  statusBarItem.show();
}

async function convertActiveInput(proMode: boolean): Promise<void> {
  const editor = await resolveTableEditor();
  if (!editor) return;

  const selection = editor.selection;
  const raw = selection.isEmpty
    ? editor.document.getText()
    : editor.document.getText(selection);
  const sourceName = path.basename(editor.document.fileName);

  try {
    const parsed = parseTable(raw, { sourceName });
    const tableCfg = getTableConfig();
    const result = convertToBooktabs(parsed, {
      wrapTable: tableCfg.wrapTable,
      twoColumn: tableCfg.twoColumn,
      ablationHighlight: proMode,
      useSiunitx: proMode,
    });

    let content = result.latex;
    let opp: ProOpportunity | null = null;
    const pro = proMode || (await isProUser());
    if (!proMode && !pro) {
      try {
        opp = countProOpportunities(parsed);
        content = result.latex.replace(/\n*$/, "\n") + freeConversionFooter(opp) + "\n";
      } catch {
        opp = null;
      }
    }

    const doc = await vscode.workspace.openTextDocument({
      language: "latex",
      content,
    });
    await vscode.window.showTextDocument(doc, vscode.ViewColumn.Beside);
    if (proMode) {
      vscode.window.showInformationMessage(
        `Booktabs Studio Pro: Converted ${parsed.rows.length}×${parsed.headers.length} table (${result.highlightedCells.length} ablation highlights, siunitx aligned).`
      );
    } else if (opp) {
      await showResultNotice(
        freeConversionNotice(parsed.rows.length, parsed.headers.length, opp),
        false
      );
    } else {
      vscode.window.showInformationMessage(
        `Booktabs Studio: Converted ${parsed.rows.length}×${parsed.headers.length} table to booktabs LaTeX.`
      );
    }
  } catch (err) {
    vscode.window.showErrorMessage(
      `Booktabs Studio conversion failed: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}

async function formatActiveLatex(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    vscode.window.showWarningMessage("Open a .tex file first.");
    return;
  }

  const tableCfg = getTableConfig();
  const selection = editor.selection;
  const targetRange = selection.isEmpty
    ? new vscode.Range(
        editor.document.positionAt(0),
        editor.document.positionAt(editor.document.getText().length)
      )
    : selection;
  const raw = editor.document.getText(targetRange);

  const res = formatLatexTables(raw, { upgradeHline: tableCfg.upgradeHline });
  if (res.tablesFormatted === 0) {
    vscode.window.showInformationMessage("No \\begin{tabular} blocks found to format.");
    return;
  }

  await editor.edit((eb) => eb.replace(targetRange, res.text));
  const pro = await isProUser();
  if (pro) {
    vscode.window.showInformationMessage(
      `Booktabs Studio: Formatted ${res.tablesFormatted} table(s)` +
        (res.hlinesUpgraded > 0 ? ` and upgraded ${res.hlinesUpgraded} \\hline rule(s).` : ".")
    );
  } else {
    await showResultNotice(
      freeFormatNotice(res.tablesFormatted, res.hlinesUpgraded, countVerticalRules(res.text)),
      false
    );
  }
}

async function runWorkspaceAudit(): Promise<void> {
  let gate: string | undefined;
  const foldersForGate = vscode.workspace.workspaceFolders;
  if (foldersForGate && foldersForGate.length > 0 && !(await isProUser())) {
    try {
      const preview = auditWorkspaceTables(foldersForGate[0].uri.fsPath);
      gate = auditGateMessage(preview.tablesFound, preview.issues.length);
    } catch {
      gate = undefined;
    }
  }
  if (!(await ensurePro("Workspace Table Typography Audit", gate))) return;

  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    vscode.window.showWarningMessage("Open a workspace folder containing .tex files first.");
    return;
  }

  const root = folders[0].uri.fsPath;
  const report = auditWorkspaceTables(root);
  lastAuditReport = report;

  diagnosticCollection.clear();
  const byFile = new Map<string, vscode.Diagnostic[]>();

  for (const issue of report.issues) {
    const abs = path.join(root, issue.file);
    const lineIdx = Math.max(0, issue.line - 1);
    const colIdx = Math.max(0, issue.column - 1);
    const sev =
      issue.severity === "error"
        ? vscode.DiagnosticSeverity.Error
        : issue.severity === "warning"
          ? vscode.DiagnosticSeverity.Warning
          : vscode.DiagnosticSeverity.Information;
    const diag = new vscode.Diagnostic(
      new vscode.Range(lineIdx, colIdx, lineIdx, colIdx + 12),
      `${issue.message} ${issue.suggestion}`,
      sev
    );
    diag.source = "Booktabs Studio";
    diag.code = issue.code;
    const list = byFile.get(abs) || [];
    list.push(diag);
    byFile.set(abs, list);
  }

  for (const [abs, diags] of byFile.entries()) {
    diagnosticCollection.set(vscode.Uri.file(abs), diags);
  }

  await refreshStatusBar();
  vscode.window.showInformationMessage(
    `Booktabs Studio Audit: ${report.tablesFound} table(s) in ${report.scannedFiles} file(s) · Score ${report.score}/100 (${report.counts.error}E / ${report.counts.warning}W / ${report.counts.info}I).`
  );
}

async function runBatchExport(): Promise<void> {
  if (!(await ensurePro("One-Click Batch Table Export", batchGateMessage(countWorkspaceTableFiles())))) return;

  const picked = await vscode.window.showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    openLabel: "Select Folder of CSV / Markdown / JSON Tables",
  });
  if (!picked || picked.length === 0) return;

  const inputDir = picked[0].fsPath;
  const outputDir = path.join(inputDir, "tables");
  const tableCfg = getTableConfig();

  const res = batchExportTables(inputDir, outputDir, {
    wrapTable: tableCfg.wrapTable,
    twoColumn: tableCfg.twoColumn,
    ablationHighlight: true,
    useSiunitx: true,
  });

  vscode.window.showInformationMessage(
    `Booktabs Studio Pro: Exported ${res.exported.length} table(s) to ${outputDir}` +
      (res.skipped.length > 0 ? ` (${res.skipped.length} skipped).` : ".")
  );
}

async function runExportAuditReport(): Promise<void> {
  if (!(await ensurePro("Export Table Audit Report"))) return;

  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    vscode.window.showWarningMessage("Open a workspace folder first.");
    return;
  }

  const root = folders[0].uri.fsPath;
  const report = lastAuditReport ?? auditWorkspaceTables(root);
  lastAuditReport = report;

  const mdPath = path.join(root, "booktabs-audit-report.md");
  const jsonPath = path.join(root, "booktabs-audit-report.json");
  fs.writeFileSync(mdPath, renderAuditReportMarkdown(report), "utf8");
  fs.writeFileSync(jsonPath, renderAuditReportJson(report), "utf8");

  const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(mdPath));
  await vscode.window.showTextDocument(doc);
  vscode.window.showInformationMessage(
    "Booktabs Studio Pro: Exported booktabs-audit-report.md and booktabs-audit-report.json."
  );
}



const WORKSPACE_EXCLUDE = "**/{node_modules,.git,dist,build,out,bundle,.venv,__pycache__,.next,target}/**";
const IGNORED_TABLE_FILENAMES = new Set([
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "jsconfig.json",
  "readme.md",
  "changelog.md",
  "license.md",
  "contributing.md",
  "code_of_conduct.md",
  "security.md",
]);

function isSupportedTableFile(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase();
  if (![".csv", ".tsv", ".md", ".json"].includes(ext)) return false;
  return !IGNORED_TABLE_FILENAMES.has(path.basename(filePath).toLowerCase());
}

async function resolveTableEditor(): Promise<vscode.TextEditor | undefined> {
  const active = vscode.window.activeTextEditor;
  if (active && (!active.selection.isEmpty || isSupportedTableFile(active.document.fileName))) {
    return active;
  }
  const found = await vscode.workspace.findFiles("**/*.{csv,tsv,md,json}", WORKSPACE_EXCLUDE, 50);
  const candidates = found.filter((u) => isSupportedTableFile(u.fsPath));
  if (candidates.length === 0) {
    vscode.window.showWarningMessage("Booktabs Studio: No CSV, TSV, Markdown, or JSON table file found in workspace. Open one first.");
    return undefined;
  }
  let targetUri = candidates[0];
  if (candidates.length > 1) {
    const picked = await vscode.window.showQuickPick(
      candidates.map((u) => ({ label: vscode.workspace.asRelativePath(u), uri: u })),
      { placeHolder: "Select a table file to convert with Booktabs Studio" }
    );
    if (!picked) return undefined;
    targetUri = picked.uri;
  }
  const doc = await vscode.workspace.openTextDocument(targetUri);
  return vscode.window.showTextDocument(doc, { preview: false });
}

async function openSiblingTool(
  extensionId: string,
  runCommand: string,
  listingQuery: string
): Promise<void> {
  const installed = vscode.extensions.getExtension(extensionId);
  if (installed) {
    if (!installed.isActive) {
      await installed.activate();
    }
    await vscode.commands.executeCommand(runCommand);
    return;
  }
  // User-initiated only. Show the listing inside the editor; no popup.
  await vscode.commands.executeCommand("workbench.extensions.search", listingQuery);
}

export function activate(context: vscode.ExtensionContext): void {
  diagnosticCollection = vscode.languages.createDiagnosticCollection("booktabsStudio");
  statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 90);
  statusBarItem.command = "booktabsStudio.unlockPro";

  licenseManager = new LicenseManager({
    secrets: context.secrets,
    state: context.globalState,
    getConfig: getCreemConfig,
  });

  context.subscriptions.push(
    diagnosticCollection,
    statusBarItem,
    vscode.commands.registerCommand("booktabsStudio.convertToBooktabs", () =>
      convertActiveInput(false)
    ),
    vscode.commands.registerCommand("booktabsStudio.formatLatexTable", formatActiveLatex),
    vscode.commands.registerCommand("booktabsStudio.convertAblationPro", async () => {
      let gate: string | undefined;
      const editor = vscode.window.activeTextEditor;
      if (editor && !(await isProUser())) {
        try {
          const raw = editor.selection.isEmpty
            ? editor.document.getText()
            : editor.document.getText(editor.selection);
          gate = ablationGateMessage(countProOpportunities(parseTable(raw, { sourceName: path.basename(editor.document.fileName) })));
        } catch {
          gate = ablationGateMessage(null);
        }
      }
      if (!(await ensurePro("ML Ablation Auto-Highlight & siunitx Alignment", gate))) return;
      await convertActiveInput(true);
    }),
    vscode.commands.registerCommand("booktabsStudio.auditWorkspaceTables", runWorkspaceAudit),
    vscode.commands.registerCommand("booktabsStudio.batchExportTables", runBatchExport),
    vscode.commands.registerCommand("booktabsStudio.exportAuditReport", runExportAuditReport),
    vscode.commands.registerCommand("booktabsStudio.unlockPro", openProCheckout),
    vscode.commands.registerCommand("booktabsStudio.openCiteCheck", () =>
      openSiblingTool("draftledger.citecheck-bibtex", "citecheck.verifyCurrentFile", "@id:draftledger.citecheck-bibtex")
    ),
    vscode.commands.registerCommand("booktabsStudio.openLatexPreflight", () =>
      openSiblingTool("draftledger.latex-preflight", "latexPreflight.checkCurrentFile", "@id:draftledger.latex-preflight")
    ),
    vscode.commands.registerCommand(
      "booktabsStudio.openGettingStarted",
      openGettingStartedWalkthrough
    ),
    vscode.commands.registerCommand("booktabsStudio.activateLicense", runActivateLicense),
    vscode.commands.registerCommand("booktabsStudio.checkLicenseStatus", async () => {
      const st = await licenseManager.checkStatus(true);
      vscode.window.showInformationMessage(`Booktabs Studio License: ${st.message}`);
      await refreshStatusBar();
    }),
    vscode.commands.registerCommand("booktabsStudio.deactivateLicense", async () => {
      const res = await licenseManager.deactivate();
      vscode.window.showInformationMessage(`Booktabs Studio: ${res.message}`);
      await refreshStatusBar();
    })
  );

  if (!context.globalState.get<boolean>(ONBOARDING_SEEN_KEY)) {
    showFirstInstallHint = true;
    void context.globalState.update(ONBOARDING_SEEN_KEY, true);
  }
  void refreshStatusBar();
}

export function deactivate(): void {
  diagnosticCollection?.dispose();
  statusBarItem?.dispose();
}
