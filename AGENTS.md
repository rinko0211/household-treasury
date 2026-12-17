# Repository instructions for finance planning and code changes

Read [2026 Q4 operating decisions](docs/OPERATING_POLICY_2026_Q4.md) **before** analyzing budget/financial cashflow or modifying relevant code.

Critical active policies (confirmed 2026-11-01):
- **Cash/liquidity recovery first.**
- **Keep iDeCo contributions; suspend ALL other discretionary investments until explicitly resumed.** Previous long-term investment aspirations are historical and MUST NOT be used as an active scheduled contribution or projected outgoing.
- Use the owner-configured **temporary** recurring-cost and variable-spend budgets, including the variable cushion; do not change them just to fit a desired residual.
- Late-2026 absence of return airfare and spouse-family support is a temporary planning assumption, **not** permission to omit post-December costs.
- Personal allowances, household variable purchases, reference-only wife receipts, loan principal, internal transfers, investments and special expenses have distinct accounting meanings; no double count.
- The wife's shared published timestamp is updated only by successful explicit **妻へ反映**, not app launch, cloud sync or page refresh.
- Never publish private personal data in this public repository (real salary, budgets/card allocation, amounts for actual purchases, bank statements, backups, share tokens, identifiers). Keep details in encrypted user state; prefer synthetic fixtures.

For financial answers: distinguish verified past log decisions, current user approvals, live app data, planning assumptions, and projections. Do not claim the app's real financial records were modified unless the change was confirmed.

## UI and import consolidation
- Use the existing common Import entry point for routine CSV/PDF/JSON workflows. Do not introduce one-off repair forms or parallel import screens for individual updates. Full backup restore remains separate from ordinary import.
- Keep maintenance and recovery functions available on demand, but do not run their whole-history scans on routine screen rendering. Preserve actual records and already-applied user changes.

- Import review is a transient work queue: saved items disappear immediately. Duplicate checks run at import completion and surface only actionable candidates or PDF warnings in a dismissible popup; no persistent audit cards or automatic exclusion. Keep restoration available in the existing maintenance disclosure.
