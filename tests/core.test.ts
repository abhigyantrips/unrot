import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { applyMigrations, localPlatform } from '../scripts/db';
import {
  AdminError,
  createTag,
  extractShortcode,
  listAllTags,
  listSaved,
  mergeTags,
  parseCobaltResponse,
  softDeletePost,
  updatePost,
  updateTag,
  uploadMedia,
  upsertPost,
} from '../src/lib/admin';
import { hasSessionCookie, isAllowedAdmin, isApiKeyAuthorized } from '../src/lib/auth';
import { getPost, listPosts, listTags } from '../src/lib/public';
import { objectResponse, serveMedia } from '../src/lib/media';
import { markdown } from '../src/lib/markdown';
import { extractDiscoveries, shortcodeToMediaId } from '../extension/lib/instagram';

let platform: Awaited<ReturnType<typeof localPlatform>>;

before(async () => {
  platform = await localPlatform(false);
  await applyMigrations(platform.env.DB);
});

after(async () => {
  await platform.dispose();
});

test('admin allowlist, session cookie detection, and constant-time API key auth', async () => {
  assert.equal(isAllowedAdmin('abhi@example.com', 'Abhi@Example.com, other@test.com'), true);
  assert.equal(isAllowedAdmin('stranger@example.com', 'abhi@example.com'), false);
  assert.equal(isAllowedAdmin('abhi@example.com', ''), false);
  assert.equal(isAllowedAdmin(null, 'abhi@example.com'), false);

  assert.equal(hasSessionCookie(new Request('https://unrot.abhi.now/')), false);
  assert.equal(
    hasSessionCookie(new Request('https://unrot.abhi.now/', { headers: { cookie: 'better-auth.session_token=abc' } })),
    true,
  );
  assert.equal(
    hasSessionCookie(
      new Request('https://unrot.abhi.now/', { headers: { cookie: '__Secure-better-auth.session_token=abc' } }),
    ),
    true,
  );

  const key = 'super-secret-unrot-api-key';
  assert.equal(
    await isApiKeyAuthorized(new Request('https://unrot.abhi.now/api/admin/tags', { headers: { Authorization: `Bearer ${key}` } }), key),
    true,
  );
  assert.equal(
    await isApiKeyAuthorized(new Request('https://unrot.abhi.now/api/admin/tags', { headers: { Authorization: 'Bearer wrong-key' } }), key),
    false,
  );
  assert.equal(await isApiKeyAuthorized(new Request('https://unrot.abhi.now/api/admin/tags'), key), false);
  assert.equal(await isApiKeyAuthorized(new Request('https://unrot.abhi.now/api/admin/tags', { headers: { Authorization: 'Bearer short' } }), 'short'), false);
});

test('shortcode extraction, media ID decoding, and Instagram payload normalization', () => {
  assert.equal(extractShortcode('https://www.instagram.com/p/C_abc123-/'), 'C_abc123-');
  assert.equal(extractShortcode('https://www.instagram.com/reel/DABcd12345/'), 'DABcd12345');
  assert.equal(extractShortcode('https://www.instagram.com/user/reels/XYZ987/'), 'XYZ987');
  assert.equal(extractShortcode('https://example.com/foo'), null);

  // Known Instagram shortcode -> numeric PK mapping
  assert.equal(shortcodeToMediaId('B'), '1');
  assert.equal(shortcodeToMediaId('BA'), '64');
  assert.equal(shortcodeToMediaId('invalid!'), null);

  const rest = {
    items: [
      {
        pk: '123_999',
        code: 'ABC123',
        user: { username: 'maker' },
        taken_at: 1704067200,
        caption: { text: 'caption' },
        carousel_media_count: 2,
        carousel_media: [
          { image_versions2: { candidates: [{ url: 'https://cdninstagram.com/img.jpg' }] }, original_width: 800, original_height: 1000 },
          { video_versions: [{ url: 'https://cdninstagram.com/vid.mp4' }], original_width: 1920, original_height: 1080 },
        ],
      },
    ],
  };
  const found = extractDiscoveries(rest);
  assert.equal(found.length, 1);
  assert.equal(found[0]!.id, '123');
  assert.equal(found[0]!.shortcode, 'ABC123');
  assert.deepEqual(found[0]!.media.map(m => m.type), ['image', 'video']);

  // Single-image post with a trailing partial stub sharing the same shortcode must retain full media
  const singleWithStub = {
    primary: {
      pk: '4005841957167046227',
      code: 'DeXnAlDTB5T',
      media_type: 1,
      user: { username: 'photographer' },
      image_versions2: {
        candidates: [
          { url: 'https://cdninstagram.com/small.jpg', width: 320, height: 400 },
          { url: 'https://cdninstagram.com/full.jpg', width: 1080, height: 1350 },
        ],
      },
    },
    trailingStub: {
      pk: '4005841957167046227',
      code: 'DeXnAlDTB5T',
      media_type: 1,
    },
  };
  const single = extractDiscoveries(singleWithStub);
  assert.equal(single.length, 1);
  assert.equal(single[0]!.media[0]!.url, 'https://cdninstagram.com/full.jpg');
});

test('Cobalt response parsing', () => {
  assert.equal(parseCobaltResponse({ status: 'redirect', url: 'https://example.com/a' }).length, 1);
  assert.equal(parseCobaltResponse({ status: 'tunnel', url: 'https://example.com/b' })[0]!.url, 'https://example.com/b');
  const picker = parseCobaltResponse({
    status: 'picker',
    picker: [{ type: 'photo', url: 'https://a' }, { type: 'video', url: 'https://b' }],
  });
  assert.deepEqual(picker.map(f => f.type), ['image', 'video']);
  assert.throws(() => parseCobaltResponse({ status: 'error', error: { code: 'fetch.failed' } }), /fetch\.failed/);
});

test('Markdown sanitization disables raw HTML and unsafe links', () => {
  const html = markdown('<script>alert(1)</script>\n\n[unsafe](javascript:alert(1))\n\n**good** [link](https://example.com)');
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('href="javascript:'));
  assert.ok(html.includes('<strong>good</strong>'));
  assert.ok(html.includes('noopener noreferrer'));
});

test('admin tag lifecycle, media upload, post upsert, edit, saved shortcodes, and soft-delete', async () => {
  const db = platform.env.DB;
  const bucket = platform.env.MEDIA;

  const tagA = await createTag(db, 'Architecture', 'amber');
  const tagB = await createTag(db, 'Places', 'teal');
  await assert.rejects(() => createTag(db, 'architecture', 'rose'), AdminError);
  await assert.rejects(() => createTag(db, 'Bad', 'pink'), AdminError);

  const renamed = await updateTag(db, tagA.id, 'Built', 'sky');
  assert.equal(renamed.name, 'Built');
  assert.equal(renamed.color, 'sky');
  assert.equal((await listAllTags(db)).length, 2);

  const bytes = new TextEncoder().encode('fake-jpeg-bytes').buffer;
  const uploaded = await uploadMedia(bucket, bytes, 'image/jpeg');
  assert.ok(uploaded.key.startsWith('objects/'));
  assert.ok(uploaded.key.endsWith('.jpg'));
  // Idempotent duplicate upload returns same key
  const repeated = await uploadMedia(bucket, bytes, 'image/jpeg');
  assert.equal(repeated.key, uploaded.key);

  const post = await upsertPost(db, bucket, {
    id: 'post-1',
    source_url: 'https://www.instagram.com/p/SAVE001/',
    creator: '@maker',
    caption: 'Original caption',
    source_date: '2025-01-01T00:00:00.000Z',
    notes: 'First note',
    tags: [tagA.id],
    assets: [
      {
        position: 0,
        key: uploaded.key,
        preview_key: uploaded.key,
        type: 'image',
        mime: uploaded.mime,
        width: 800,
        height: 1000,
        hash: uploaded.hash,
        bytes: uploaded.bytes,
      },
    ],
  });

  assert.equal(post.creator, 'maker');
  assert.equal(post.tags.length, 1);
  assert.equal((await listPosts(db, new URLSearchParams())).posts.length, 1);
  assert.deepEqual((await listSaved(db)).shortcodes, ['SAVE001']);

  // Public media is served when visible
  const mediaRes = await serveMedia(new Request(`https://unrot.abhi.now/media/${uploaded.key}`), db, bucket, uploaded.key);
  assert.equal(mediaRes.status, 200);
  const ranged = await objectResponse(new Request(`https://unrot.abhi.now/media/${uploaded.key}`, { headers: { Range: 'bytes=0-3' } }), bucket, uploaded.key);
  assert.equal(ranged.status, 206);

  // Merge tags updates post associations atomically
  await mergeTags(db, tagA.id, tagB.id);
  const afterMerge = await getPost(db, 'post-1');
  assert.deepEqual(afterMerge!.tags.map(t => t.id), [tagB.id]);

  // Inline edit updates notes and tags
  const edited = await updatePost(db, 'post-1', { notes: 'Updated note', tags: [tagB.id] });
  assert.equal(edited.notes, 'Updated note');
  assert.equal(edited.published_at, post.published_at);

  // Soft-delete hides post, its media, its tags, and removes it from saved shortcodes while keeping R2 object intact
  await softDeletePost(db, 'post-1');
  assert.equal(await getPost(db, 'post-1'), null);
  assert.equal((await listTags(db)).length, 0);
  assert.deepEqual((await listSaved(db)).shortcodes, []);
  const hiddenMedia = await serveMedia(new Request(`https://unrot.abhi.now/media/${uploaded.key}`), db, bucket, uploaded.key);
  assert.equal(hiddenMedia.status, 404);
  assert.ok(await bucket.head(uploaded.key), 'R2 object preserved after soft-delete');
});
