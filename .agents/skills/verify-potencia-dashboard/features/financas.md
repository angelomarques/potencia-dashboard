# Finanças

Signed-in users open `/financas` to review personal and company monthly finances in BRL (`Receitas`, `Despesas`, `Saldo`), switch months and scopes, and manage ledger transactions, category budgets, and income goals.

## Sub-features

- `financas-overview` renders monthly totals (`Receitas`, `Despesas`, `Saldo`) and category/institution breakdowns.
- `financas-scope-month` switches between `Tudo`, `Pessoal`, and `Empresa` scopes and adjacent months.
- `financas-ledger` creates, marks paid, edits, and deletes BRL transactions.
- `financas-bill-children` expands pending bill cards and ledger bill rows to reveal child line items (collapsed by default; toggle on title/meta).

## How to get to it (user POV)

- Click `Finanças` in the dashboard header bar.
- Navigate directly to `/financas`.

## Driving it with verify-potencia-dashboard

Preconditions:

- Dashboard is launched and `doctor.sh` reports `PASS doctor`.
- D1 finance tables are migrated (`pnpm db:migrate:finance`) and auth (`E2E_COOKIE_HEADER` or `VERIFY_EMAIL` + `VERIFY_PASSWORD`) is exported.

- **Drive Finanças overview.** Run `VERIFY_PORT=43210 .agents/skills/verify-potencia-dashboard/scripts/drive.mjs financas`. The page loads without redirecting to `/sign-in` and writes `financas.png`, `aria.txt`, and `report.json` under `.verify-artifacts/potencia-dashboard/<run-id>/financas/`.
- **Run unit/domain checks alongside UI proof.** Run `pnpm test:finance`. Vitest passes all finance calculations and formatting assertions.

## Gotchas

- BRL inputs expect Brazilian decimal comma formatting (e.g. `12,34`), not dot decimals.
- If the finance D1 migration has not been applied, the page renders a storage-not-configured notice instead of totals; report that precondition failure rather than weakening assertions.
