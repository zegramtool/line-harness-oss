import { Hono } from 'hono';
import {
  consumeOAuthState,
  createOAuthState,
  getStaffById,
  getStaffByNormalizedEmail,
  purgeExpiredAdminSessions,
  staffCredentialFingerprint,
} from '@line-crm/db';
import type { Env } from '../index.js';
import {
  accessConfig,
  accessOwnerAllowed,
  verifyAccessJwt,
} from '../lib/access-jwt.js';
import {
  buildGoogleAuthUrl,
  exchangeGoogleCodeForUser,
  generatePkceVerifier,
  googleAuthConfig,
  googleOwnerAllowed,
  pkceChallengeS256,
} from '../lib/google-auth.js';
import { webauthnConfig } from '../lib/webauthn-config.js';
import {
  normalizeOrigin,
  resolveAdminAuthConfig,
} from '../middleware/admin-auth-config.js';
import {
  accessCredentialFingerprint,
  csrfCookie,
  googleCredentialFingerprint,
  issueOpaqueAdminSession,
  publicStaffProfile,
} from '../middleware/auth.js';
import { publicBurstLimit } from '../middleware/rate-limit.js';

export const adminAccess = new Hono<Env>();

function resolveTargetAdminOrigin(env: Env['Bindings'], requestedOrigin?: string | null): string | null {
  const authConfig = resolveAdminAuthConfig(env);
  const allowed = authConfig.allowedOrigins;
  if (requestedOrigin) {
    const normalized = normalizeOrigin(requestedOrigin);
    if (normalized && allowed.includes(normalized)) {
      return normalized;
    }
  }
  if (allowed.length > 0) return allowed[0];
  return normalizeOrigin(env.ADMIN_PUBLIC_URL);
}

function sanitizeNextPath(next: string | undefined | null): string {
  if (!next || !next.startsWith('/') || next.startsWith('//')) return '/chats';
  try {
    const candidate = new URL(next, 'https://example.invalid');
    if (candidate.origin !== 'https://example.invalid') return '/chats';
    return `${candidate.pathname}${candidate.search}${candidate.hash}`;
  } catch {
    return '/chats';
  }
}

function buildLoginErrorRedirect(adminOrigin: string, code: string): string {
  const target = new URL('/login', adminOrigin);
  target.searchParams.set('auth_error', code);
  return target.toString();
}

/**
 * GET /api/auth/methods — public discovery of enabled login methods.
 */
adminAccess.get('/api/auth/methods', (c) => {
  const requestOrigin = new URL(c.req.url).origin;
  const googleEnabled = Boolean(googleAuthConfig(c.env, requestOrigin));
  const passkeyEnabled = Boolean(webauthnConfig(c.env, c.req.header('Origin')));
  const accessEnabled = Boolean(accessConfig(c.env));

  c.header('Cache-Control', 'no-store');
  return c.json({
    google: {
      enabled: googleEnabled,
      ...(googleEnabled ? { loginUrl: '/auth/google/login' } : {}),
    },
    passkey: { enabled: passkeyEnabled },
    access: {
      enabled: accessEnabled,
      ...(accessEnabled ? { loginUrl: '/auth/access/login' } : {}),
    },
    apiKey: true,
  });
});

// ---------------------------------------------------------------------------
// Direct Google OAuth 2.0 + PKCE login
// ---------------------------------------------------------------------------

adminAccess.get('/auth/google/login', async (c) => {
  const requestOrigin = new URL(c.req.url).origin;
  const config = googleAuthConfig(c.env, requestOrigin);
  if (!config) return c.json({ success: false, error: 'Not found' }, 404);

  const adminOrigin = resolveTargetAdminOrigin(c.env, c.req.query('origin'));
  if (!adminOrigin) {
    return c.json(
      { success: false, error: 'ADMIN_ORIGIN が設定されていないため Google ログインを開始できません' },
      503,
    );
  }

  const next = sanitizeNextPath(c.req.query('next'));
  const remember = c.req.query('remember') !== '0';

  const codeVerifier = generatePkceVerifier();
  const codeChallenge = await pkceChallengeS256(codeVerifier);
  const state = await createOAuthState(
    c.env.DB,
    'google_state',
    { codeVerifier, adminOrigin, next, remember },
    600,
  );

  c.header('Cache-Control', 'no-store');
  c.header('Referrer-Policy', 'no-referrer');
  return c.redirect(buildGoogleAuthUrl(config, state, codeChallenge), 302);
});

adminAccess.get('/auth/google/callback', async (c) => {
  const requestOrigin = new URL(c.req.url).origin;
  const config = googleAuthConfig(c.env, requestOrigin);
  if (!config) return c.json({ success: false, error: 'Not found' }, 404);

  c.header('Cache-Control', 'no-store');
  c.header('Referrer-Policy', 'no-referrer');

  const rawState = c.req.query('state') ?? '';
  const statePayload = rawState
    ? await consumeOAuthState<{
        codeVerifier: string;
        adminOrigin: string;
        next: string;
        remember?: boolean;
      }>(c.env.DB, 'google_state', rawState)
    : null;

  const fallbackOrigin = statePayload?.adminOrigin ?? resolveTargetAdminOrigin(c.env);
  if (!statePayload) {
    if (fallbackOrigin) {
      return c.redirect(buildLoginErrorRedirect(fallbackOrigin, 'oauth_state_invalid'), 302);
    }
    return c.json({ success: false, error: 'Invalid or expired OAuth state' }, 400);
  }

  const oauthError = c.req.query('error');
  const code = c.req.query('code') ?? '';
  if (oauthError || !code) {
    return c.redirect(
      buildLoginErrorRedirect(statePayload.adminOrigin, oauthError ? 'google_cancelled' : 'google_code_missing'),
      302,
    );
  }

  const googleUser = await exchangeGoogleCodeForUser(config, code, statePayload.codeVerifier);
  if (!googleUser) {
    return c.redirect(buildLoginErrorRedirect(statePayload.adminOrigin, 'google_verify_failed'), 302);
  }

  const matches = await getStaffByNormalizedEmail(c.env.DB, googleUser.email);
  let staff: { id: string; name: string; role: 'owner' | 'admin' | 'staff' };
  let fingerprint: string;

  if (matches.length > 0) {
    const member = matches[0];
    if (
      matches.length !== 1 ||
      member.is_active !== 1 ||
      !['owner', 'admin', 'staff'].includes(member.role)
    ) {
      return c.redirect(buildLoginErrorRedirect(statePayload.adminOrigin, 'staff_unavailable'), 302);
    }
    const staffFp = await staffCredentialFingerprint(member);
    if (!staffFp) {
      return c.redirect(buildLoginErrorRedirect(statePayload.adminOrigin, 'staff_unavailable'), 302);
    }
    staff = { id: member.id, name: member.name, role: member.role };
    fingerprint = await googleCredentialFingerprint(googleUser.email, staffFp);
  } else if (googleOwnerAllowed(c.env, googleUser.email)) {
    staff = { id: 'env-owner', name: 'Owner', role: 'owner' };
    fingerprint = await googleCredentialFingerprint(googleUser.email);
  } else {
    return c.redirect(buildLoginErrorRedirect(statePayload.adminOrigin, 'email_not_registered'), 302);
  }

  // Issue a short-lived one-time exchange code placed in the URL fragment (#)
  // so it is never sent to external servers or Referer logs, and works equally
  // well on desktop (HttpOnly cookie) and mobile Safari (Bearer session token).
  const exchangeCode = await createOAuthState(
    c.env.DB,
    'google_exchange',
    {
      staffId: staff.id,
      email: googleUser.email,
      fingerprint,
      next: statePayload.next,
    },
    120,
  );

  const hashParams = new URLSearchParams({
    google_code: exchangeCode,
    next: statePayload.next,
    remember: statePayload.remember === false ? '0' : '1',
  });
  const redirectUrl = new URL('/login', statePayload.adminOrigin);
  redirectUrl.hash = hashParams.toString();

  return c.redirect(redirectUrl.toString(), 302);
});

adminAccess.post(
  '/api/auth/google/exchange',
  publicBurstLimit('google-exchange', 20),
  async (c) => {
    const config = resolveAdminAuthConfig(c.env, { requestOrigin: new URL(c.req.url).origin });
    if (config.misconfigured) {
      return c.json({ success: false, error: config.misconfigured }, 500);
    }

    const body = await c.req
      .json<{ code?: string; preferBearer?: boolean }>()
      .catch(() => ({}) as { code?: string; preferBearer?: boolean });
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    if (!code) {
      return c.json({ success: false, error: 'ログインコードが無効です' }, 400);
    }

    const payload = await consumeOAuthState<{
      staffId: string;
      email: string;
      fingerprint: string;
      next?: string;
    }>(c.env.DB, 'google_exchange', code);
    if (!payload) {
      return c.json({ success: false, error: 'ログインリンクの有効期限が切れました。もう一度お試しください。' }, 401);
    }

    // Re-verify staff / owner allowlist at exchange time
    let staff: { id: string; name: string; role: 'owner' | 'admin' | 'staff' };
    let fingerprint: string;
    if (payload.staffId === 'env-owner') {
      if (!c.env.API_KEY || !googleOwnerAllowed(c.env, payload.email)) {
        return c.json({ success: false, error: 'オーナー権限を確認できませんでした' }, 403);
      }
      const shadowed = await getStaffByNormalizedEmail(c.env.DB, payload.email);
      if (shadowed.length > 0) {
        return c.json({ success: false, error: 'スタッフ情報が更新されました。再度ログインしてください。' }, 403);
      }
      staff = { id: 'env-owner', name: 'Owner', role: 'owner' };
      fingerprint = await googleCredentialFingerprint(payload.email);
    } else {
      const member = await getStaffById(c.env.DB, payload.staffId);
      if (
        !member ||
        member.is_active !== 1 ||
        (member.email?.trim().toLowerCase() ?? '') !== payload.email
      ) {
        return c.json({ success: false, error: 'スタッフアカウントが無効です' }, 403);
      }
      const staffFp = await staffCredentialFingerprint(member);
      if (!staffFp) {
        return c.json({ success: false, error: 'スタッフ資格情報を確認できませんでした' }, 403);
      }
      staff = { id: member.id, name: member.name, role: member.role };
      fingerprint = await googleCredentialFingerprint(payload.email, staffFp);
    }

    if (fingerprint !== payload.fingerprint) {
      return c.json({ success: false, error: 'アカウント状態が変更されました。再度ログインしてください。' }, 403);
    }

    await purgeExpiredAdminSessions(c.env.DB);
    const issued = await issueOpaqueAdminSession(c, staff, fingerprint, 'google', {
      subject: payload.email,
    });
    const csrfToken = crypto.randomUUID();
    c.header('Set-Cookie', csrfCookie(csrfToken, config.sameSite), { append: true });
    c.header('Cache-Control', 'no-store');

    return c.json({
      success: true,
      data: publicStaffProfile(issued.staff),
      csrfToken,
      ...(body.preferBearer ? { sessionToken: issued.sessionToken } : {}),
    });
  },
);

// ---------------------------------------------------------------------------
// Cloudflare Access identity login (upstream compatible)
// ---------------------------------------------------------------------------

adminAccess.get('/auth/access/login', async (c) => {
  if (!accessConfig(c.env)) return c.json({ success: false, error: 'Not found' }, 404);
  c.header('Cache-Control', 'no-store');
  c.header('Referrer-Policy', 'no-referrer');

  const identity = await verifyAccessJwt(
    c.req.header('Cf-Access-Jwt-Assertion'),
    c.env,
  );
  if (!identity) {
    return c.json({ success: false, error: 'Access identity could not be verified' }, 403);
  }

  const matches = await getStaffByNormalizedEmail(c.env.DB, identity.email);
  let staff: { id: string; name: string; role: 'owner' | 'admin' | 'staff' };
  let fingerprint: string;

  if (matches.length > 0) {
    const member = matches[0];
    if (
      matches.length !== 1 ||
      member.is_active !== 1 ||
      !['owner', 'admin', 'staff'].includes(member.role)
    ) {
      return c.json({ success: false, error: 'Staff identity is disabled or ambiguous' }, 403);
    }
    const currentFingerprint = await staffCredentialFingerprint(member);
    if (!currentFingerprint) {
      return c.json({ success: false, error: 'Staff credential unavailable' }, 403);
    }
    staff = { id: member.id, name: member.name, role: member.role };
    fingerprint = await accessCredentialFingerprint(c.env, identity.email, currentFingerprint);
  } else {
    if (!accessOwnerAllowed(c.env, identity.email)) {
      return c.json(
        {
          success: false,
          error:
            'このメールアドレスはスタッフとして登録されていません。管理者に追加を依頼してください。',
        },
        403,
      );
    }
    staff = { id: 'env-owner', name: 'Owner', role: 'owner' };
    fingerprint = await accessCredentialFingerprint(c.env, identity.email);
  }

  const config = resolveAdminAuthConfig(c.env, {
    requestOrigin: new URL(c.req.url).origin,
  });
  if (config.misconfigured || config.allowedOrigins.length === 0) {
    return c.json(
      { success: false, error: 'Admin origin must be configured unambiguously' },
      503,
    );
  }

  const target = new URL(sanitizeNextPath(c.req.query('next')), config.allowedOrigins[0]);
  await issueOpaqueAdminSession(c, staff, fingerprint, 'access', {
    subject: identity.email,
    maxTtl: identity.exp - Math.floor(Date.now() / 1000),
  });
  c.header('Set-Cookie', csrfCookie(crypto.randomUUID(), config.sameSite), {
    append: true,
  });
  return c.redirect(target.toString(), 302);
});
