-- Admin authentication upgrade: opaque sessions (SHA-256), passkeys (WebAuthn),
-- Google OAuth state / one-time exchange codes, and normalized staff email index.
-- Additive and idempotent: existing admin_sessions (046) and staff API keys stay intact
-- for zero-downtime migration.

-- Staff email lookup for Google OAuth / Cloudflare Access identity login
CREATE INDEX IF NOT EXISTS idx_staff_email_normalized
  ON staff_members(lower(trim(email)));

-- Opaque admin sessions (token stored as SHA-256 hash; never stores raw API key)
CREATE TABLE IF NOT EXISTS admin_opaque_sessions (
  id_hash       TEXT PRIMARY KEY NOT NULL,
  staff_id      TEXT NOT NULL,
  credential_fp TEXT NOT NULL,
  role_at_issue TEXT NOT NULL,
  auth_method   TEXT NOT NULL,
  created_at    INTEGER NOT NULL,
  last_seen_at  INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  revoked_at    INTEGER,
  user_agent    TEXT,
  auth_subject  TEXT
);
CREATE INDEX IF NOT EXISTS idx_admin_opaque_sessions_staff
  ON admin_opaque_sessions(staff_id, revoked_at, expires_at);
CREATE INDEX IF NOT EXISTS idx_admin_opaque_sessions_expires
  ON admin_opaque_sessions(expires_at, id_hash);

-- Passkeys (WebAuthn / Face ID / Touch ID / security keys)
CREATE TABLE IF NOT EXISTS admin_passkeys (
  id            TEXT PRIMARY KEY NOT NULL,
  staff_id      TEXT NOT NULL,
  credential_id TEXT NOT NULL UNIQUE,
  public_key    TEXT NOT NULL,
  sign_count    INTEGER NOT NULL DEFAULT 0,
  transports    TEXT NOT NULL,
  aaguid        TEXT NOT NULL,
  name          TEXT NOT NULL,
  user_handle   TEXT NOT NULL,
  context_hash  TEXT NOT NULL,
  created_at    INTEGER NOT NULL,
  last_used_at  INTEGER
);
CREATE INDEX IF NOT EXISTS idx_admin_passkeys_staff
  ON admin_passkeys(staff_id, id);

CREATE TABLE IF NOT EXISTS admin_webauthn_challenges (
  id             TEXT PRIMARY KEY NOT NULL,
  challenge_hash TEXT NOT NULL,
  purpose        TEXT NOT NULL,
  staff_id       TEXT,
  context_hash   TEXT NOT NULL,
  expires_at     INTEGER NOT NULL,
  used_at        INTEGER
);
CREATE INDEX IF NOT EXISTS idx_webauthn_challenge_expiry
  ON admin_webauthn_challenges(expires_at, id);

CREATE TRIGGER IF NOT EXISTS staff_delete_passkeys
  AFTER DELETE ON staff_members
BEGIN
  DELETE FROM admin_passkeys WHERE staff_id = OLD.id;
END;

CREATE TRIGGER IF NOT EXISTS staff_disable_passkeys
  AFTER UPDATE OF is_active ON staff_members
  WHEN NEW.is_active = 0
BEGIN
  DELETE FROM admin_passkeys WHERE staff_id = NEW.id;
END;

-- Short-lived OAuth PKCE state and one-time session exchange codes (hashed)
CREATE TABLE IF NOT EXISTS admin_oauth_states (
  state_hash TEXT PRIMARY KEY NOT NULL,
  purpose    TEXT NOT NULL,
  payload    TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at    INTEGER
);
CREATE INDEX IF NOT EXISTS idx_admin_oauth_states_expiry
  ON admin_oauth_states(expires_at, state_hash);
