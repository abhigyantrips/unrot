/// <reference types="astro/client" />
// Import binding types without merging Worker DOM declarations into browser DOM types.
type D1Database = import('@cloudflare/workers-types').D1Database;
type D1PreparedStatement = import('@cloudflare/workers-types').D1PreparedStatement;
type R2Bucket = import('@cloudflare/workers-types').R2Bucket;
type Fetcher = import('@cloudflare/workers-types').Fetcher;

interface AppSecrets {
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  ADMIN_EMAIL?: string;
  API_KEY?: string;
  COBALT_URL?: string;
  COBALT_API_KEY?: string;
}

declare module 'cloudflare:workers' {
  export const env: Env & AppSecrets;
  export function waitUntil(promise: Promise<unknown>): void;
}

declare namespace App {
  interface Locals {
    user: { id: string; email: string; name: string; image?: string | null } | null;
    session: { id: string; userId: string; expiresAt: Date } | null;
    isAdmin: boolean;
    authMethod: 'session' | 'api_key' | null;
  }
}
