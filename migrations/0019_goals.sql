CREATE TABLE IF NOT EXISTS goals (
	id TEXT PRIMARY KEY NOT NULL,
	user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
	title TEXT NOT NULL,
	tracking_kind TEXT NOT NULL,
	period_kind TEXT NOT NULL,
	period_day TEXT,
	period_month TEXT,
	period_year INTEGER,
	unit_kind TEXT,
	currency TEXT,
	unit_noun TEXT,
	target_minor INTEGER,
	parent_id TEXT,
	sort_order INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL,
	CHECK (length(title) BETWEEN 1 AND 200),
	CHECK (tracking_kind IN ('check', 'progress')),
	CHECK (period_kind IN ('day', 'month', 'year')),
	CHECK (
		(period_kind = 'day'
			AND period_day IS NOT NULL
			AND length(period_day) = 10
			AND period_month IS NULL
			AND period_year IS NULL)
		OR (period_kind = 'month'
			AND period_month IS NOT NULL
			AND length(period_month) = 7
			AND period_day IS NULL
			AND period_year IS NULL)
		OR (period_kind = 'year'
			AND period_year IS NOT NULL
			AND period_year BETWEEN 2000 AND 2100
			AND period_day IS NULL
			AND period_month IS NULL)
	),
	CHECK (
		(tracking_kind = 'check'
			AND unit_kind IS NULL
			AND currency IS NULL
			AND unit_noun IS NULL
			AND target_minor IS NULL)
		OR (tracking_kind = 'progress'
			AND unit_kind IS NOT NULL
			AND target_minor IS NOT NULL
			AND target_minor > 0)
	),
	CHECK (
		(unit_kind IS NULL)
		OR (unit_kind = 'money'
			AND currency IN ('USD', 'BRL')
			AND unit_noun IS NULL)
		OR (unit_kind = 'count'
			AND unit_noun IS NOT NULL
			AND length(unit_noun) BETWEEN 1 AND 40
			AND currency IS NULL)
	),
	CHECK (parent_id IS NULL OR parent_id <> id),
	UNIQUE (id, user_id),
	FOREIGN KEY (parent_id, user_id) REFERENCES goals(id, user_id)
		ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_goals_user_period
	ON goals(user_id, period_kind, period_day, period_month, period_year);

CREATE INDEX IF NOT EXISTS idx_goals_parent
	ON goals(parent_id);

CREATE TABLE IF NOT EXISTS goal_logs (
	id TEXT PRIMARY KEY NOT NULL,
	goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
	user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
	kind TEXT NOT NULL,
	amount_minor INTEGER NOT NULL,
	note TEXT,
	logged_on TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	CHECK (kind IN ('complete', 'progress')),
	CHECK (
		(kind = 'complete' AND amount_minor = 1)
		OR (kind = 'progress' AND amount_minor > 0)
	),
	CHECK (length(logged_on) = 10),
	CHECK (note IS NULL OR length(note) <= 500)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_goal_logs_complete_once
	ON goal_logs(goal_id)
	WHERE kind = 'complete';

CREATE INDEX IF NOT EXISTS idx_goal_logs_goal
	ON goal_logs(goal_id);

CREATE INDEX IF NOT EXISTS idx_goal_logs_user_on
	ON goal_logs(user_id, logged_on);
