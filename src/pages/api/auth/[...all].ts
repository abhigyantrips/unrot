import type { APIRoute } from 'astro';
import { env, waitUntil } from 'cloudflare:workers';
import { createAuth } from '../../../lib/auth';

export const ALL: APIRoute = async ({ request, url }) => {
  const auth = createAuth(env, {
    baseURL: url.origin,
    background: promise => waitUntil(promise),
  });
  return auth.handler(request);
};
