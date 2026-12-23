import { afterEach, describe, expect, test, vi } from 'vitest';
import { Hono } from 'hono';
import { authMiddleware } from '../middleware/auth.js';
import { adminAuth } from './admin-auth.js';
import { adminAccess } from './admin-access.js';
import { adminPasskeys } from './admin-passkeys.js';
import type { Env } from '../index.js';

const oauthStore = new Map<string, { purpose: string; payload: Record<string, unknown>; used: boolean }>();
const opaqueSessions = new Map<string, {
  id_hash: string;
  staff_id: string;
  credential_fp: string;
  role_at_issue: 'owner' | 'admin' | 'staff';
  auth_method: 'api_key' | 'google' | 'passkey' | 'access';
  created_at: number;
  last_seen_at: number;
  expires_at: number;
  revoked_at: number | null;
  user_agent: string | null;
  auth_subject: string | null;
}>();
const challenges = new Map<string, { id: string; challenge_hash: string; purpose: string; staff_id: string | null; context_hash: string }>();
const passkeys: Array<{ id: string; staff_id: string; name: string; created_at: number; last_used_at: number | null }> = [];

vi.mock('@line-crm/db', async () => {
  const actual = await vi.importActual<typeof import('@line-crm/db')>('@line-crm/db');
  return {
    ...actual,
    getStaffByApiKey: vi.fn(async (_db: unknown, token: string) => {
      if (token !== 'staff-key') return null;
      return {
        id: 'staff-1',
        name: 'Taro',
        email: 'taro@example.com',
        role: 'admin',
        api_key: 'staff-key',
        is_active: 1,
        created_at: '2026-01-01',
        updated_at: '2026-01-01',
      };
    }),
    getStaffById: vi.fn(async (_db: unknown, id: string) => {
      if (id !== 'staff-1') return null;
      return {
        id: 'staff-1',
        name: 'Taro',
        email: 'taro@example.com',
        role: 'admin',
        api_key: 'staff-key',
        is_active: 1,
        created_at: '2026-01-01',
        updated_at: '2026-01-01',
      };
    }),
    getStaffByNormalizedEmail: vi.fn(async (_db: unknown, email: string) => {
      if (email.trim().toLowerCase() === 'taro@example.com') {
        return [{
          id: 'staff-1',
          name: 'Taro',
          email: 'taro@example.com',
          role: 'admin',
          api_key: 'staff-key',
          is_active: 1,
          created_at: '2026-01-01',
          updated_at: '2026-01-01',
        }];
      }
      return [];
    }),
    createOAuthState: vi.fn(async (_db: unknown, purpose: string, payload: Record<string, unknown>) => {
      const token = `${purpose === 'google_exchange' ? 'lhg_' : 'lhst_'}${Math.random().toString(36).slice(2).padEnd(32, 'x')}`;
      oauthStore.set(token, { purpose, payload, used: false });
      return token;
    }),
    consumeOAuthState: vi.fn(async (_db: unknown, purpose: string, token: string) => {
      const entry = oauthStore.get(token);
      if (!entry || entry.purpose !== purpose || entry.used) return null;
      entry.used = true;
      return entry.payload;
    }),
    createOpaqueAdminSession: vi.fn(async (_db: unknown, input: {
      staffId: string;
      credentialFp: string;
      role: 'owner' | 'admin' | 'staff';
      authMethod: 'api_key' | 'google' | 'passkey' | 'access';
      authSubject?: string;
    }) => {
      const token = 'lhs_' + Math.random().toString(36).replace(/[^a-z0-9]/g, '').padEnd(43, 'A').slice(0, 43);
      const now = Math.floor(Date.now() / 1000);
      const idHash = await actual.hashApiKey(token);
      opaqueSessions.set(token, {
        id_hash: idHash,
        staff_id: input.staffId,
        credential_fp: input.credentialFp,
        role_at_issue: input.role,
        auth_method: input.authMethod,
        created_at: now,
        last_seen_at: now,
        expires_at: now + 604800,
        revoked_at: null,
        user_agent: null,
        auth_subject: input.authSubject ?? null,
      });
      return { token, expiresAt: now + 604800, createdAt: now, sessionId: idHash };
    }),
    getOpaqueAdminSession: vi.fn(async (_db: unknown, token: string) => {
      return opaqueSessions.get(token) ?? null;
    }),
    purgeExpiredAdminSessions: vi.fn(async () => {}),
    revokeAdminSession: vi.fn(async (_db: unknown, token: string) => {
      opaqueSessions.delete(token);
    }),
    listPasskeys: vi.fn(async (_db: unknown, staffId: string) => passkeys.filter((p) => p.staff_id === staffId)),
    createWebauthnChallenge: vi.fn(async (_db: unknown, challenge: string, purpose: string, staffId: string | null, contextHash: string) => {
      const id = `chal-${challenges.size + 1}`;
      challenges.set(id, { id, challenge_hash: await actual.hashApiKey(challenge), purpose, staff_id: staffId, context_hash: contextHash });
      return id;
    }),
  };
});

const ADMIN_ORIGIN = 'https://tacteq-line-admin-88e31c57.pages.dev';
const WORKER_URL = 'https://tacteq-line.tacteq-re-a2f.workers.dev';

function makeEnv(overrides: Partial<Env['Bindings']> = {}): Env['Bindings'] {
  return {
    DB: {} as D1Database,
    IMAGES: {} as R2Bucket,
    ASSETS: {} as Fetcher,
    LINE_CHANNEL_SECRET: 'secret',
    LINE_CHANNEL_ACCESS_TOKEN: 'line-token',
    API_KEY: 'owner-api-key',
    LIFF_URL: 'https://liff.example.test',
    LINE_CHANNEL_ID: 'line-channel',
    LINE_LOGIN_CHANNEL_ID: 'login-channel',
    LINE_LOGIN_CHANNEL_SECRET: 'login-secret',
    WORKER_URL,
    ADMIN_ORIGIN,
    ADMIN_ALLOW_CROSS_SITE: 'true',
    ...overrides,
  };
}

function makeApp() {
  const a = new Hono<Env>();
  a.use('*', authMiddleware);
  a.route('/', adminAuth);
  a.route('/', adminAccess);
  a.route('/', adminPasskeys);
  a.get('/api/me-check', (c) => c.json({ success: true, data: c.get('staff') }));
  return a;
}

afterEach(() => {
  vi.unstubAllGlobals();
  oauthStore.clear();
  opaqueSessions.clear();
  challenges.clear();
  passkeys.length = 0;
});

describe('GET /api/auth/methods', () => {
  test('reports enabled login methods accurately from env', async () => {
    const res1 = await makeApp().request('/api/auth/methods', {}, makeEnv());
    expect(res1.status).toBe(200);
    expect(await res1.json()).toEqual({
      google: { enabled: false },
      passkey: { enabled: true },
      access: { enabled: false },
      apiKey: true,
    });

    const res2 = await makeApp().request(
      '/api/auth/methods',
      {},
      makeEnv({
        GOOGLE_OAUTH_CLIENT_ID: 'gid',
        GOOGLE_OAUTH_CLIENT_SECRET: 'gsec',
        ACCESS_TEAM_DOMAIN: 'myteam.cloudflareaccess.com',
        ACCESS_AUD: 'aud-123',
      }),
    );
    expect(await res2.json()).toEqual({
      google: { enabled: true, loginUrl: '/auth/google/login' },
      passkey: { enabled: true },
      access: { enabled: true, loginUrl: '/auth/access/login' },
      apiKey: true,
    });
  });
});

describe('Google OAuth 2.0 + PKCE login', () => {
  const googleEnv = () =>
    makeEnv({
      GOOGLE_OAUTH_CLIENT_ID: 'client-123',
      GOOGLE_OAUTH_CLIENT_SECRET: 'secret-456',
      GOOGLE_OWNER_EMAILS: 'owner@example.com',
    });

  test('completes full login -> callback -> one-time exchange for registered staff (PC & mobile)', async () => {
    const app = makeApp();
    const env = googleEnv();

    // 1. Start OAuth
    const startRes = await app.request('/auth/google/login?next=/chats', {}, env);
    expect(startRes.status).toBe(302);
    const authUrl = new URL(startRes.headers.get('Location')!);
    expect(authUrl.origin).toBe('https://accounts.google.com');
    expect(authUrl.searchParams.get('code_challenge_method')).toBe('S256');
    const state = authUrl.searchParams.get('state')!;
    expect(state).toBeTruthy();

    // 2. Callback with mocked Google token & userinfo endpoints
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'google-access-token' }), { status: 200 });
      }
      if (url.includes('openidconnect.googleapis.com/v1/userinfo')) {
        return new Response(
          JSON.stringify({ email: 'taro@example.com', email_verified: true, name: 'Taro', sub: 'g-1' }),
          { status: 200 },
        );
      }
      return new Response('not found', { status: 404 });
    }));

    const cbRes = await app.request(`/auth/google/callback?code=g-code&state=${encodeURIComponent(state)}`, {}, env);
    expect(cbRes.status).toBe(302);
    const redirect = new URL(cbRes.headers.get('Location')!);
    expect(redirect.origin).toBe(ADMIN_ORIGIN);
    expect(redirect.pathname).toBe('/login');
    const hashParams = new URLSearchParams(redirect.hash.slice(1));
    const exchangeCode = hashParams.get('google_code')!;
    expect(exchangeCode).toMatch(/^lhg_/);

    // State replay is rejected
    const replayCb = await app.request(`/auth/google/callback?code=g-code&state=${encodeURIComponent(state)}`, {}, env);
    expect(replayCb.status).toBe(302);
    expect(replayCb.headers.get('Location')).toContain('auth_error=oauth_state_invalid');

    // 3. Exchange one-time code (mobile preferBearer)
    const exRes = await app.request('/api/auth/google/exchange', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: exchangeCode, preferBearer: true }),
    }, env);
    expect(exRes.status).toBe(200);
    const exBody = await exRes.json() as {
      success: boolean;
      data: { id: string; role: string; authMethod: string };
      sessionToken: string;
      csrfToken: string;
    };
    expect(exBody.data).toMatchObject({ id: 'staff-1', role: 'admin', authMethod: 'google' });
    expect(exBody.sessionToken).toMatch(/^lhs_/);
    expect(exBody.csrfToken).toBeTruthy();

    // Exchange code replay is rejected
    const replayEx = await app.request('/api/auth/google/exchange', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: exchangeCode }),
    }, env);
    expect(replayEx.status).toBe(401);

    // 4. Issued sessionToken authenticates protected endpoints
    const meRes = await app.request('/api/me-check', {
      headers: { Authorization: `Bearer ${exBody.sessionToken}` },
    }, env);
    expect(meRes.status).toBe(200);
    expect((await meRes.json() as { data: { id: string } }).data.id).toBe('staff-1');
  });

  test('rejects unregistered Google email', async () => {
    const app = makeApp();
    const env = googleEnv();

    const startRes = await app.request('/auth/google/login', {}, env);
    const state = new URL(startRes.headers.get('Location')!).searchParams.get('state')!;

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'tok' }), { status: 200 });
      }
      return new Response(
        JSON.stringify({ email: 'stranger@example.com', email_verified: true, name: 'Stranger', sub: 'g-2' }),
        { status: 200 },
      );
    }));

    const cbRes = await app.request(`/auth/google/callback?code=g-code&state=${encodeURIComponent(state)}`, {}, env);
    expect(cbRes.status).toBe(302);
    expect(cbRes.headers.get('Location')).toContain('auth_error=email_not_registered');
  });

  test('allows allowlisted owner email via GOOGLE_OWNER_EMAILS', async () => {
    const app = makeApp();
    const env = googleEnv();

    const startRes = await app.request('/auth/google/login', {}, env);
    const state = new URL(startRes.headers.get('Location')!).searchParams.get('state')!;

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'tok' }), { status: 200 });
      }
      return new Response(
        JSON.stringify({ email: 'owner@example.com', email_verified: true, name: 'Owner', sub: 'g-owner' }),
        { status: 200 },
      );
    }));

    const cbRes = await app.request(`/auth/google/callback?code=g-code&state=${encodeURIComponent(state)}`, {}, env);
    const exchangeCode = new URLSearchParams(new URL(cbRes.headers.get('Location')!).hash.slice(1)).get('google_code')!;

    const exRes = await app.request('/api/auth/google/exchange', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: exchangeCode, preferBearer: true }),
    }, env);
    expect(exRes.status).toBe(200);
    const body = await exRes.json() as { data: { id: string; role: string } };
    expect(body.data).toMatchObject({ id: 'env-owner', role: 'owner' });
  });
});

describe('Passkey endpoints', () => {
  test('refuses passkey enrollment with raw API key (requires fresh interactive session)', async () => {
    const res = await makeApp().request('/api/auth/passkeys/register/options', {
      method: 'POST',
      headers: { Authorization: 'Bearer owner-api-key', Origin: ADMIN_ORIGIN },
    }, makeEnv());
    expect(res.status).toBe(403);
    expect((await res.json() as { error: string }).error).toBe('reauth_required');
  });

  test('issues registration options for a fresh opaque session (including mobile Bearer)', async () => {
    const app = makeApp();
    const env = makeEnv();

    const loginRes = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: 'staff-key', preferBearer: true }),
    }, env);
    const { sessionToken } = await loginRes.json() as { sessionToken: string };

    const optRes = await app.request('/api/auth/passkeys/register/options', {
      method: 'POST',
      headers: { Authorization: `Bearer ${sessionToken}`, Origin: ADMIN_ORIGIN },
    }, env);
    expect(optRes.status).toBe(200);
    const optBody = await optRes.json() as { data: { options: { rp: { id: string } }; challengeId: string } };
    expect(optBody.data.options.rp.id).toBe('tacteq-line-admin-88e31c57.pages.dev');
    expect(optBody.data.challengeId).toBeTruthy();
  });

  test('issues public authentication options for passkey login', async () => {
    const res = await makeApp().request('/api/auth/passkeys/login/options', {
      method: 'POST',
      headers: { Origin: ADMIN_ORIGIN },
    }, makeEnv());
    expect(res.status).toBe(200);
    const body = await res.json() as { data: { options: { rpId: string }; challengeId: string } };
    expect(body.data.options.rpId).toBe('tacteq-line-admin-88e31c57.pages.dev');
    expect(body.data.challengeId).toBeTruthy();
  });
});

describe('Cloudflare Access endpoint', () => {
  test('returns 404 when unconfigured and 403 when JWT is invalid', async () => {
    const app = makeApp();
    const resOff = await app.request('/auth/access/login', {}, makeEnv());
    expect(resOff.status).toBe(404);

    const resBad = await app.request(
      '/auth/access/login',
      { headers: { 'Cf-Access-Jwt-Assertion': 'not-a-valid-jwt' } },
      makeEnv({ ACCESS_TEAM_DOMAIN: 'myteam.cloudflareaccess.com', ACCESS_AUD: 'aud-1' }),
    );
    expect(resBad.status).toBe(403);
  });
});
