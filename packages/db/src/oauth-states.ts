import { hashApiKey } from './staff.js';

export type OAuthStatePurpose = 'google_state' | 'google_exchange';

function randomToken(prefix: string): string {
  const random = crypto.getRandomValues(new Uint8Array(32));
  const b64url = btoa(String.fromCharCode(...random))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
  return `${prefix}${b64url}`;
}

export async function createOAuthState(
  db: D1Database,
  purpose: OAuthStatePurpose,
  payload: Record<string, unknown>,
  ttlSeconds: number,
  now = Math.floor(Date.now() / 1000),
): Promise<string> {
  const prefix = purpose === 'google_exchange' ? 'lhg_' : 'lhst_';
  const rawToken = randomToken(prefix);
  const stateHash = await hashApiKey(rawToken);
  await db
    .prepare(
      `INSERT INTO admin_oauth_states (state_hash, purpose, payload, expires_at)
       VALUES (?, ?, ?, ?)`,
    )
    .bind(stateHash, purpose, JSON.stringify(payload), now + ttlSeconds)
    .run();
  return rawToken;
}

export async function consumeOAuthState<T extends Record<string, unknown>>(
  db: D1Database,
  purpose: OAuthStatePurpose,
  rawToken: string,
  now = Math.floor(Date.now() / 1000),
): Promise<T | null> {
  if (!rawToken || rawToken.length > 128) return null;
  const stateHash = await hashApiKey(rawToken);
  const row = await db
    .prepare(
      `UPDATE admin_oauth_states
       SET used_at = ?
       WHERE state_hash = ? AND purpose = ? AND used_at IS NULL AND expires_at > ?
       RETURNING payload`,
    )
    .bind(now, stateHash, purpose, now)
    .first<{ payload: string }>();
  if (!row) return null;
  try {
    return JSON.parse(row.payload) as T;
  } catch {
    return null;
  }
}

export async function purgeExpiredOAuthStates(
  db: D1Database,
  now = Math.floor(Date.now() / 1000),
  limit = 100,
): Promise<number> {
  const bounded = Number.isFinite(limit) ? Math.max(1, Math.min(100, Math.floor(limit))) : 100;
  const result = await db
    .prepare(
      `DELETE FROM admin_oauth_states WHERE state_hash IN (
         SELECT state_hash FROM admin_oauth_states WHERE expires_at <= ? ORDER BY expires_at, state_hash LIMIT ?
       )`,
    )
    .bind(now, bounded)
    .run();
  return result.meta.changes;
}
