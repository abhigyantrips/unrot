import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { AdminError, uploadMedia } from '../../../lib/admin';

export const POST: APIRoute = async ({ request }) => {
  try {
    const contentType = request.headers.get('content-type') ?? '';
    const bytes = await request.arrayBuffer();
    const result = await uploadMedia(env.MEDIA, bytes, contentType);
    return Response.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof AdminError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: 'Media upload failed.' }, { status: 400 });
  }
};
