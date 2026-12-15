-- Initial D1 schema from Duskloom specification v0.1.1 (docs/architecture.md)
-- All ids are random; no personal data beyond what Google returns and the user chooses.

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  google_sub_hash TEXT UNIQUE,
  display_name TEXT,
  created_at INTEGER NOT NULL,
  quota_bytes INTEGER NOT NULL DEFAULT 524288000
);

CREATE TABLE IF NOT EXISTS creations (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT,
  version INTEGER NOT NULL,
  content_hash TEXT NOT NULL,
  recipe_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_creations_account_updated
  ON creations(account_id, updated_at);

CREATE TABLE IF NOT EXISTS shares (
  id TEXT PRIMARY KEY,
  creation_id TEXT NOT NULL REFERENCES creations(id) ON DELETE CASCADE,
  visibility TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  revoked_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_shares_creation
  ON shares(creation_id);

CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  share_id TEXT NOT NULL,
  reason TEXT,
  created_at INTEGER NOT NULL
);
