import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { AdminError, softDeletePost, updatePost } from '../../../../lib/admin';
import { markdown } from '../../../../lib/markdown';

export const PATCH: APIRoute = async ({ params, request }) => {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const notes = typeof body.notes === 'string' ? body.notes : '';
    const tags = Array.isArray(body.tags) ? body.tags.map(String) : [];
    const post = await updatePost(env.DB, params.id ?? '', { notes, tags });
    return Response.json({ post, notesHtml: markdown(post.notes) });
  } catch (error) {
    if (error instanceof AdminError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: 'Failed to update post.' }, { status: 400 });
  }
};

export const DELETE: APIRoute = async ({ params }) => {
  try {
    await softDeletePost(env.DB, params.id ?? '');
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof AdminError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: 'Failed to delete post.' }, { status: 400 });
  }
};
