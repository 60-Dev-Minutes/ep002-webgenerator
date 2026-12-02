-- "Register interest" for paid plans (pre-launch). One row per user and plan; repeat submissions update the note.
CREATE TABLE plan_interest (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  plan TEXT NOT NULL CHECK (plan IN ('starter','business')),
  note TEXT,
  submissions INTEGER NOT NULL DEFAULT 1,
  notified_at TEXT,
  notify_result TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (user_id, plan)
);
CREATE INDEX plan_interest_created ON plan_interest(created_at);
