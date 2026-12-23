import { jstNow, toJstString } from './utils.js';
import { hashApiKey } from './staff.js';

export const ADMIN_SESSION_TOKEN_PREFIX = 'lh_sess_';
export const OPAQUE_SESSION_TOKEN_PREFIX = 'lhs_';

/** 7 days — matches HttpOnly session cookie Max-Age. */
export const ADMIN_SESSION_TTL_SEC = 604800;

export type AdminSessionAuthMethod =
  | 'api_key'
  | 'google'
  | 'passkey'
  | 'access'
  | 'magic_link'
  | 'sso'
  | 'legacy_cookie';

export interface AdminSessionRow {
  token: string;
  staff_id: string;
  expires_at: string;
  created_at: string;
}

export interface OpaqueAdminSessionRow {
  id_hash: string;
  staff_id: string;
  credential_fp: string;
  role_at_issue: 'owner' | 'admin' | 'staff';
  auth_method: AdminSessionAuthMethod;
  created_at: number;
  last_seen_at: number;
  expires_at: number;
  revoked_at: number | null;
  user_agent: string | null;
  auth_subject: string | null;
}

const OPAQUE_TOKEN_RE = /^lhs_[A-Za-z0-9_-]{43}$/;

export function isLegacyAdminSessionToken(token: string): boolean {
  return token.startsWith(ADMIN_SESSION_TOKEN_PREFIX);
}

export function isOpaqueAdminSessionToken(token: string): boolean {
  return OPAQUE_TOKEN_RE.test(token);
}

export function isAdminSessionToken(token: string): boolean {
  return isOpaqueAdminSessionToken(token) || isLegacyAdminSessionToken(token);
}

export function adminSessionTtl(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0
    ? Math.max(1, Math.min(2_592_000, Math.floor(parsed)))
    : ADMIN_SESSION_TTL_SEC;
}

function generateLegacySessionToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${ADMIN_SESSION_TOKEN_PREFIX}${hex}`;
}

function generateOpaqueSessionToken(): string {
  const random = crypto.getRandomValues(new Uint8Array(32));
  const b64url = btoa(String.fromCharCode(...random))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
  return `${OPAQUE_SESSION_TOKEN_PREFIX}${b64url}`;
}

/**
 * Create a hashed, revocable opaque session (lhs_...).
 * Stored as SHA-256 in admin_opaque_sessions; plaintext token is returned once.
 */
export async function createOpaqueAdminSession(
  db: D1Database,
  input: {
    staffId: string;
    credentialFp: string;
    role: 'owner' | 'admin' | 'staff';
    authMethod: AdminSessionAuthMethod;
    ttlSeconds?: number;
    now?: number;
    userAgent?: string;
    authSubject?: string;
  },
): Promise<{ token: string; expiresAt: number; createdAt: number; sessionId: string }> {
  if (!/^[0-9a-f]{64}$/.test(input.credentialFp)) {
    throw new Error('Invalid session credential fingerprint');
  }
  const token = generateOpaqueSessionToken();
  const sessionId = await hashApiKey(token);
  const now = Math.floor(input.now ?? Date.now() / 1000);
  const expiresAt = now + adminSessionTtl(input.ttlSeconds);
  await db
    .prepare(
      `INSERT INTO admin_opaque_sessions
        (id_hash, staff_id, credential_fp, role_at_issue, auth_method, created_at, last_seen_at, expires_at, user_agent, auth_subject)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      sessionId,
      input.staffId,
      input.credentialFp,
      input.role,
      input.authMethod,
      now,
      now,
      expiresAt,
      input.userAgent?.slice(0, 200) ?? null,
      input.authSubject ?? null,
    )
    .run();
  return { token, expiresAt, createdAt: now, sessionId };
}

export async function getOpaqueAdminSession(
  db: D1Database,
  token: string,
  now = Math.floor(Date.now() / 1000),
): Promise<OpaqueAdminSessionRow | null> {
  if (!isOpaqueAdminSessionToken(token)) return null;
  const hash = await hashApiKey(token);
  const row = await db
    .prepare(
      'SELECT * FROM admin_opaque_sessions WHERE id_hash = ? AND revoked_at IS NULL AND expires_at > ?',
    )
    .bind(hash, now)
    .first<OpaqueAdminSessionRow>();
  if (!row) return null;
  if (row.last_seen_at <= now - 300) {
    try {
      await db
        .prepare(
          'UPDATE admin_opaque_sessions SET last_seen_at = ? WHERE id_hash = ? AND last_seen_at <= ? AND revoked_at IS NULL AND expires_at > ?',
        )
        .bind(now, hash, now - 300, now)
        .run();
    } catch {
      // Best-effort activity metadata must not log users out.
    }
  }
  return row;
}

export async function revokeOpaqueAdminSession(
  db: D1Database,
  token: string,
  now = Math.floor(Date.now() / 1000),
): Promise<void> {
  if (!isOpaqueAdminSessionToken(token)) return;
  await db
    .prepare('UPDATE admin_opaque_sessions SET revoked_at = ? WHERE id_hash = ? AND revoked_at IS NULL')
    .bind(now, await hashApiKey(token))
    .run();
}

export async function purgeExpiredOpaqueAdminSessions(
  db: D1Database,
  now = Math.floor(Date.now() / 1000),
  limit = 100,
): Promise<number> {
  const bounded = Number.isFinite(limit) ? Math.max(1, Math.min(100, Math.floor(limit))) : 100;
  const result = await db
    .prepare(
      `DELETE FROM admin_opaque_sessions WHERE id_hash IN (
         SELECT id_hash FROM admin_opaque_sessions WHERE expires_at <= ? ORDER BY expires_at, id_hash LIMIT ?
       )`,
    )
    .bind(now, bounded)
    .run();
  return result.meta.changes;
}

// ---------------------------------------------------------------------------
// Legacy mobile bearer sessions (lh_sess_...) — kept for zero-downtime compat
// ---------------------------------------------------------------------------

export async function createAdminSession(
  db: D1Database,
  staffId: string,
  ttlSec: number = ADMIN_SESSION_TTL_SEC,
): Promise<string> {
  const token = generateLegacySessionToken();
  const now = jstNow();
  const expiresAt = toJstString(new Date(Date.now() + ttlSec * 1000));
  await db
    .prepare(
      `INSERT INTO admin_sessions (token, staff_id, expires_at, created_at) VALUES (?, ?, ?, ?)`,
    )
    .bind(token, staffId, expiresAt, now)
    .run();
  return token;
}

export async function getAdminSession(
  db: D1Database,
  token: string,
): Promise<AdminSessionRow | null> {
  if (!isLegacyAdminSessionToken(token)) return null;
  const row = await db
    .prepare(`SELECT * FROM admin_sessions WHERE token = ?`)
    .bind(token)
    .first<AdminSessionRow>();
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await revokeAdminSession(db, token);
    return null;
  }
  return row;
}

export async function revokeAdminSession(db: D1Database, token: string): Promise<void> {
  if (isOpaqueAdminSessionToken(token)) {
    await revokeOpaqueAdminSession(db, token);
    return;
  }
  if (isLegacyAdminSessionToken(token)) {
    await db.prepare(`DELETE FROM admin_sessions WHERE token = ?`).bind(token).run();
  }
}

export async function revokeAdminSessionsForStaff(db: D1Database, staffId: string): Promise<number> {
  let changes = 0;
  try {
    const legacy = await db
      .prepare(`DELETE FROM admin_sessions WHERE staff_id = ?`)
      .bind(staffId)
      .run();
    changes += legacy.meta.changes ?? 0;
  } catch {
    // Legacy table might not exist in fresh test fixtures
  }
  try {
    const now = Math.floor(Date.now() / 1000);
    const opaque = await db
      .prepare(
        'UPDATE admin_opaque_sessions SET revoked_at = ? WHERE staff_id = ? AND revoked_at IS NULL AND expires_at > ?',
      )
      .bind(now, staffId, now)
      .run();
    changes += opaque.meta.changes ?? 0;
  } catch {
    // Opaque table might not exist before migration 051
  }
  return changes;
}

/** Best-effort cleanup; safe to call on login and maintenance cron. */
export async function purgeExpiredAdminSessions(db: D1Database): Promise<void> {
  try {
    await db.prepare(`DELETE FROM admin_sessions WHERE expires_at < ?`).bind(jstNow()).run();
  } catch {
    // ignore
  }
  try {
    await purgeExpiredOpaqueAdminSessions(db);
  } catch {
    // ignore
  }
}
