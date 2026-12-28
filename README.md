# Booktabs Studio — Publication-Grade LaTeX Tables

**CSV, Markdown, and JSON experiment logs → publication-grade `booktabs` LaTeX**, locally in VS Code & Cursor.

**[Unlock Pro — $19 one-time](https://www.creem.io/payment/prod_5mzvcxKSQvxVbeicZbp8so?utm_source=github)** · [Product page](https://draftledger.store/products/booktabs-studio?utm_source=github) · [Privacy Policy](https://draftledger.store/privacy/booktabs-studio?utm_source=github)

![Booktabs Studio demo: CSV ablation results converted to a publication-grade booktabs and siunitx LaTeX table](https://raw.githubusercontent.com/hakuitachi/booktabs-studio/main/docs/images/01-cover.png)

## Free vs. Pro

| Feature | Free | Pro ($19 one-time) |
|---|---|---|
| CSV / TSV / Markdown / JSON → `booktabs` LaTeX, escaping, and `\hline` upgrade | Unlimited | Unlimited |
| Table size on the free tier | No row or column limit: every row and column is converted | Same |
| Ablation best / second-best highlighting, `siunitx` alignment, workspace audit, and batch export | — | Included |

**100% local offline VS Code & Cursor extension** built for **NeurIPS, ICML, CVPR, and IEEE** papers. Turn CSV, TSV, Markdown, and JSON experiment logs into clean `booktabs` + `siunitx` LaTeX tables in one click — **zero table data or `.tex` content ever leaves your machine**.

## Install

### From Open VSX (Cursor, VSCodium, Windsurf, and other editors that use Open VSX)

Booktabs Studio is published on [Open VSX](https://open-vsx.org/extension/draftledger/booktabs-studio):

1. Open the Extensions view (`Ctrl+Shift+X` / `Cmd+Shift+X`).
2. Search for **Booktabs Studio** or `draftledger.booktabs-studio`, and click **Install**.

### From a .vsix file (VS Code)

VS Code installs extensions from the Microsoft Marketplace, where Booktabs Studio is not listed. Install the current `.vsix` from Open VSX instead:

1. Open the [Open VSX listing](https://open-vsx.org/extension/draftledger/booktabs-studio) and download the `.vsix` file of the latest version.
2. In VS Code, open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`), run `Extensions: Install from VSIX...`, and select the downloaded file.
3. Or run `code --install-extension <downloaded-file>.vsix` in a terminal.

## Free Core (Unlimited Single-Table Workflow)
- **CSV / TSV / Markdown / JSON → `booktabs` LaTeX**: Generates `\toprule`, `\midrule`, `\bottomrule`, top-captioned `table` / `table*` environments, and automatic LaTeX special-character escaping (`%`, `_`, `&`, `#`, `↑`, `↓`, `±`).
- **Real-Time LaTeX `tabular` Formatter**: Aligns `&` column delimiters vertically and optionally upgrades legacy `\hline` rules to `\toprule` / `\midrule` / `\bottomrule`.

## Pro ($19 One-Time via Creem License Key)
- **ML Ablation Auto-Highlighting**: Automatically bolds best (`\textbf` / `\bfseries`) and underlines second-best (`\underline`) metrics per column, honoring `↑` / `↓` header hints and `mean ± std` uncertainty cells.
- **Multi-Column `siunitx` Decimal-Point Alignment**: Infers exact `S[table-format=X.Y]` / `S[table-format=X.Y(Z)]` specs and wraps non-numeric headers/placeholders in `{...}`.
- **Workspace-Wide `.tex` Table Typography Audit**: Flags vertical rules `|`, legacy `\hline` / `\cline`, missing `\caption` or `\label`, bottom-placed table captions, inconsistent decimal places, unescaped `%` / `_`, and unscaled wide tables (≥8 columns).
- **One-Click Batch Folder Export & Audit Reports**: Batch-converts a folder of CSV / Markdown / JSON logs into `tables/*.tex` files ready for `\input{tables/...}`, plus Markdown and JSON audit reports.

- **[Unlock Pro — $19 one-time](https://www.creem.io/payment/prod_5mzvcxKSQvxVbeicZbp8so?utm_source=github)** (up to 3 devices)
- **Product Page**: [draftledger.store/products/booktabs-studio](https://draftledger.store/products/booktabs-studio?utm_source=github)
- **Privacy Policy**: [draftledger.store/privacy/booktabs-studio](https://draftledger.store/privacy/booktabs-studio?utm_source=github)

## Privacy & Security
- **100% local offline table parsing, formatting, and auditing**.
- Network access occurs **only** if you activate a Pro license key via Creem's public client license API (`/v1/client/licenses/*`, no bundled API key, 24h cache, 7-day offline grace period).

## Demo

A short walkthrough that turns a CSV results table into booktabs LaTeX: [Booktabs Studio demo](https://github.com/microsoft/vscode-discussions/discussions/3231).

## Other steps before you submit

Booktabs Studio covers the results tables. Two companion extensions cover the other submission steps. They are separate installs.

- [CiteCheck for BibTeX](https://open-vsx.org/extension/draftledger/citecheck-bibtex?utm_source=github) checks the reference list for DOI mismatches, hallucinated entries, and retractions.
- [LaTeX Preflight](https://open-vsx.org/extension/draftledger/latex-preflight?utm_source=github) checks the manuscript for broken cross-references, missing figures, and leftover TODOs.
