# Changelog

## 0.1.8 (2026-12-28)

- README links the demo published on 2026-12-28: turning a CSV results table into booktabs LaTeX.
- README adds installation instructions: Open VSX for Cursor, VSCodium, and Windsurf, and installing the current VSIX from Open VSX in VS Code.

## 0.1.7 (2026-12-27)

- Free conversion still has no row or column limit. The free result notice and footer now say the full table was converted, and describe Pro extras as ablation highlights and siunitx alignment rather than wording that could be read as withheld rows or columns.

## 0.1.2 (2026-12-27)
- Added a 4-step Getting Started walkthrough (open a table, first local conversion, Pro capabilities, Unlock Pro). It never opens on startup; use the Walkthrough panel or **Booktabs Studio: Open Getting Started Walkthrough**.
- Free conversion output ends with one LaTeX comment line counting the ablation highlights and siunitx columns available in Pro, plus Unlock Pro ($19). Free result notices and Pro prompts quantify Pro-only items.
- README links to draftledger.store and Creem carry `utm_source=github`. LICENSE holder is Draft & Ledger.

## 0.1.1 (2026-12-27)
- README first screen now shows the demo image, a Free vs. Pro ($19 one-time) comparison, and a clickable Unlock Pro checkout link.
- Command Palette and the Free status bar add a non-nagging **Unlock Pro ($19)** entry that opens the Creem checkout. License activation is unchanged.

## 0.1.0 (2026-12-26)
- Initial release of Booktabs Studio (`draftledger.booktabs-studio`).
- Free: CSV / TSV / Markdown / JSON to publication-grade `booktabs` LaTeX, special-character escaping, and real-time LaTeX `tabular` formatter with `\hline` upgrade.
- Pro: ML ablation best/second-best auto-highlighting (↑/↓ direction detection + `mean ± std` support), multi-column `siunitx` `S[table-format=...]` decimal alignment, workspace-wide `.tex` table typography audit, one-click batch folder export to `tables/*.tex`, and Markdown/JSON audit report export.
- Creem client-side license verification (`/v1/client/licenses/*`, zero API key, 24h revalidation throttle, 7-day offline grace period).
