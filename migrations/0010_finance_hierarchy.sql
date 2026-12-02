-- Migration 0010: Two-level transaction/bill hierarchy and yearly recurrence.
-- Follows the atomic D1 table-rebuild pattern (foreign keys stay ON throughout).

DROP TABLE IF EXISTS finance_transactions_new;

CREATE TABLE finance_transactions_new (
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
  entry_kind TEXT NOT NULL DEFAULT 'transaction',
  parent_id TEXT REFERENCES finance_transactions_new(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (type IN ('income', 'expense', 'transfer', 'opening_balance')),
  CHECK (amount_cents >= 0),
  CHECK (payment_method IN ('credit_card', 'debit', 'pix', 'ted', 'boleto', 'other')),
  CHECK (status IN ('pending', 'completed')),
  CHECK (recurrence IN ('none', 'monthly', 'yearly')),
  CHECK (scope IN ('personal', 'company')),
  CHECK (owed_back_cents >= 0),
  CHECK (owed_back_pending IN (0, 1)),
  CHECK (revenue_stream IS NULL OR revenue_stream IN ('salary', 'freelance', 'investments')),
  CHECK (transfer_direction IS NULL OR transfer_direction IN ('in', 'out')),
  CHECK (entry_kind IN ('transaction', 'bill')),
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
  CHECK (type <> 'expense' OR entry_kind = 'bill' OR category_id IS NOT NULL),
  CHECK (entry_kind <> 'bill' OR (type = 'expense' AND parent_id IS NULL)),
  CHECK (parent_id IS NULL OR (entry_kind = 'transaction' AND type = 'expense')),
  CHECK (parent_id IS NULL OR parent_id <> id),
  CHECK (owed_back_pending = 0 OR owed_back_cents > 0)
);

INSERT INTO finance_transactions_new (
  id, user_id, occurred_on, description, category_id, type, amount_cents,
  institution_id, payment_method, status, notes, installment_index,
  installment_count, recurrence, recurrence_end_on, owed_back_cents,
  owed_back_pending, scope, revenue_stream, transfer_direction,
  entry_kind, parent_id, created_at, updated_at
)
SELECT
  id, user_id, occurred_on, description, category_id, type, amount_cents,
  institution_id, payment_method, status, notes, installment_index,
  installment_count, recurrence, recurrence_end_on, owed_back_cents,
  owed_back_pending, scope, revenue_stream, transfer_direction,
  'transaction', NULL, created_at, updated_at
FROM finance_transactions;

DROP TABLE finance_transactions;

ALTER TABLE finance_transactions_new RENAME TO finance_transactions;

CREATE INDEX IF NOT EXISTS idx_finance_tx_user_date
  ON finance_transactions(user_id, occurred_on);

CREATE INDEX IF NOT EXISTS idx_finance_tx_category
  ON finance_transactions(category_id);

CREATE INDEX IF NOT EXISTS idx_finance_tx_institution
  ON finance_transactions(institution_id);

CREATE INDEX IF NOT EXISTS idx_finance_tx_parent
  ON finance_transactions(parent_id);
