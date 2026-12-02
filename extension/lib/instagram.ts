import type { ExtractedMedia, ExtractedPost } from './types';

type Json = Record<string, any>;

const IG_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function extractShortcodeFromUrl(url: string): string | null {
  const match = /\/(?:p|reel|reels)\/([A-Za-z0-9_-]+)/.exec(url);
  return match?.[1] ?? null;
}

export function shortcodeToMediaId(shortcode: string): string | null {
  if (!shortcode || shortcode.length > 14) return null;
  let id = 0n;
  for (const ch of shortcode) {
    const idx = IG_ALPHABET.indexOf(ch);
    if (idx < 0) return null;
    id = id * 64n + BigInt(idx);
  }
  return id.toString();
}

function pickBestImageUrl(child: Json): string {
  const candidates = child.image_versions2?.candidates;
  if (Array.isArray(candidates) && candidates.length) {
    const sorted = [...candidates]
      .filter((c: Json) => typeof c?.url === 'string' && c.url)
      .sort((a: Json, b: Json) => Number(b.width ?? 0) * Number(b.height ?? 0) - Number(a.width ?? 0) * Number(a.height ?? 0));
    if (sorted[0]?.url) return String(sorted[0].url);
  }
  if (typeof child.display_url === 'string' && child.display_url) return child.display_url;
  const resources = child.display_resources;
  if (Array.isArray(resources) && resources.length) {
    const best = resources.at(-1)?.src;
    if (typeof best === 'string' && best) return best;
  }
  return '';
}

function pickBestVideoUrl(child: Json): string {
  const versions = child.video_versions;
  if (Array.isArray(versions) && versions.length) {
    const sorted = [...versions]
      .filter((v: Json) => typeof v?.url === 'string' && v.url)
      .sort((a: Json, b: Json) => Number(b.width ?? 0) * Number(b.height ?? 0) - Number(a.width ?? 0) * Number(a.height ?? 0));
    if (sorted[0]?.url) return String(sorted[0].url);
  }
  if (typeof child.video_url === 'string' && child.video_url) return child.video_url;
  return '';
}

export function normalizeMedia(node: Json): ExtractedPost | null {
  const code = node.code ?? node.shortcode;
  const identity = node.pk ?? node.id;
  if (!code || !identity || !/^[\w-]+$/.test(String(identity)) || !/^[\w-]+$/.test(String(code))) return null;
  const children = node.carousel_media ?? node.edge_sidecar_to_children?.edges?.map((e: Json) => e.node) ?? [node];
  if (!Array.isArray(children) || !children.length) return null;
  const media: ExtractedMedia[] = children.map((child: Json) => {
    const video = pickBestVideoUrl(child);
    const image = pickBestImageUrl(child);
    const isVideo = Boolean(video || child.is_video || child.media_type === 2);
    return {
      url: isVideo ? video : image,
      type: isVideo ? 'video' : 'image',
      width: Number(child.original_width ?? child.dimensions?.width ?? 0),
      height: Number(child.original_height ?? child.dimensions?.height ?? 0),
    };
  });
  const caption =
    typeof node.caption === 'string'
      ? node.caption
      : node.caption?.text ?? node.edge_media_to_caption?.edges?.[0]?.node?.text ?? null;
  const date = node.taken_at ?? node.taken_at_timestamp;
  return {
    id: String(identity).split('_')[0]!,
    shortcode: String(code),
    source_url: `https://www.instagram.com/p/${code}/`,
    creator: node.user?.username ?? node.owner?.username ?? '',
    caption,
    source_date: date ? new Date(Number(date) * 1000).toISOString() : null,
    media,
    expected_count: Number(node.carousel_media_count ?? children.length),
  };
}

function discoveryScore(post: ExtractedPost): number {
  const usable = post.media.filter(m => Boolean(m.url)).length;
  const complete = post.media.length > 0 && usable === post.media.length && usable >= post.expected_count ? 100 : 0;
  return complete + usable * 10 + (post.creator ? 3 : 0) + (post.caption ? 2 : 0) + (post.source_date ? 1 : 0);
}

export function extractDiscoveries(payload: unknown): ExtractedPost[] {
  const found = new Map<string, ExtractedPost>();
  const walk = (value: unknown) => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    const node = value as Json;
    const item = normalizeMedia(node);
    if (item && item.media.some(m => Boolean(m.url))) {
      const prev = found.get(item.shortcode);
      if (!prev || discoveryScore(item) > discoveryScore(prev)) {
        found.set(item.shortcode, item);
      }
      if (discoveryScore(item) >= 100) return;
    }
    Object.values(node).forEach(walk);
  };
  walk(payload);
  return [...found.values()];
}

function getCsrfToken(): string {
  return (
    document.cookie
      .split('; ')
      .find(cookie => cookie.startsWith('csrftoken='))
      ?.slice('csrftoken='.length) ?? ''
  );
}

function isCompletePost(post: ExtractedPost | undefined): post is ExtractedPost {
  return Boolean(post && post.media.length > 0 && post.media.every(m => Boolean(m.url)));
}

function pickBestSrcFromImg(img: HTMLImageElement): string {
  const srcset = img.getAttribute('srcset');
  if (srcset) {
    let bestUrl = '';
    let bestWidth = -1;
    for (const part of srcset.split(',')) {
      const tokens = part.trim().split(/\s+/);
      const url = tokens[0];
      const descriptor = tokens[1] ?? '';
      const width = descriptor.endsWith('w') ? Number.parseInt(descriptor, 10) : 0;
      if (url && width >= bestWidth) {
        bestWidth = width;
        bestUrl = url;
      }
    }
    if (bestUrl) return bestUrl;
  }
  return img.currentSrc || img.src || '';
}

function extractFromVisibleDom(shortcode: string, fallbackId: string): ExtractedPost {
  const scope =
    document.querySelector('div[role="dialog"] article') ??
    document.querySelector('div[role="dialog"]') ??
    document.querySelector('article') ??
    document.querySelector('main') ??
    document.body;

  const creatorLink = scope.querySelector<HTMLAnchorElement>('header a[href^="/"][role="link"], header a[href^="/"]');
  const creatorMatch = /^\/([A-Za-z0-9._]+)\/?$/.exec(creatorLink?.getAttribute('href') ?? '');
  const timeEl = scope.querySelector<HTMLTimeElement>('time[datetime]');

  // Collect high-resolution post images rendered in the active post container (skip avatars/icons).
  const media: ExtractedMedia[] = [];
  const seenUrls = new Set<string>();
  for (const img of scope.querySelectorAll<HTMLImageElement>('img')) {
    if (img.closest('header')) continue;
    const rect = img.getBoundingClientRect();
    const w = img.naturalWidth || Math.round(rect.width);
    const h = img.naturalHeight || Math.round(rect.height);
    if (w < 160 || h < 160) continue;
    const url = pickBestSrcFromImg(img);
    if (!url || !/^https:\/\/[^/]*(cdninstagram\.com|fbcdn\.net)\//.test(url)) continue;
    if (seenUrls.has(url)) continue;
    seenUrls.add(url);
    media.push({ url, type: 'image', width: w, height: h });
  }

  return {
    id: fallbackId,
    shortcode,
    source_url: `https://www.instagram.com/p/${shortcode}/`,
    creator: creatorMatch?.[1] ?? '',
    caption: null,
    source_date: timeEl?.getAttribute('datetime') ?? null,
    media,
    expected_count: media.length,
  };
}

/**
 * In Firefox MV2 content scripts, bare `fetch()` executes in the extension's origin
 * (breaking relative URLs, Origin/Referer, and same-site cookies). `content.fetch()`
 * executes in the page's origin, and `cloneInto()` avoids Xray CCW errors on `init`.
 */
async function pageFetch(url: string, init?: RequestInit): Promise<Response> {
  const g = globalThis as unknown as {
    content?: { fetch?: typeof fetch };
    cloneInto?: <T>(obj: T, targetScope: object) => T;
  };
  const useContentFetch = typeof g.content?.fetch === 'function';
  const fetchFn = useContentFetch ? g.content!.fetch!.bind(g.content) : fetch;
  const options =
    init && useContentFetch && typeof g.cloneInto === 'function' ? g.cloneInto(init, window) : init;
  return fetchFn(url, options);
}

/**
 * Runs in the instagram.com content script context (same-origin, logged-in session)
 * to extract full post metadata and progressive media URLs for a shortcode.
 */
export async function fetchInstagramPost(shortcode: string): Promise<ExtractedPost> {
  const csrf = getCsrfToken();
  const origin = location.origin;
  const headers: Record<string, string> = {
    'X-CSRFToken': csrf,
    'X-IG-App-ID': '936619743392459',
    'X-Requested-With': 'XMLHttpRequest',
  };

  let best: ExtractedPost | undefined;
  const consider = (candidate: ExtractedPost | undefined) => {
    if (!candidate) return;
    if (!best || discoveryScore(candidate) > discoveryScore(best)) best = candidate;
  };

  // 1. Direct REST media info endpoint via deterministic shortcode -> media_id conversion.
  const mediaId = shortcodeToMediaId(shortcode);
  if (mediaId) {
    try {
      const response = await pageFetch(`${origin}/api/v1/media/${encodeURIComponent(mediaId)}/info/`, {
        credentials: 'include',
        headers,
      });
      if (response.ok) {
        const json = JSON.parse(await response.text()) as unknown;
        consider(extractDiscoveries(json).find(p => p.shortcode === shortcode || p.id === mediaId));
        if (isCompletePost(best)) return best;
      }
    } catch {
      // Fall through to embedded hydration / SSR fetch
    }
  }

  // 2. Embedded hydration JSON already on the current page.
  for (const script of document.querySelectorAll('script[type="application/json"]')) {
    try {
      const parsed = JSON.parse(script.textContent ?? '');
      consider(extractDiscoveries(parsed).find(p => p.shortcode === shortcode));
      if (isCompletePost(best)) return best;
    } catch {
      // ignore non-matching blocks
    }
  }

  // 3. Same-origin SSR HTML fetch for the specific post/reel (works reliably even after SPA navigation).
  for (const route of ['p', 'reel'] as const) {
    try {
      const response = await pageFetch(`${origin}/${route}/${encodeURIComponent(shortcode)}/`, {
        credentials: 'include',
        headers: { Accept: 'text/html' },
      });
      if (response.ok) {
        const html = await response.text();
        const doc = new DOMParser().parseFromString(html, 'text/html');
        for (const script of doc.querySelectorAll('script[type="application/json"]')) {
          try {
            const parsed = JSON.parse(script.textContent ?? '');
            consider(extractDiscoveries(parsed).find(p => p.shortcode === shortcode));
            if (isCompletePost(best)) return best;
          } catch {
            // ignore non-matching blocks
          }
        }
      }
    } catch {
      // Fall through
    }
  }

  // 4. Legacy same-origin JSON endpoint fallback (?__a=1&__d=dis).
  try {
    const response = await pageFetch(`${origin}/p/${encodeURIComponent(shortcode)}/?__a=1&__d=dis`, {
      credentials: 'include',
      headers,
    });
    if (response.ok) {
      const json = JSON.parse(await response.text()) as unknown;
      consider(extractDiscoveries(json).find(p => p.shortcode === shortcode));
      if (isCompletePost(best)) return best;
    }
  } catch {
    // Fall through
  }

  // 5. Visible DOM fallback (captures high-res images directly from open single-image posts).
  const fromDom = extractFromVisibleDom(shortcode, best?.id ?? mediaId ?? shortcode);
  if (best && !best.media.length && fromDom.media.length) {
    return {
      ...best,
      media: fromDom.media,
      expected_count: fromDom.media.length,
      creator: best.creator || fromDom.creator,
      source_date: best.source_date ?? fromDom.source_date,
    };
  }
  consider(fromDom);
  return best!;
}
