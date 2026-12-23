import type { Context, Next } from 'hono';
import {
  getStaffByApiKey,
  getStaffById,
  getStaffByNormalizedEmail,
  getAdminSession,
  getOpaqueAdminSession,
  createOpaqueAdminSession,
  isLegacyAdminSessionToken,
  isOpaqueAdminSessionToken,
  revokeAdminSession,
  hashApiKey,
  staffCredentialFingerprint,
  adminSessionTtl,
  type AdminSessionAuthMethod,
} from '@line-crm/db';
import type { Env } from '../index.js';
import { resolveAdminAuthConfig, type AdminSameSite } from './admin-auth-config.js';
import { accessConfig, accessOwnerAllowed, type AccessEnv } from '../lib/access-jwt.js';
import { googleOwnerAllowed, type GoogleAuthEnv } from '../lib/google-auth.js';

export const ADMIN_AUTH_COOKIE = 'lh_admin_session';
export const CSRF_COOKIE = 'lh_csrf';
export const CSRF_HEADER = 'x-csrf-token';

// 7 days, matching the previous localStorage session longevity.
const SESSION_MAX_AGE = 604800;

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

async function timingSafeEqualString(a: string | undefined, b: string | undefined): Promise<boolean> {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const enc = new TextEncoder();
  const [da, db] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const ba = new Uint8Array(da);
  const bb = new Uint8Array(db);
  let diff = 0;
  for (let i = 0; i < ba.length; i++) {
    diff |= ba[i] ^ bb[i];
  }
  return diff === 0;
}

/**
 * decodeURIComponent throws on malformed percent escapes (e.g. `%`). Cookie
 * headers are client-controlled, so fall back to the raw value rather than
 * letting the exception turn a request into a 500.
 */
function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const cookies: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const [rawName, ...rawValue] = part.trim().split('=');
    if (!rawName) continue;
    cookies[rawName] = safeDecode(rawValue.join('=') || '');
  }
  return cookies;
}

export function bearerToken(c: Context<Env>): string | null {
  const authHeader = c.req.header('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  return authHeader.slice('Bearer '.length);
}

export function cookieToken(c: Context<Env>): string | null {
  return parseCookieHeader(c.req.header('Cookie'))[ADMIN_AUTH_COOKIE] || null;
}

export function csrfTokenFromCookie(c: Context<Env>): string | null {
  return parseCookieHeader(c.req.header('Cookie'))[CSRF_COOKIE] || null;
}

function buildCookie(
  name: string,
  value: string,
  sameSite: AdminSameSite,
  maxAge: number,
  httpOnly: boolean,
): string {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/'];
  if (httpOnly) parts.push('HttpOnly');
  parts.push('Secure', `SameSite=${sameSite}`, `Max-Age=${maxAge}`);
  return parts.join('; ');
}

/** HttpOnly session cookie carrying the opaque session token. */
export function adminSessionCookie(
  token: string,
  sameSite: AdminSameSite,
  maxAge = SESSION_MAX_AGE,
): string {
  return buildCookie(ADMIN_AUTH_COOKIE, token, sameSite, maxAge, true);
}

/**
 * CSRF cookie. NOT HttpOnly so it can participate in double-submit, but in a
 * cross-site topology the SPA cannot read it (different registrable domain) —
 * the token is therefore also returned in the login/session response body and
 * the SPA echoes it via the X-CSRF-Token header. The Worker validates that
 * header against this cookie, which the browser does send back to the API
 * (SameSite=None).
 */
export function csrfCookie(token: string, sameSite: AdminSameSite): string {
  return buildCookie(CSRF_COOKIE, token, sameSite, SESSION_MAX_AGE, false);
}

export function expiredCookie(name: string, sameSite: AdminSameSite): string {
  return buildCookie(name, '', sameSite, 0, name === ADMIN_AUTH_COOKIE);
}

export type AuthenticatedStaff = {
  id: string;
  name: string;
  role: 'owner' | 'admin' | 'staff';
  authMethod?: AdminSessionAuthMethod;
  sessionId?: string;
  sessionCreatedAt?: number;
};

/** Public profile deliberately excludes internal session identifiers. */
export function publicStaffProfile(staff: AuthenticatedStaff) {
  return {
    id: staff.id,
    name: staff.name,
    role: staff.role,
    ...(staff.authMethod ? { authMethod: staff.authMethod } : {}),
  };
}

export async function accessCredentialFingerprint(
  env: AccessEnv,
  email: string,
  staffFingerprint = 'env-owner',
): Promise<string> {
  return hashApiKey(JSON.stringify(['access', accessConfig(env), email, staffFingerprint]));
}

export async function googleCredentialFingerprint(
  email: string,
  staffFingerprint = 'env-owner',
): Promise<string> {
  return hashApiKey(JSON.stringify(['google-v1', email.trim().toLowerCase(), staffFingerprint]));
}

export async function issueOpaqueAdminSession(
  c: Context<Env>,
  staff: Pick<AuthenticatedStaff, 'id' | 'name' | 'role'>,
  fingerprint: string,
  authMethod: AdminSessionAuthMethod,
  options: { subject?: string; maxTtl?: number } = {},
): Promise<{ staff: AuthenticatedStaff; sessionToken: string; expiresAt: number }> {
  const config = resolveAdminAuthConfig(c.env, { requestOrigin: new URL(c.req.url).origin });
  if (config.misconfigured) {
    throw new Error(config.misconfigured);
  }
  const ttl = Math.min(
    adminSessionTtl(c.env.ADMIN_SESSION_TTL_SECONDS),
    options.maxTtl ?? 2_592_000,
  );
  if (ttl <= 0) {
    throw new Error('Identity expired');
  }
  const session = await createOpaqueAdminSession(c.env.DB, {
    staffId: staff.id,
    role: staff.role,
    credentialFp: fingerprint,
    authMethod,
    ttlSeconds: ttl,
    userAgent: c.req.header('User-Agent'),
    authSubject: options.subject,
  });
  c.header(
    'Set-Cookie',
    adminSessionCookie(session.token, config.sameSite, session.expiresAt - session.createdAt),
    { append: true },
  );
  return {
    staff: {
      id: staff.id,
      name: staff.name,
      role: staff.role,
      authMethod,
      sessionId: session.sessionId,
      sessionCreatedAt: session.createdAt,
    },
    sessionToken: session.token,
    expiresAt: session.expiresAt,
  };
}

async function authenticateOpaqueSession(
  c: Context<Env>,
  token: string,
): Promise<AuthenticatedStaff | null> {
  const session = await getOpaqueAdminSession(c.env.DB, token);
  if (!session) return null;

  if (session.staff_id === 'env-owner') {
    if (!c.env.API_KEY) return null;

    if (session.auth_method === 'access') {
      const email = session.auth_subject;
      if (!email || !accessOwnerAllowed(c.env, email)) return null;
      const matches = await getStaffByNormalizedEmail(c.env.DB, email);
      if (matches.length > 0) return null;
      const expectedFp = await accessCredentialFingerprint(c.env, email);
      if (session.credential_fp !== expectedFp) return null;
    } else if (session.auth_method === 'google') {
      const email = session.auth_subject;
      if (!email || !googleOwnerAllowed(c.env as GoogleAuthEnv, email)) return null;
      const matches = await getStaffByNormalizedEmail(c.env.DB, email);
      if (matches.length > 0) return null;
      const expectedFp = await googleCredentialFingerprint(email);
      if (session.credential_fp !== expectedFp) return null;
    } else if (session.auth_method === 'api_key') {
      const currentFp = await hashApiKey(c.env.API_KEY);
      const legacyFp = c.env.LEGACY_API_KEY ? await hashApiKey(c.env.LEGACY_API_KEY) : null;
      if (session.credential_fp !== currentFp && session.credential_fp !== legacyFp) {
        return null;
      }
    }
    // passkey for env-owner stays valid as long as API_KEY is configured

    return {
      id: 'env-owner',
      name: 'Owner',
      role: 'owner',
      authMethod: session.auth_method,
      sessionId: session.id_hash,
      sessionCreatedAt: session.created_at,
    };
  }

  const staff = await getStaffById(c.env.DB, session.staff_id);
  if (!staff || staff.is_active !== 1 || staff.role !== session.role_at_issue) {
    await revokeAdminSession(c.env.DB, token);
    return null;
  }

  const staffFp = await staffCredentialFingerprint(staff);
  if (!staffFp) return null;

  if (session.auth_method === 'access') {
    const email = session.auth_subject;
    if (!email || (staff.email?.trim().toLowerCase() ?? '') !== email) return null;
    const expectedFp = await accessCredentialFingerprint(c.env, email, staffFp);
    if (session.credential_fp !== expectedFp) return null;
  } else if (session.auth_method === 'google') {
    const email = session.auth_subject;
    if (!email || (staff.email?.trim().toLowerCase() ?? '') !== email) return null;
    const expectedFp = await googleCredentialFingerprint(email, staffFp);
    if (session.credential_fp !== expectedFp) return null;
  } else if (session.credential_fp !== staffFp) {
    return null;
  }

  return {
    id: staff.id,
    name: staff.name,
    role: staff.role,
    authMethod: session.auth_method,
    sessionId: session.id_hash,
    sessionCreatedAt: session.created_at,
  };
}

/**
 * Resolve a token (from a Bearer header or the session cookie) to a staff
 * identity. Shared by the auth middleware and the /api/auth/login endpoint so
 * cookie and Bearer auth accept exactly the same credentials.
 */
export async function authenticateApiToken(
  c: Context<Env>,
  token: string | null,
): Promise<AuthenticatedStaff | null> {
  if (!token) return null;

  if (isOpaqueAdminSessionToken(token)) {
    return authenticateOpaqueSession(c, token);
  }

  if (isLegacyAdminSessionToken(token)) {
    const session = await getAdminSession(c.env.DB, token);
    if (!session) return null;
    if (session.staff_id === 'env-owner') {
      return { id: 'env-owner', name: 'Owner', role: 'owner', authMethod: 'api_key' };
    }
    const staff = await getStaffById(c.env.DB, session.staff_id);
    if (!staff || staff.is_active !== 1) {
      await revokeAdminSession(c.env.DB, token);
      return null;
    }
    return { id: staff.id, name: staff.name, role: staff.role, authMethod: 'api_key' };
  }

  const staff = await getStaffByApiKey(c.env.DB, token);
  if (staff) {
    return { id: staff.id, name: staff.name, role: staff.role };
  }

  // Fallback: env API_KEY acts as owner (current rotation slot)
  if (await timingSafeEqualString(token, c.env.API_KEY)) {
    return { id: 'env-owner', name: 'Owner', role: 'owner' };
  }

  // Legacy fallback: LEGACY_API_KEY accepted during rotation grace period.
  if (
    c.env.LEGACY_API_KEY &&
    !(await timingSafeEqualString(c.env.LEGACY_API_KEY, c.env.API_KEY)) &&
    (await timingSafeEqualString(token, c.env.LEGACY_API_KEY))
  ) {
    console.log('[auth] accept_via=LEGACY_API_KEY');
    return { id: 'env-owner', name: 'Owner', role: 'owner' };
  }

  return null;
}

export async function authMiddleware(c: Context<Env>, next: Next): Promise<Response | void> {
  // Skip auth for the LINE webhook endpoint — it uses signature verification instead
  // Skip auth for OpenAPI docs — public documentation
  const path = new URL(c.req.url).pathname;
  if (!path.startsWith('/api/')) {
    if (
      path !== '/webhook' &&
      !path.startsWith('/auth/') &&
      path !== '/setup' &&
      !path.startsWith('/t/') &&
      !path.startsWith('/r/') &&
      !path.startsWith('/pool/') &&
      !path.startsWith('/images/') &&
      !path.startsWith('/files/') &&
      !path.startsWith('/pdf/')
    ) {
      return next();
    }
  }
  if (
    path === '/webhook' ||
    path === '/docs' ||
    path === '/openapi.json' ||
    path === '/api/affiliates/click' ||
    path.startsWith('/t/') ||
    path.startsWith('/r/') ||
    path.startsWith('/pool/') ||
    path.startsWith('/images/') ||
    path.startsWith('/files/') ||
    path.startsWith('/pdf/') ||
    path.startsWith('/api/rich-menu-images/') ||
    path.match(/^\/api\/rich-menu-groups\/external\/[^/]+\/image$/) ||
    path.startsWith('/api/liff/') ||
    // Admin login/logout & public identity auth endpoints
    path === '/api/auth/methods' ||
    path === '/api/auth/login' ||
    path === '/api/auth/logout' ||
    path === '/api/auth/google/exchange' ||
    path === '/api/auth/passkeys/login/options' ||
    path === '/api/auth/passkeys/login/verify' ||
    path.startsWith('/auth/') ||
    path === '/setup' ||
    path === '/api/integrations/stripe/webhook' ||
    path.match(/^\/api\/webhooks\/incoming\/[^/]+\/receive$/) ||
    path.match(/^\/api\/forms\/[^/]+\/submit$/) ||
    path.match(/^\/api\/forms\/[^/]+\/opened$/) ||
    path.match(/^\/api\/forms\/[^/]+\/partial$/) ||
    path.match(/^\/api\/forms\/[^/]+$/) || // GET form definition (public for LIFF)
    path === '/api/meet-callback' || // Meet Harness completion callback
    path === '/api/qr' // Public QR proxy — used by desktop landing pages
  ) {
    return next();
  }

  const bearer = bearerToken(c);
  const cookie = cookieToken(c);
  const token = bearer ?? cookie;

  const staff = await authenticateApiToken(c, token);
  if (!staff) {
    return c.json({ success: false, error: 'Unauthorized' }, 401);
  }

  // CSRF protection applies ONLY to cookie-authenticated, state-changing
  // requests. Bearer callers (SDK/MCP/mobile Bearer) cannot be driven
  // cross-site by a browser, so they are exempt.
  if (!bearer && cookie && !SAFE_METHODS.has(c.req.method.toUpperCase())) {
    const header = c.req.header(CSRF_HEADER);
    const expected = csrfTokenFromCookie(c);
    if (!header || !expected || header !== expected) {
      return c.json({ success: false, error: 'CSRF token mismatch' }, 403);
    }
  }

  c.set('staff', staff);
  return next();
}
