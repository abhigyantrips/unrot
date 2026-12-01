import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { AdminError, createTag, listAllTags } from '../../../lib/admin';

export const GET: APIRoute = async () => {
  try {
    return Response.json({ tags: await listAllTags(env.DB) });
  } catch {
    return Response.json({ error: 'Failed to load tags.' }, { status: 500 });
  }
};

export const POST: APIRoute = async ({ request }) => {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const tag = await createTag(env.DB, String(body.name ?? ''), String(body.color ?? ''));
    return Response.json({ tag }, { status: 201 });
  } catch (error) {
    if (error instanceof AdminError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: 'Failed to create tag.' }, { status: 400 });
  }
};
