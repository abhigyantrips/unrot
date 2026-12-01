import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { AdminError, updateTag } from '../../../../lib/admin';

export const PATCH: APIRoute = async ({ params, request }) => {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const tag = await updateTag(env.DB, params.id ?? '', String(body.name ?? ''), String(body.color ?? ''));
    return Response.json({ tag });
  } catch (error) {
    if (error instanceof AdminError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: 'Failed to update tag.' }, { status: 400 });
  }
};
