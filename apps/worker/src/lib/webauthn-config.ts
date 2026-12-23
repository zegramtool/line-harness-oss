import { hashApiKey } from '@line-crm/db';
import { parseAllowedOrigins } from '../middleware/admin-auth-config.js';

export interface WebAuthnEnv {
  ADMIN_ORIGIN?: string;
  ADMIN_PUBLIC_URL?: string;
  WEBAUTHN_RP_ID?: string;
  WEBAUTHN_ENABLED?: string;
}

export interface WebAuthnConfig {
  origin: string;
  rpId: string;
}

function parseHttpsOrigin(raw: string): URL | null {
  try {
    const url = new URL(raw.trim());
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    ) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

/**
 * Resolve WebAuthn origin and RP ID from ADMIN_ORIGIN (falling back to ADMIN_PUBLIC_URL).
 * When multiple origins are configured in ADMIN_ORIGIN, prefers the matching request Origin
 * if it is on the allowlist. Explicit WEBAUTHN_RP_ID must match the resolved hostname.
 */
export function webauthnConfig(
  env: WebAuthnEnv,
  requestOrigin?: string | null,
): WebAuthnConfig | null {
  if (env.WEBAUTHN_ENABLED === 'false') return null;

  const candidates = parseAllowedOrigins(env);
  if (candidates.length === 0 && env.ADMIN_PUBLIC_URL) {
    const fallback = parseHttpsOrigin(env.ADMIN_PUBLIC_URL);
    if (fallback) candidates.push(fallback.origin);
  }
  const httpsOrigins = candidates
    .map((c) => parseHttpsOrigin(c))
    .filter((u): u is URL => u !== null);

  if (httpsOrigins.length === 0) return null;

  let chosen = httpsOrigins[0];
  if (requestOrigin) {
    const normalizedReq = parseHttpsOrigin(requestOrigin);
    if (normalizedReq) {
      const matched = httpsOrigins.find((u) => u.origin === normalizedReq.origin);
      if (matched) chosen = matched;
    }
  }

  const rpId = env.WEBAUTHN_RP_ID?.trim() || chosen.hostname;
  if (rpId !== chosen.hostname) return null;

  return { origin: chosen.origin, rpId };
}

export const webauthnContext = (
  config: WebAuthnConfig,
  workerOrigin: string,
): Promise<string> => hashApiKey(JSON.stringify(['webauthn-v1', config, workerOrigin]));

export const encodeCredential = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');

export const decodeCredential = (value: string): Uint8Array<ArrayBuffer> => {
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
};
