import { COLORS, type Asset, type Bindings, type Post, type Tag, type TagColor } from './types';
import { getPost } from './public';

export class AdminError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

const VALID_KEY = /^objects\/[a-f0-9]{64}\.(jpg|jpeg|png|webp|avif|mp4|mov|webm)$/;
const MIME_TO_EXT: Record<string, { ext: string; mime: string }> = {
  'image/jpeg': { ext: 'jpg', mime: 'image/jpeg' },
  'image/jpg': { ext: 'jpg', mime: 'image/jpeg' },
  'image/png': { ext: 'png', mime: 'image/png' },
  'image/webp': { ext: 'webp', mime: 'image/webp' },
  'image/avif': { ext: 'avif', mime: 'image/avif' },
  'video/mp4': { ext: 'mp4', mime: 'video/mp4' },
  'video/quicktime': { ext: 'mov', mime: 'video/quicktime' },
  'video/webm': { ext: 'webm', mime: 'video/webm' },
};

export function extractShortcode(url: string): string | null {
  const match = /\/(?:p|reel|reels)\/([A-Za-z0-9_-]+)/.exec(url);
  return match?.[1] ?? null;
}

export async function listAllTags(db: D1Database): Promise<Tag[]> {
  const { results } = await db
    .prepare('SELECT id, name, color FROM live_tags ORDER BY name COLLATE NOCASE')
    .all<Tag>();
  return results;
}

function validateTagInput(name: string, color: string): { name: string; color: TagColor } {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 60) {
    throw new AdminError('Tag name must be 1–60 characters.');
  }
  if (!COLORS.includes(color as TagColor)) {
    throw new AdminError('Choose a valid palette color.');
  }
  return { name: trimmed, color: color as TagColor };
}

export async function createTag(db: D1Database, rawName: string, rawColor: string): Promise<Tag> {
  const { name, color } = validateTagInput(rawName, rawColor);
  const existing = await db
    .prepare('SELECT id, name, color FROM live_tags WHERE LOWER(name) = LOWER(?) LIMIT 1')
    .bind(name)
    .first<Tag>();
  if (existing) throw new AdminError(`Tag "${existing.name}" already exists.`, 409);
  const id = crypto.randomUUID();
  await db.prepare('INSERT INTO live_tags(id, name, color) VALUES(?, ?, ?)').bind(id, name, color).run();
  return { id, name, color };
}

export async function updateTag(db: D1Database, id: string, rawName: string, rawColor: string): Promise<Tag> {
  const { name, color } = validateTagInput(rawName, rawColor);
  const current = await db.prepare('SELECT id FROM live_tags WHERE id = ?').bind(id).first();
  if (!current) throw new AdminError('Tag not found.', 404);
  const clash = await db
    .prepare('SELECT id, name FROM live_tags WHERE LOWER(name) = LOWER(?) AND id != ? LIMIT 1')
    .bind(name, id)
    .first<{ id: string; name: string }>();
  if (clash) throw new AdminError(`Tag "${clash.name}" already exists.`, 409);
  await db.prepare('UPDATE live_tags SET name = ?, color = ? WHERE id = ?').bind(name, color, id).run();
  return { id, name, color };
}

export async function mergeTags(db: D1Database, fromId: string, intoId: string): Promise<void> {
  if (!fromId || !intoId || fromId === intoId) {
    throw new AdminError('Choose two different existing tags.');
  }
  const { results } = await db
    .prepare('SELECT id FROM live_tags WHERE id IN (?, ?)')
    .bind(fromId, intoId)
    .all<{ id: string }>();
  if (results.length !== 2) throw new AdminError('Choose two different existing tags.', 404);
  await db.batch([
    db
      .prepare('INSERT OR IGNORE INTO live_post_tags(post_id, tag_id) SELECT post_id, ? FROM live_post_tags WHERE tag_id = ?')
      .bind(intoId, fromId),
    db.prepare('DELETE FROM live_post_tags WHERE tag_id = ?').bind(fromId),
    db.prepare('DELETE FROM live_tags WHERE id = ?').bind(fromId),
  ]);
}

export interface SavedSummary {
  id: string;
  shortcode: string;
  source_url: string;
  notes: string;
  tags: string[];
}

export async function listSaved(db: D1Database): Promise<{ shortcodes: string[]; posts: SavedSummary[] }> {
  const [rows, tagRows] = await db.batch([
    db.prepare('SELECT id, source_url, notes FROM live_posts WHERE visible = 1 ORDER BY published_at DESC, id DESC'),
    db.prepare(
      'SELECT pt.post_id, pt.tag_id FROM live_post_tags pt JOIN live_posts p ON p.id = pt.post_id WHERE p.visible = 1',
    ),
  ]);
  const tagsByPost = new Map<string, string[]>();
  for (const row of tagRows.results as unknown as { post_id: string; tag_id: string }[]) {
    const list = tagsByPost.get(row.post_id) ?? [];
    list.push(row.tag_id);
    tagsByPost.set(row.post_id, list);
  }
  const posts: SavedSummary[] = [];
  const shortcodes = new Set<string>();
  for (const row of rows.results as unknown as { id: string; source_url: string; notes: string }[]) {
    const shortcode = extractShortcode(row.source_url);
    if (!shortcode) continue;
    shortcodes.add(shortcode);
    posts.push({
      id: row.id,
      shortcode,
      source_url: row.source_url,
      notes: row.notes,
      tags: tagsByPost.get(row.id) ?? [],
    });
  }
  return { shortcodes: [...shortcodes], posts };
}

export async function uploadMedia(bucket: R2Bucket, bytes: ArrayBuffer, rawMime: string) {
  const normalizedMime = rawMime.split(';')[0]!.trim().toLowerCase();
  const info = MIME_TO_EXT[normalizedMime];
  if (!info) throw new AdminError(`Unsupported media type: ${rawMime || 'unknown'}.`);
  if (!bytes.byteLength || bytes.byteLength > 95 * 1024 * 1024) {
    throw new AdminError('Media file must be between 1 byte and 95 MB.');
  }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hash = [...digest].map(b => b.toString(16).padStart(2, '0')).join('');
  const key = `objects/${hash}.${info.ext}`;
  if (!(await bucket.head(key))) {
    await bucket.put(key, bytes, { httpMetadata: { contentType: info.mime } });
  }
  return { key, hash, bytes: bytes.byteLength, mime: info.mime };
}

export interface UpsertPostInput {
  id: string;
  source_url: string;
  creator: string;
  caption: string | null;
  source_date: string | null;
  notes: string;
  tags: string[];
  assets: Asset[];
}

async function validateTagsExist(db: D1Database, tagIds: string[]): Promise<string[]> {
  const unique = [...new Set(tagIds.filter(t => typeof t === 'string' && t.length > 0))];
  if (unique.length > 30) throw new AdminError('Too many tags selected.');
  if (!unique.length) return [];
  const marks = unique.map(() => '?').join(',');
  const { results } = await db
    .prepare(`SELECT id FROM live_tags WHERE id IN (${marks})`)
    .bind(...unique)
    .all<{ id: string }>();
  if (results.length !== unique.length) throw new AdminError('One or more selected tags no longer exist.');
  return unique;
}

export async function upsertPost(db: D1Database, bucket: R2Bucket, input: UpsertPostInput): Promise<Post> {
  if (!input.id || !/^[\w-]{1,80}$/.test(input.id)) throw new AdminError('Invalid post ID.');
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(input.source_url);
  } catch {
    throw new AdminError('Invalid source URL.');
  }
  if (!['https:', 'http:'].includes(parsedUrl.protocol)) throw new AdminError('Invalid source URL.');
  if (typeof input.notes !== 'string' || input.notes.length > 50000) {
    throw new AdminError('Notes are too long.');
  }
  if (!Array.isArray(input.assets) || !input.assets.length || input.assets.length > 30) {
    throw new AdminError('At least one uploaded media asset is required.');
  }
  const uniqueTags = await validateTagsExist(db, input.tags ?? []);

  const assets: Asset[] = [];
  for (let i = 0; i < input.assets.length; i++) {
    const a = input.assets[i]!;
    if (!VALID_KEY.test(a.key) || !VALID_KEY.test(a.preview_key)) {
      throw new AdminError('Invalid asset key.');
    }
    if (!['image', 'video'].includes(a.type)) throw new AdminError('Invalid asset type.');
    const width = Math.max(1, Math.round(Number(a.width) || 1));
    const height = Math.max(1, Math.round(Number(a.height) || 1));
    const [origMeta, previewMeta] = await Promise.all([bucket.head(a.key), bucket.head(a.preview_key)]);
    if (!origMeta || !previewMeta) throw new AdminError('Referenced media asset has not been uploaded.');
    const hash = a.key.split('/')[1]!.split('.')[0]!;
    assets.push({
      position: i,
      key: a.key,
      preview_key: a.preview_key,
      type: a.type,
      mime: origMeta.httpMetadata?.contentType ?? a.mime,
      width,
      height,
      hash,
      bytes: origMeta.size,
    });
  }

  const now = new Date().toISOString();
  const revisionId = crypto.randomUUID();
  const creator = String(input.creator ?? '').trim().replace(/^@/, '').slice(0, 120);
  const caption = input.caption === null || input.caption === undefined ? null : String(input.caption).slice(0, 20000);
  const sourceDate = input.source_date ? String(input.source_date) : null;

  await db.batch([
    db
      .prepare(
        `INSERT INTO live_posts(id, source_url, creator, caption, source_date, notes, published_at, updated_at, revision_id, visible)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
         ON CONFLICT(id) DO UPDATE SET
           source_url = excluded.source_url,
           creator = CASE WHEN excluded.creator != '' THEN excluded.creator ELSE live_posts.creator END,
           caption = COALESCE(excluded.caption, live_posts.caption),
           source_date = COALESCE(excluded.source_date, live_posts.source_date),
           notes = excluded.notes,
           updated_at = excluded.updated_at,
           revision_id = excluded.revision_id,
           visible = 1`,
      )
      .bind(input.id, input.source_url, creator, caption, sourceDate, input.notes, now, now, revisionId),
    db.prepare('DELETE FROM live_assets WHERE post_id = ?').bind(input.id),
    ...assets.map(a =>
      db
        .prepare(
          'INSERT INTO live_assets(post_id, position, key, preview_key, type, mime, width, height, hash, bytes) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .bind(input.id, a.position, a.key, a.preview_key, a.type, a.mime, a.width, a.height, a.hash, a.bytes),
    ),
    db.prepare('DELETE FROM live_post_tags WHERE post_id = ?').bind(input.id),
    ...uniqueTags.map(tagId =>
      db.prepare('INSERT INTO live_post_tags(post_id, tag_id) VALUES(?, ?)').bind(input.id, tagId),
    ),
  ]);

  const saved = await getPost(db, input.id);
  if (!saved) throw new AdminError('Failed to load saved post.', 500);
  return saved;
}

export async function updatePost(
  db: D1Database,
  id: string,
  input: { notes: string; tags: string[] },
): Promise<Post> {
  const existing = await db.prepare('SELECT id FROM live_posts WHERE id = ? AND visible = 1').bind(id).first();
  if (!existing) throw new AdminError('Post not found.', 404);
  if (typeof input.notes !== 'string' || input.notes.length > 50000) {
    throw new AdminError('Notes are too long.');
  }
  const uniqueTags = await validateTagsExist(db, input.tags ?? []);
  const now = new Date().toISOString();

  await db.batch([
    db
      .prepare('UPDATE live_posts SET notes = ?, updated_at = ?, revision_id = ? WHERE id = ?')
      .bind(input.notes, now, crypto.randomUUID(), id),
    db.prepare('DELETE FROM live_post_tags WHERE post_id = ?').bind(id),
    ...uniqueTags.map(tagId =>
      db.prepare('INSERT INTO live_post_tags(post_id, tag_id) VALUES(?, ?)').bind(id, tagId),
    ),
  ]);

  const updated = await getPost(db, id);
  if (!updated) throw new AdminError('Post not found.', 404);
  return updated;
}

export async function softDeletePost(db: D1Database, id: string): Promise<void> {
  const existing = await db.prepare('SELECT id FROM live_posts WHERE id = ? AND visible = 1').bind(id).first();
  if (!existing) throw new AdminError('Post not found.', 404);
  await db
    .prepare('UPDATE live_posts SET visible = 0, updated_at = ?, revision_id = ? WHERE id = ?')
    .bind(new Date().toISOString(), crypto.randomUUID(), id)
    .run();
}

export interface CobaltFile {
  url: string;
  type?: 'image' | 'video';
}

export function parseCobaltResponse(response: Record<string, unknown>): CobaltFile[] {
  if (['tunnel', 'redirect'].includes(String(response.status)) && typeof response.url === 'string') {
    return [{ url: response.url }];
  }
  if (response.status === 'picker' && Array.isArray(response.picker) && response.picker.length) {
    return response.picker.map((entry: Record<string, unknown>) => {
      if (typeof entry.url !== 'string' || !['photo', 'video', 'gif'].includes(String(entry.type))) {
        throw new AdminError('Invalid Cobalt picker response.', 502);
      }
      return { url: entry.url, type: entry.type === 'photo' ? 'image' : 'video' };
    });
  }
  const errCode = (response.error as Record<string, unknown> | undefined)?.code;
  throw new AdminError(String(errCode ?? `Unsupported Cobalt response: ${response.status}.`), 502);
}

export async function fetchCobalt(cfEnv: Bindings, postUrl: string): Promise<CobaltFile[]> {
  const cobaltUrl = cfEnv.COBALT_URL || 'https://download.abhi.now';
  const response = await fetch(cobaltUrl, {
    method: 'POST',
    signal: AbortSignal.timeout(45000),
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(cfEnv.COBALT_API_KEY ? { Authorization: `Api-Key ${cfEnv.COBALT_API_KEY}` } : {}),
    },
    body: JSON.stringify({ url: postUrl, videoQuality: 'max', localProcessing: 'disabled' }),
  });
  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const code = (payload.error as Record<string, unknown> | undefined)?.code;
    throw new AdminError(
      code ? `Cobalt failed: ${String(code)} (${response.status}).` : `Cobalt request failed (${response.status}).`,
      502,
    );
  }
  return parseCobaltResponse(payload);
}
