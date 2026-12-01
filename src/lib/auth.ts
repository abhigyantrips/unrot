import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import type { Bindings } from './types';

export function parseAllowlist(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map(value => value.trim().toLowerCase())
    .filter(Boolean);
}

export function isAllowedAdmin(email: string | null | undefined, allowlist?: string): boolean {
  if (!email) return false;
  const allowed = parseAllowlist(allowlist);
  return allowed.length > 0 && allowed.includes(email.trim().toLowerCase());
}

export function hasSessionCookie(request: Request): boolean {
  const cookie = request.headers.get('cookie') ?? '';
  return /(?:^|;\s*)(?:__Secure-)?better-auth\.session_token=/.test(cookie);
}

async function sha256(text: string): Promise<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}

export async function isApiKeyAuthorized(request: Request, expected?: string): Promise<boolean> {
  if (!expected || expected.length < 8) return false;
  const header = request.headers.get('authorization');
  if (!header || !header.startsWith('Bearer ')) return false;
  const provided = header.slice('Bearer '.length).trim();
  if (!provided) return false;
  const [a, b] = await Promise.all([sha256(provided), sha256(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

export interface AuthFactoryOptions {
  baseURL?: string;
  background?: (promise: Promise<unknown>) => void;
}

export function createAuth(cfEnv: Bindings, options: AuthFactoryOptions = {}) {
  const baseURL = cfEnv.BETTER_AUTH_URL || options.baseURL || 'http://127.0.0.1:4321';
  const secret = cfEnv.BETTER_AUTH_SECRET || 'dev-only-insecure-secret-change-me-in-production';
  const googleEnabled = Boolean(cfEnv.GOOGLE_CLIENT_ID && cfEnv.GOOGLE_CLIENT_SECRET);

  return betterAuth({
    // Better Auth 1.5+ natively accepts Cloudflare D1 bindings.
    database: cfEnv.DB as unknown as Parameters<typeof betterAuth>[0]['database'],
    secret,
    baseURL,
    trustedOrigins: [baseURL],
    socialProviders: googleEnabled
      ? {
          google: {
            clientId: cfEnv.GOOGLE_CLIENT_ID!,
            clientSecret: cfEnv.GOOGLE_CLIENT_SECRET!,
          },
        }
      : {},
    databaseHooks: {
      user: {
        create: {
          before: async user => {
            if (!isAllowedAdmin(user.email, cfEnv.ADMIN_EMAIL)) {
              throw new APIError('FORBIDDEN', {
                message: 'This Google account is not authorized to access Unrot.',
              });
            }
            return { data: user };
          },
        },
      },
    },
    advanced: {
      ipAddress: {
        ipAddressHeaders: ['cf-connecting-ip'],
      },
      ...(options.background
        ? {
            backgroundTasks: {
              handler: options.background,
            },
          }
        : {}),
    },
  });
}

export async function resolveAdminSession(
  request: Request,
  cfEnv: Bindings,
  options: AuthFactoryOptions = {},
) {
  if (!hasSessionCookie(request)) return null;
  const auth = createAuth(cfEnv, options);
  const data = await auth.api.getSession({ headers: request.headers });
  if (!data?.user || !data?.session) return null;
  if (!isAllowedAdmin(data.user.email, cfEnv.ADMIN_EMAIL)) return null;
  return data;
}
