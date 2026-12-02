# Finanças

Signed-in users open the `Finanças` tab to view monthly personal and company finances in BRL (`Visão`), add/pay/edit/delete ledger entries (`Lançamentos`), inspect category budgets (`Orçamento`), and track income goals (`Metas`).

## Sub-features

- `mobile-financas-overview` renders `[data-testid="finance-overview"]` with `Receitas`, `Despesas`, and `Saldo` totals.
- `mobile-financas-scope` switches between `Tudo`, `Pessoal`, and `Empresa` pills inside `[data-testid="finance-scope"]` and shifts months via `Mês anterior` / `Próximo`.
- `mobile-financas-ledger` opens `[data-testid="finance-tab-lancamentos"]` and manages BRL transactions (`finance-description`, `finance-amount`, `Adicionar despesa`, `Marcar pago`, `Editar`, `Excluir`).
- `mobile-financas-bill-children` tap bill headers in Overview pending bills (`[data-testid="finance-pending-bills"]`) or Ledger bill rows to expand/collapse child transactions (`finance-bill-toggle-{billId}`, `finance-bill-children-{billId}`, `finance-bill-child-{childId}`). Children stay hidden until expanded; action buttons do not toggle the list.
- `mobile-financas-pull-refresh` pull down at the top of Finanças (`[data-testid="finance-scroll"]`) so `[data-testid="finance-refresh-control"]` refetches `GET /api/finance/overview`; `[data-testid="finance-overview"]` stays on screen (no full-screen `Loading…` boot state).

## How to get to it (user POV)

- Tap `Finanças` in the bottom tab bar.

## Driving it with verify-potencia-mobile

Preconditions:

- Expo Web is running and `doctor.sh` passes with `REQUIRE_API=1`.
- Dashboard API has the finance migration applied and auth credentials are exported.

- **Drive Finanças tabs.** Run `VERIFY_MOBILE_PORT=19006 .agents/skills/verify-potencia-mobile/scripts/drive.mjs financas`. The driver taps `Finanças`, verifies `[data-testid="finance-title"]` and `[data-testid="finance-overview"]`, pull-to-refreshes (counts an extra overview `GET`), switches to `[data-testid="finance-tab-lancamentos"]`, confirms `[data-testid="finance-ledger"]`, and saves `financas-visao.png`, `financas-pull-refresh.png`, `financas-lancamentos.png`, `aria.txt`, and `report.json`.

## Gotchas

- Amounts use Brazilian decimal comma syntax (e.g. `12,34`); invalid formats show `Informe a descrição e um valor como 12,34`.
- If the backend D1 finance schema is not configured, the screen displays `O banco ainda não está configurado.` instead of totals.
