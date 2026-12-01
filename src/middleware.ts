import { defineMiddleware } from 'astro:middleware';
import { env, waitUntil } from 'cloudflare:workers';
import { isApiKeyAuthorized, resolveAdminSession } from './lib/auth';

export const onRequest = defineMiddleware(async (context, next) => {
  const { request, url, locals } = context;
  locals.user = null;
  locals.session = null;
  locals.isAdmin = false;
  locals.authMethod = null;

  const isAdminApi = url.pathname.startsWith('/api/admin');

  if (isAdminApi) {
    if (await isApiKeyAuthorized(request, env.API_KEY)) {
      locals.isAdmin = true;
      locals.authMethod = 'api_key';
    } else {
      const data = await resolveAdminSession(request, env, {
        baseURL: url.origin,
        background: promise => waitUntil(promise),
      });
      if (data) {
        locals.user = data.user;
        locals.session = data.session;
        locals.isAdmin = true;
        locals.authMethod = 'session';
      }
    }

    if (!locals.isAdmin) {
      return Response.json(
        { error: 'Authentication required.' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    // Cookie-authenticated mutations require exact same-origin (Bearer API key requests are CSRF-safe and come from browser extensions).
    if (
      locals.authMethod === 'session' &&
      !['GET', 'HEAD', 'OPTIONS'].includes(request.method) &&
      request.headers.get('origin') !== url.origin
    ) {
      return Response.json(
        { error: 'Cross-site request forbidden.' },
        { status: 403, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const response = await next();
    response.headers.set('Cache-Control', 'no-store');
    return response;
  }

  // Only check Better Auth session on HTML pages when a session cookie is present (zero DB queries for public visitors).
  if (!url.pathname.startsWith('/media/') && !url.pathname.startsWith('/api/auth')) {
    const data = await resolveAdminSession(request, env, {
      baseURL: url.origin,
      background: promise => waitUntil(promise),
    });
    if (data) {
      locals.user = data.user;
      locals.session = data.session;
      locals.isAdmin = true;
      locals.authMethod = 'session';
    }
  }

  return next();
});
