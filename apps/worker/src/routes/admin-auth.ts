import { Hono } from 'hono';
import type { Env } from '../index.js';
import {
  ADMIN_AUTH_COOKIE,
  CSRF_COOKIE,
  authenticateApiToken,
  bearerToken,
  cookieToken,
  csrfCookie,
  csrfTokenFromCookie,
  expiredCookie,
  issueOpaqueAdminSession,
  publicStaffProfile,
} from '../middleware/auth.js';
import { resolveAdminAuthConfig } from '../middleware/admin-auth-config.js';
import {
  getStaffById,
  hashApiKey,
  isAdminSessionToken,
  purgeExpiredAdminSessions,
  revokeAdminSession,
  revokeAdminSessionsForStaff,
  staffCredentialFingerprint,
} from '@line-crm/db';

export const adminAuth = new Hono<Env>();

/**
 * POST /api/auth/login
 *
 * Validates the API key, then issues an opaque, SHA-256 hashed session token:
 *   - lh_admin_session (HttpOnly) — opaque lhs_... token (API key is never stored in cookies).
 *   - lh_csrf (readable) — the double-submit CSRF token, also returned in the body.
 *   - sessionToken (when preferBearer=true) — same opaque lhs_... token for mobile Safari
 *     where third-party cookies are blocked.
 */
adminAuth.post('/api/auth/login', async (c) => {
  const config = resolveAdminAuthConfig(c.env, { requestOrigin: new URL(c.req.url).origin });
  if (config.misconfigured) {
    console.error('[admin-auth] refused login — misconfigured topology:', config.misconfigured);
    return c.json({ success: false, error: config.misconfigured }, 500);
  }

  const body = await c.req
    .json<{ apiKey?: string; preferBearer?: boolean }>()
    .catch(() => ({}) as { apiKey?: string; preferBearer?: boolean });
  const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  if (!apiKey || isAdminSessionToken(apiKey)) {
    return c.json({ success: false, error: 'Unauthorized' }, 401);
  }

  const staff = await authenticateApiToken(c, apiKey);
  if (!staff) {
    return c.json({ success: false, error: 'Unauthorized' }, 401);
  }

  let fingerprint: string | null;
  if (staff.id === 'env-owner') {
    fingerprint = await hashApiKey(apiKey);
  } else {
    const member = await getStaffById(c.env.DB, staff.id);
    fingerprint = member ? await staffCredentialFingerprint(member) : await hashApiKey(`${staff.id}:${apiKey}`);
  }
  if (!fingerprint) {
    return c.json({ success: false, error: 'Unauthorized' }, 401);
  }

  let issued;
  try {
    await purgeExpiredAdminSessions(c.env.DB);
    issued = await issueOpaqueAdminSession(c, staff, fingerprint, 'api_key');
  } catch (err) {
    console.error('[admin-auth] failed to create opaque session:', err);
    return c.json(
      { success: false, error: 'セッションの作成に失敗しました（DBマイグレーションを確認してください）' },
      503,
    );
  }

  const csrfToken = crypto.randomUUID();
  c.header('Set-Cookie', csrfCookie(csrfToken, config.sameSite), { append: true });
  c.header('Cache-Control', 'no-store');

  return c.json({
    success: true,
    data: publicStaffProfile(issued.staff),
    csrfToken,
    ...(body.preferBearer ? { sessionToken: issued.sessionToken } : {}),
  });
});

/**
 * POST /api/auth/logout — revokes the current session (cookie or bearer) and
 * clears both cookies. No CSRF required so logout always works even if the
 * client lost its CSRF token.
 */
adminAuth.post('/api/auth/logout', async (c) => {
  const { sameSite } = resolveAdminAuthConfig(c.env, { requestOrigin: new URL(c.req.url).origin });
  const bearer = bearerToken(c);
  const cookie = cookieToken(c);

  const tokensToRevoke = new Set<string>();
  if (bearer && isAdminSessionToken(bearer)) tokensToRevoke.add(bearer);
  if (cookie && isAdminSessionToken(cookie)) tokensToRevoke.add(cookie);

  for (const token of tokensToRevoke) {
    try {
      await revokeAdminSession(c.env.DB, token);
    } catch {
      // Still expire cookies even if DB revocation fails
    }
  }

  c.header('Set-Cookie', expiredCookie(ADMIN_AUTH_COOKIE, sameSite), { append: true });
  c.header('Set-Cookie', expiredCookie(CSRF_COOKIE, sameSite), { append: true });
  return c.json({ success: true, data: null });
});

/**
 * POST /api/auth/logout-all — revokes all sessions across every device for the
 * authenticated staff member and clears current cookies.
 */
adminAuth.post('/api/auth/logout-all', async (c) => {
  const { sameSite } = resolveAdminAuthConfig(c.env, { requestOrigin: new URL(c.req.url).origin });
  const staff = c.get('staff');
  const revoked = await revokeAdminSessionsForStaff(c.env.DB, staff.id);
  c.header('Set-Cookie', expiredCookie(ADMIN_AUTH_COOKIE, sameSite), { append: true });
  c.header('Set-Cookie', expiredCookie(CSRF_COOKIE, sameSite), { append: true });
  return c.json({ success: true, data: { revoked } });
});

/**
 * GET /api/auth/session — returns the authenticated staff plus the current CSRF
 * token, refreshing the CSRF cookie if missing.
 */
adminAuth.get('/api/auth/session', async (c) => {
  const config = resolveAdminAuthConfig(c.env, { requestOrigin: new URL(c.req.url).origin });
  let csrfToken = csrfTokenFromCookie(c);
  if (!csrfToken) {
    csrfToken = crypto.randomUUID();
    c.header('Set-Cookie', csrfCookie(csrfToken, config.sameSite), { append: true });
  }
  c.header('Cache-Control', 'no-store');
  return c.json({ success: true, data: publicStaffProfile(c.get('staff')), csrfToken });
});
