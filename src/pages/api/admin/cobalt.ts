import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { AdminError, fetchCobalt } from '../../../lib/admin';

export const POST: APIRoute = async ({ request }) => {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const url = String(body.url ?? '');
    if (!/^https:\/\/(www\.)?instagram\.com\//.test(url)) {
      throw new AdminError('Expected an Instagram URL.');
    }
    const files = await fetchCobalt(env, url);
    return Response.json({ files });
  } catch (error) {
    if (error instanceof AdminError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: 'Cobalt lookup failed.' }, { status: 502 });
  }
};
