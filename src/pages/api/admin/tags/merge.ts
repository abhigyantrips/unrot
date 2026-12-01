import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { AdminError, mergeTags } from '../../../../lib/admin';

export const POST: APIRoute = async ({ request }) => {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    await mergeTags(env.DB, String(body.from ?? ''), String(body.into ?? ''));
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof AdminError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: 'Failed to merge tags.' }, { status: 400 });
  }
};
