import { normalizeOrigin } from '../middleware/admin-auth-config.js';

export interface GoogleAuthEnv {
  GOOGLE_OAUTH_CLIENT_ID?: string;
  GOOGLE_OAUTH_CLIENT_SECRET?: string;
  GOOGLE_OAUTH_REDIRECT_URI?: string;
  GOOGLE_OWNER_EMAILS?: string;
  ACCESS_OWNER_EMAILS?: string;
  WORKER_URL?: string;
  WORKER_PUBLIC_URL?: string;
}

export interface GoogleAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export function googleAuthConfig(
  env: GoogleAuthEnv,
  requestOrigin?: string,
): GoogleAuthConfig | null {
  const clientId = env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;

  const explicit = env.GOOGLE_OAUTH_REDIRECT_URI?.trim();
  if (explicit) {
    try {
      const parsed = new URL(explicit);
      if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
        return null;
      }
      return { clientId, clientSecret, redirectUri: parsed.toString() };
    } catch {
      return null;
    }
  }

  const workerOrigin =
    normalizeOrigin(env.WORKER_URL) ??
    normalizeOrigin(env.WORKER_PUBLIC_URL) ??
    normalizeOrigin(requestOrigin);
  if (!workerOrigin) return null;

  return {
    clientId,
    clientSecret,
    redirectUri: `${workerOrigin}/auth/google/callback`,
  };
}

export function googleOwnerAllowed(env: GoogleAuthEnv, email: string): boolean {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  const raw = [env.GOOGLE_OWNER_EMAILS ?? '', env.ACCESS_OWNER_EMAILS ?? ''].join(',');
  return raw
    .split(',')
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean)
    .includes(normalized);
}

function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export function generatePkceVerifier(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function pkceChallengeS256(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return toBase64Url(new Uint8Array(digest));
}

export function buildGoogleAuthUrl(
  config: GoogleAuthConfig,
  state: string,
  codeChallenge: string,
): string {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('redirect_uri', config.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid email profile');
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('prompt', 'select_account');
  return url.toString();
}

export interface VerifiedGoogleUser {
  email: string;
  name: string;
  sub: string;
}

export async function exchangeGoogleCodeForUser(
  config: GoogleAuthConfig,
  code: string,
  codeVerifier: string,
  fetchImpl: typeof fetch = fetch,
): Promise<VerifiedGoogleUser | null> {
  const tokenRes = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
      grant_type: 'authorization_code',
      code_verifier: codeVerifier,
    }),
  });
  if (!tokenRes.ok) return null;

  const tokenData = (await tokenRes.json().catch(() => null)) as
    | { access_token?: string }
    | null;
  if (!tokenData?.access_token) return null;

  const userRes = await fetchImpl('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  if (!userRes.ok) return null;

  const profile = (await userRes.json().catch(() => null)) as
    | { email?: unknown; email_verified?: unknown; name?: unknown; sub?: unknown }
    | null;
  if (
    !profile ||
    typeof profile.email !== 'string' ||
    profile.email_verified !== true ||
    typeof profile.sub !== 'string' ||
    !profile.sub.trim()
  ) {
    return null;
  }

  const email = profile.email.trim().toLowerCase();
  if (!email || email.length > 320) return null;

  return {
    email,
    name: typeof profile.name === 'string' && profile.name.trim() ? profile.name.trim() : email,
    sub: profile.sub.trim(),
  };
}
