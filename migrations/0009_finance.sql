-- Personal and company finance tracker. Amounts are integer centavos (BRL).
-- Totals are not stored. They are computed from finance_transactions.

CREATE TABLE IF NOT EXISTS finance_categories (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_finance_categories_user
  ON finance_categories(user_id, sort_order);

CREATE TABLE IF NOT EXISTS finance_institutions (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  role_note TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_finance_institutions_user
  ON finance_institutions(user_id, sort_order);

CREATE TABLE IF NOT EXISTS finance_transactions (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  occurred_on TEXT NOT NULL,
  description TEXT NOT NULL,
  category_id TEXT REFERENCES finance_categories(id) ON DELETE RESTRICT,
  type TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  institution_id TEXT REFERENCES finance_institutions(id) ON DELETE RESTRICT,
  payment_method TEXT NOT NULL,
  status TEXT NOT NULL,
  notes TEXT,
  installment_index INTEGER,
  installment_count INTEGER,
  recurrence TEXT NOT NULL DEFAULT 'none',
  recurrence_end_on TEXT,
  owed_back_cents INTEGER NOT NULL DEFAULT 0,
  owed_back_pending INTEGER NOT NULL DEFAULT 0,
  scope TEXT NOT NULL DEFAULT 'personal',
  revenue_stream TEXT,
  transfer_direction TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (type IN ('income', 'expense', 'transfer', 'opening_balance')),
  CHECK (amount_cents >= 0),
  CHECK (payment_method IN ('credit_card', 'debit', 'pix', 'ted', 'boleto', 'other')),
  CHECK (status IN ('pending', 'completed')),
  CHECK (recurrence IN ('none', 'monthly')),
  CHECK (scope IN ('personal', 'company')),
  CHECK (owed_back_cents >= 0),
  CHECK (owed_back_pending IN (0, 1)),
  CHECK (revenue_stream IS NULL OR revenue_stream IN ('salary', 'freelance', 'investments')),
  CHECK (transfer_direction IS NULL OR transfer_direction IN ('in', 'out')),
  CHECK (
    (installment_index IS NULL AND installment_count IS NULL)
    OR (
      installment_index IS NOT NULL
      AND installment_count IS NOT NULL
      AND installment_index >= 1
      AND installment_count >= 1
      AND installment_index <= installment_count
    )
  ),
  CHECK (
    (type = 'income' AND revenue_stream IS NOT NULL)
    OR (type <> 'income' AND revenue_stream IS NULL)
  ),
  CHECK (
    (type = 'transfer' AND transfer_direction IS NOT NULL)
    OR (type <> 'transfer' AND transfer_direction IS NULL)
  ),
  CHECK (type <> 'expense' OR category_id IS NOT NULL),
  CHECK (owed_back_pending = 0 OR owed_back_cents > 0)
);

CREATE INDEX IF NOT EXISTS idx_finance_tx_user_date
  ON finance_transactions(user_id, occurred_on);

CREATE INDEX IF NOT EXISTS idx_finance_tx_category
  ON finance_transactions(category_id);

CREATE INDEX IF NOT EXISTS idx_finance_tx_institution
  ON finance_transactions(institution_id);

CREATE TABLE IF NOT EXISTS finance_budgets (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  category_id TEXT NOT NULL REFERENCES finance_categories(id) ON DELETE CASCADE,
  year_month TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (user_id, category_id, year_month),
  CHECK (amount_cents >= 0),
  CHECK (length(year_month) = 7)
);

CREATE INDEX IF NOT EXISTS idx_finance_budgets_user_month
  ON finance_budgets(user_id, year_month);

CREATE TABLE IF NOT EXISTS finance_income_goals (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  year INTEGER NOT NULL,
  month INTEGER NOT NULL,
  stream TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (user_id, year, month, stream),
  CHECK (month BETWEEN 1 AND 12),
  CHECK (stream IN ('salary', 'freelance', 'investments')),
  CHECK (amount_cents >= 0)
);

CREATE INDEX IF NOT EXISTS idx_finance_goals_user_year
  ON finance_income_goals(user_id, year, month);
