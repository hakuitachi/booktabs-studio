# Changelog

## 0.1.1 (2026-12-27)
- README first screen now shows the demo image, a Free vs. Pro ($19 one-time) comparison, and a clickable Unlock Pro checkout link.
- Command Palette and the Free status bar add a non-nagging **Unlock Pro ($19)** entry that opens the Creem checkout. License activation is unchanged.

## 0.1.0 (2026-12-26)
- Initial release of Booktabs Studio (`draftledger.booktabs-studio`).
- Free: CSV / TSV / Markdown / JSON to publication-grade `booktabs` LaTeX, special-character escaping, and real-time LaTeX `tabular` formatter with `\hline` upgrade.
- Pro: ML ablation best/second-best auto-highlighting (↑/↓ direction detection + `mean ± std` support), multi-column `siunitx` `S[table-format=...]` decimal alignment, workspace-wide `.tex` table typography audit, one-click batch folder export to `tables/*.tex`, and Markdown/JSON audit report export.
- Creem client-side license verification (`/v1/client/licenses/*`, zero API key, 24h revalidation throttle, 7-day offline grace period).
