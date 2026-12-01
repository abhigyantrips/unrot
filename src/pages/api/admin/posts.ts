import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { AdminError, upsertPost, type UpsertPostInput } from '../../../lib/admin';
import { markdown } from '../../../lib/markdown';

export const POST: APIRoute = async ({ request }) => {
  try {
    const body = (await request.json()) as UpsertPostInput;
    const post = await upsertPost(env.DB, env.MEDIA, body);
    return Response.json({ post, notesHtml: markdown(post.notes) }, { status: 201 });
  } catch (error) {
    if (error instanceof AdminError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: 'Failed to save post.' }, { status: 400 });
  }
};
