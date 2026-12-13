-- Migration 0012: Link projects (apps) with finances and recurring project income schedules.

CREATE TABLE IF NOT EXISTS finance_project_incomes (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  start_on TEXT NOT NULL,
  month_count INTEGER NOT NULL,
  scope TEXT NOT NULL DEFAULT 'company',
  revenue_stream TEXT NOT NULL DEFAULT 'freelance',
  institution_id TEXT REFERENCES finance_institutions(id) ON DELETE SET NULL,
  payment_method TEXT NOT NULL DEFAULT 'pix',
  notes TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (amount_cents > 0),
  CHECK (month_count >= 1 AND month_count <= 120),
  CHECK (scope IN ('personal', 'company')),
  CHECK (revenue_stream IN ('salary', 'freelance', 'investments')),
  CHECK (payment_method IN ('credit_card', 'debit', 'pix', 'ted', 'boleto', 'other'))
);

CREATE INDEX IF NOT EXISTS idx_finance_project_incomes_user
  ON finance_project_incomes(user_id, start_on);

CREATE INDEX IF NOT EXISTS idx_finance_project_incomes_project
  ON finance_project_incomes(project_id);

ALTER TABLE finance_transactions
  ADD COLUMN project_id TEXT REFERENCES apps(id) ON DELETE SET NULL;

ALTER TABLE finance_transactions
  ADD COLUMN project_income_id TEXT REFERENCES finance_project_incomes(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_finance_tx_project
  ON finance_transactions(project_id);

CREATE INDEX IF NOT EXISTS idx_finance_tx_project_income
  ON finance_transactions(project_income_id);
