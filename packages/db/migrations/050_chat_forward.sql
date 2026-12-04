-- A confirmed preview pins the recipient, ordered content and LINE retry keys.
CREATE TABLE IF NOT EXISTS chat_forward_jobs (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  source_id TEXT NOT NULL REFERENCES friends(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL REFERENCES friends(id) ON DELETE CASCADE,
  line_user_id TEXT NOT NULL,
  account_id TEXT,
  messages TEXT NOT NULL,
  retry_keys TEXT NOT NULL,
  accepted INTEGER NOT NULL DEFAULT 0,
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS chat_forward_expiry ON chat_forward_jobs(expires);
