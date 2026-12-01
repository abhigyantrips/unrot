import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { listSaved } from '../../../lib/admin';

export const GET: APIRoute = async () => {
  try {
    return Response.json(await listSaved(env.DB));
  } catch {
    return Response.json({ error: 'Failed to load saved posts.' }, { status: 500 });
  }
};
