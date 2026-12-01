import assert from 'node:assert/strict';
import { mkdir,mkdtemp,readFile,rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';
import sharp from 'sharp';
import { chromium,firefox } from 'playwright';
import { createTestHarness } from 'wrangler';
import { applyMigrations } from '../scripts/db';
import type { Bindings,Asset } from '../src/lib/types';
const temporary = await mkdtemp(join(tmpdir(),'unrot-browser-'));
const built = JSON.parse(await readFile('dist/server/wrangler.json','utf8'));
// Load compiled code without inheriting the production account or remote bindings.
const server = createTestHarness({ root: temporary,workers: [{ config: {
  name: 'unrot-browser',main: resolve('dist/server',built.main),no_bundle: true,rules: built.rules,
  compatibility_date: built.compatibility_date,compatibility_flags: built.compatibility_flags,
  assets: { directory: resolve('dist/server',built.assets.directory),binding: 'ASSETS' },
  d1_databases: [{ binding: 'DB',database_name: 'unrot-browser',database_id: '00000000-0000-0000-0000-000000000000',remote: false }],
  r2_buckets: [{ binding: 'MEDIA',bucket_name: 'unrot-browser-media',remote: false }],
  vars: {
    BETTER_AUTH_SECRET: 'test-browser-secret-0123456789abcdef',
    ADMIN_EMAIL: 'curator@example.com',
    API_KEY: 'test-extension-api-key-123456',
  },
} }] });
const browser = await chromium.launch({ headless: true });
try {
  const { url } = await server.listen();
  const env = await server.getWorker<Bindings>().getEnv();
  await applyMigrations(env.DB);
  await env.DB.batch(['INSERT INTO live_tags VALUES(\'architecture\',\'Architecture\',\'amber\')','INSERT INTO live_tags VALUES(\'places\',\'Places\',\'teal\')','INSERT INTO live_tags VALUES(\'design\',\'Design\',\'rose\')'].map(s => env.DB.prepare(s)));
  const put = async (buffer: Buffer,ext: string,mime: string) => { const hash = createHash('sha256').update(buffer).digest('hex'); const key = `objects/${hash}.${ext}`; await env.MEDIA.put(key,buffer,{ httpMetadata: { contentType: mime } }); return key; };
  const fixtures: Asset[] = [];
  for (const [i,width,height,color] of [[0,900,600,'#d6d3d1'],[1,600,800,'#a7b9aa'],[2,600,600,'#ecc98d'],[3,540,960,'#b8c6d6']] as [number,number,number,string][]) {
    const svg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="${color}"/><rect x="${width*.15}" y="${height*.15}" width="${width*.7}" height="${height*.7}" rx="20" fill="#fafaf9"/><circle cx="${width*.5}" cy="${height*.45}" r="${width*.18}" fill="${color}"/><text x="50%" y="78%" text-anchor="middle" font-family="serif" font-size="28" fill="#57534e">A saved discovery · ${i+1}</text></svg>`;
    const image = await sharp(Buffer.from(svg)).jpeg().toBuffer(); const key = await put(image,'jpg','image/jpeg'); const preview = await put(await sharp(image).resize(960,960,{ fit: 'inside' }).webp().toBuffer(),'webp','image/webp');
    fixtures.push({ position: 0,key,preview_key: preview,type: 'image',mime: 'image/jpeg',width,height,hash: key.split('/')[1]!.split('.')[0]!,bytes: image.length });
  }
  await promisify(execFile)('ffmpeg',['-v','error','-f','lavfi','-i','color=c=teal:s=640x480:d=5','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart','-y',`${temporary}/video.mp4`]);
  const bytes = await readFile(`${temporary}/video.mp4`); const videoKey = await put(bytes,'mp4','video/mp4');
  const video: Asset = { ...fixtures[0]!,position: 1,key: videoKey,type: 'video',mime: 'video/mp4',bytes: bytes.length,hash: videoKey.split('/')[1]!.split('.')[0]! };
  for (let i = 1; i <= 29; i++) {
    const id = `p${String(i).padStart(2,'0')}`, a = fixtures[i === 26 ? 3 : i % 3]!;
    const date = `2025-01-${String(i).padStart(2,'0')}T00:00:00.000Z`;
    await env.DB.batch([
      env.DB.prepare('INSERT INTO live_posts(id,source_url,creator,caption,source_date,notes,published_at,updated_at,revision_id,visible) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id,'https://www.instagram.com/p/FIXTURE/','fixture_creator',i === 29 ? Array.from({ length: 12 },(_,line) => `Caption line ${line + 1}: a discovery worth returning to.`).join('\n') : 'An original caption','2024-01-01T00:00:00.000Z','**A note for later.**\n\n<script>alert(1)</script>',date,date,`revision${i}`,i === 1 ? 0 : 1),
      ...[a,...(i === 29 ? [video] : [])].map(a => env.DB.prepare('INSERT INTO live_assets VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id,a.position,a.key,a.preview_key,a.type,a.mime,a.width,a.height,a.hash,a.bytes)),
      env.DB.prepare('INSERT INTO live_post_tags VALUES(?,?)').bind(id,i % 2 === 0 ? 'architecture' : 'places'),
      ...(i % 3 === 0 ? [env.DB.prepare('INSERT INTO live_post_tags VALUES(?,?)').bind(id,'design')] : []),
    ]);
  }
  const page = await browser.newPage({ viewport: { width: 1440,height: 900 } });
  const errors: string[] = []; page.on('pageerror',error => errors.push(error.message));
  let releasePreviews!: () => void;
  const previewGate = new Promise<void>(resolve => { releasePreviews = resolve; });
  await page.route('**/media/**',async route => { await previewGate; await route.continue(); });
  await page.goto(url.href,{ waitUntil: 'domcontentloaded' }); await page.locator('[data-post-id]').first().waitFor();
  await page.waitForFunction(() => document.querySelector<HTMLElement>('#archive-grid')!.dataset.columns === '4');
  assert.ok(await page.locator('.feed-pending').count() > 0);
  assert.equal(await page.locator('[data-post-id]').first().locator('img').evaluate(el => getComputedStyle(el).opacity),'0');
  releasePreviews();
  await page.unrouteAll({ behavior: 'wait' });
  await page.locator('[data-post-id]').first().evaluate(async (card: HTMLElement) => {
    const img = card.querySelector('img')!; await img.decode();
  });
  await page.waitForFunction(() => !document.querySelector('[data-post-id]')!.classList.contains('feed-pending'));

  assert.equal(await page.locator('[data-post-id]').count(),24);

  const assertFeedLayout = async (columns: number) => {
    await page.waitForFunction(expected => document.querySelector<HTMLElement>('#archive-grid')!.dataset.columns === String(expected),columns);
    const boxes = await page.locator('#archive-grid [data-post-id]').evaluateAll(nodes => nodes.map(node => {
      const box = node.getBoundingClientRect();
      const image = node.querySelector('img')!;
      return { id: (node as HTMLElement).dataset.postId, x: box.x, y: box.y, width: box.width, height: box.height,
        sourceRatio: Number(image.getAttribute('width')) / Number(image.getAttribute('height')) };
    }).sort((a, b) => b.id!.localeCompare(a.id!)));
    const grid = (await page.locator('#archive-grid').boundingBox())!;
    const width = (grid.width - (columns - 1) * 16) / columns;
    const ratios = [9 / 16, 3 / 4, 4 / 3];
    for (const box of boxes) {
      assert.ok(Math.abs(box.width - width) < 1, `one column: ${JSON.stringify(box)}`);
      const expected = box.sourceRatio === 1 ? 3 / 4 : ratios.reduce((a, b) =>
        Math.abs(Math.log(box.sourceRatio / b)) < Math.abs(Math.log(box.sourceRatio / a)) ? b : a);
      assert.ok(Math.abs(box.width / box.height - expected) < 0.002, `preview ratio: ${JSON.stringify(box)}`);
      for (const other of boxes) {
        if (box.id === other.id || Math.abs(box.x - other.x) > 1 || box.y > other.y) continue;
        assert.ok(box.y + box.height + 15 <= other.y, `overlapping cards: ${box.id}, ${other.id}`);
      }
    }
    if (columns > 1 && boxes.length >= columns * 2) {
      assert.ok(boxes.some((box, i) => i >= columns && box.y < Math.max(...boxes.slice(0, columns).map(b => b.y + b.height))), 'short cards leave room for the next card');
    }
  };
  await assertFeedLayout(4);
  // Initial HTML remains usable, correctly sized, and ordered without JavaScript.
  const noJS = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });
  const staticPage = await noJS.newPage();
  await staticPage.goto(url.href);
  const staticRatios = await staticPage.locator('[data-post-id]').evaluateAll(nodes => nodes.map(n => {
    const b = n.getBoundingClientRect(); return b.width / b.height;
  }));
  assert.ok(staticRatios.every(r => [9 / 16, 3 / 4, 4 / 3].some(expected => Math.abs(expected - r) < 0.002)));
  await noJS.close();

  assert.equal(await page.locator('#loaded-count, #collection-label, #active-filters').count(),0);
  assert.equal(await page.locator('#archive-grid .tag').count(),0);
  assert.equal(await page.locator('#archive-grid .feed-author').count(),24);
  assert.equal(await page.locator('[data-post-id]').first().evaluate(el => el.children.length),1);
  assert.equal(await page.locator('h1').textContent(),'a curated feed of reels and such.');
  assert.equal(await page.locator('#archive-hero a').getAttribute('href'),'https://abhi.now');
  const gridBounds = await page.locator('#archive-grid').boundingBox();
  assert.ok(gridBounds && gridBounds.width === 1440 - 48);
  const heroHeight = await page.locator('#archive-hero').evaluate(el => el.getBoundingClientRect().height);
  const toggle = page.locator('#header-toggle');
  await toggle.click();
  assert.equal(await toggle.textContent(),'unrot.');
  assert.equal(await toggle.getAttribute('aria-expanded'),'false');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#header-toggle')!).borderTopColor === 'rgba(0, 0, 0, 0)');
  const wordmark = await toggle.evaluate(el => {
    const style = getComputedStyle(el); return { border: style.borderTopColor, size: parseFloat(style.fontSize) };
  });
  assert.equal(wordmark.border,'rgba(0, 0, 0, 0)');
  assert.ok(wordmark.size >= 32);
  await page.waitForFunction(() => document.querySelector('#archive-hero')!.getBoundingClientRect().height === 0);
  assert.equal(await page.locator('#archive-hero').evaluate((el: HTMLElement) => el.inert),true);
  await toggle.press('Enter');
  await page.waitForFunction(height => Math.abs(document.querySelector('#archive-hero')!.getBoundingClientRect().height - height) < 1,heroHeight);
  assert.equal(await toggle.textContent(),'Hide Header');
  assert.equal(await toggle.getAttribute('aria-expanded'),'true');
  await mkdir('test-results',{ recursive: true }); await page.screenshot({ path: 'test-results/desktop.png',fullPage: true });
  let releasePost!: () => void;
  const postGate = new Promise<void>(resolve => { releasePost = resolve; });
  await page.route('**/api/posts/p29',async route => { await postGate; await route.continue(); });
  const first = page.locator('[data-post-id="p29"]'); await first.click();
  const preview = page.locator('#post-content [data-post-loading]');
  await preview.waitFor();
  assert.equal(await preview.locator('img').evaluate((img: HTMLImageElement) => img.src),await first.locator('img').evaluate((img: HTMLImageElement) => img.src));
  assert.equal(await preview.locator('.post-author').textContent(),'@fixture_creator');
  assert.equal(await preview.locator('[aria-label="Close post"]').count(),1);
  const loadingBounds = await page.locator('#post-dialog').boundingBox();
  assert.ok(loadingBounds && loadingBounds.width > 800 && loadingBounds.height > 600);
  await page.screenshot({ path: 'test-results/desktop-post-loading.png' });
  releasePost();

  await page.locator('#post-content [data-carousel]:not([data-post-loading])').waitFor(); assert.ok(page.url().endsWith('/posts/p29'));
  await page.unroute('**/api/posts/p29');
  assert.ok(await page.locator('#post-content .tag').count() > 0);
  assert.equal(await page.locator('#post-dialog').evaluate((d: HTMLDialogElement) => d.open),true);
  assert.equal(await page.locator('#post-content script').count(),0);
  assert.equal(await page.locator('#post-dialog > div').count(),1);
  assert.equal(await page.locator('#post-content details').count(),0);
  assert.equal(await page.locator('#post-dialog').getAttribute('aria-labelledby'),'post-dialog-title');
  assert.equal(await page.locator('#post-dialog-title').textContent(),'@fixture_creator');
  assert.equal(await page.locator('#post-content [aria-label="View author profile"]').getAttribute('href'),'https://www.instagram.com/fixture_creator/');
  assert.equal(await page.locator('#post-content [aria-label="View original post"]').getAttribute('href'),'https://www.instagram.com/p/FIXTURE/');
  assert.equal(await page.locator('#post-content [aria-label="Post permalink"]').getAttribute('href'),'/posts/p29');
  assert.equal(await page.locator('#post-close').evaluate(el => Boolean(el.closest('.post-detail'))),true);
  assert.equal(await page.locator('#post-content .post-detail').evaluate(el => [...el.children].map(n => n.className).join('|')),'post-author-row|post-note|post-section|post-section');
  const assertMediaFits = async () => {
    const dimensions = await page.locator('#post-content [data-slide]:not([hidden]) .media-slide').evaluate((el: HTMLImageElement | HTMLVideoElement) => {
      const pane = el.closest('section')!.getBoundingClientRect();
      const width = el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth;
      const height = el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight;
      return { paneRatio: pane.width / pane.height, mediaRatio: width / height };
    });
    assert.ok(Math.abs(dimensions.paneRatio - dimensions.mediaRatio) < 0.01,JSON.stringify(dimensions));
  };
  await page.locator('#post-content img').evaluate(async (img: HTMLImageElement) => img.decode());
  await assertMediaFits();
  const dialogBounds = await page.locator('#post-dialog').boundingBox();
  assert.ok(dialogBounds && dialogBounds.y >= 23 && dialogBounds.y + dialogBounds.height <= 877);
  assert.ok(Math.abs(dialogBounds.width - loadingBounds.width) < 1 && Math.abs(dialogBounds.height - loadingBounds.height) < 1);
  const caption = page.locator('#post-content [data-caption]');
  await caption.locator('[data-caption-more]').waitFor({ state: 'visible' });
  assert.ok(await caption.evaluate(el => el.getBoundingClientRect().height <= parseFloat(getComputedStyle(el).lineHeight) * 6 + 1));
  await page.screenshot({ path: 'test-results/desktop-post.png' });
  await caption.locator('[data-caption-more]').click();
  assert.ok((await caption.textContent())?.includes('Caption line 12'));
  assert.equal(await caption.locator('[data-caption-more]').isVisible(),false);
  await page.locator('#post-content [data-next]').click();
  const player = page.locator('#post-content video'); await player.evaluate(async (video: HTMLVideoElement) => { await video.play(); });
  await assertMediaFits();
  await player.evaluate((v: HTMLVideoElement) => { v.currentTime = 2; }); await page.waitForFunction(() => document.querySelector<HTMLVideoElement>('#post-content video')!.currentTime >= 2);
  await page.locator('#post-content [data-previous]').click(); assert.equal(await player.evaluate((v: HTMLVideoElement) => v.paused),true);
  await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector<HTMLDialogElement>('#post-dialog')!.open);
  assert.ok(page.url().endsWith('/')); assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement).dataset.postId),'p29');
  await page.goForward(); await page.locator('#post-content [data-carousel]:not([data-post-loading])').waitFor(); await page.locator('#post-close').click(); await page.waitForFunction(() => !document.querySelector<HTMLDialogElement>('#post-dialog')!.open);
  for (const id of ['p28','p27']) {
    await page.locator(`[data-post-id="${id}"]`).click();
    await page.locator('#post-content [data-carousel]:not([data-post-loading]) [data-slide]:not([hidden]) img').evaluate(async (img: HTMLImageElement) => img.decode());
    await assertMediaFits();
    if (id === 'p28') {
      await page.screenshot({ path: 'test-results/desktop-portrait-post.png' });
      await page.setViewportSize({ width: 800,height: 700 });
      await assertMediaFits();
      const bounds = await page.locator('#post-dialog').boundingBox();
      assert.ok(bounds && bounds.x >= 15 && bounds.y >= 23 && bounds.x + bounds.width <= 785 && bounds.y + bounds.height <= 677);
      await page.setViewportSize({ width: 1440,height: 900 });
    }
    await page.locator('#post-close').click();
    await page.waitForFunction(() => !document.querySelector<HTMLDialogElement>('#post-dialog')!.open);
  }
  const refineBounds = (await page.locator('#refine').boundingBox())!;
  await page.locator('#refine').click(); await page.locator('#filter-tags input').first().waitFor();
  const applyBounds = (await page.locator('#refine-apply').boundingBox())!;
  for (const dimension of ['x','y','width','height'] as const) {
    assert.ok(Math.abs(refineBounds[dimension] - applyBounds[dimension]) < 1, `Refine moved: ${dimension}, ${JSON.stringify({ refineBounds, applyBounds })}`);
  }
  assert.equal((await page.locator('#refine-title').textContent())?.trim(),'wanna filter reels?');
  assert.equal(await page.locator('#refine').getAttribute('aria-expanded'),'true');
  const matchGroup = await page.locator('#filter-form input[name="match"]').evaluateAll(inputs => inputs.map(input => {
    const label = input.closest('label')!; return { width: label.getBoundingClientRect().width, group: label.parentElement!.getBoundingClientRect().width };
  }));
  assert.ok(matchGroup.every(item => Math.abs(item.width * 2 - item.group) <= 3),JSON.stringify(matchGroup));
  await page.mouse.click(10,10);
  await page.waitForFunction(() => !document.querySelector<HTMLDialogElement>('#refine-dialog')!.open);
  await page.waitForFunction(() => document.querySelector('#refine')!.getAttribute('aria-expanded') === 'false');
  await page.locator('#refine').click(); await page.locator('#filter-tags input').first().waitFor();
  await page.locator('label:has(input[value="architecture"])').click(); await page.locator('label:has(input[value="design"])').click(); await page.locator('label:has(input[name="match"][value="all"])').click(); await page.locator('#filter-form button[type="submit"]').click();
  await page.waitForFunction(() => document.querySelectorAll('[data-post-id]').length === 4); await assertFeedLayout(4); assert.ok(page.url().includes('match=all')); assert.ok(page.url().includes('tag=architecture'));
  await page.reload(); assert.equal(await page.locator('[data-post-id]').count(),4);
  await page.locator('#refine').click(); assert.equal(await page.locator('#filter-tags input:checked').count(),2);
  await page.locator('#clear-filters').click(); await page.locator('#filter-form button[type="submit"]').click(); await page.waitForFunction(() => document.querySelectorAll('[data-post-id]').length >= 24);
  const positions = () => page.locator('[data-post-id]').evaluateAll(nodes => nodes.map(node => {
    const box = node.getBoundingClientRect();
    return { id: (node as HTMLElement).dataset.postId, x: box.x + scrollX, y: box.y + scrollY };
  }).sort((a,b) => a.id!.localeCompare(b.id!)));
  const beforeAppend = await positions();
  let releaseBatch!: () => void;
  const batchGate = new Promise<void>(resolve => { releaseBatch = resolve; });
  await page.route('**/api/posts?**',async route => { await batchGate; await route.continue(); });
  await page.locator('#load-more').click();
  await page.locator('[data-skeleton]').first().waitFor();
  assert.equal(await page.locator('[data-skeleton]').count(),8);
  assert.ok(await page.locator('[data-skeleton]').first().evaluate(el => getComputedStyle(el).animationName === 'feed-pulse'));
  assert.deepEqual(await positions(),beforeAppend, 'loading placeholders must not move existing cards');
  releaseBatch();
  await page.waitForFunction(() => document.querySelectorAll('[data-post-id]').length === 28);
  await page.unrouteAll({ behavior: 'wait' });
  const afterAppend = (await positions()).filter(item => beforeAppend.some(old => old.id === item.id));
  assert.deepEqual(afterAppend,beforeAppend, 'appending posts must not move existing cards');
  assert.equal(await page.locator('[data-skeleton]').count(),0);

  assert.equal(await page.locator('#archive-grid .tag').count(),0);
  assert.equal(await page.locator('#archive-grid .feed-author').count(),28);
  await assertFeedLayout(4);
  await page.setViewportSize({ width: 800,height: 900 });
  await assertFeedLayout(3);
  await page.setViewportSize({ width: 1440,height: 900 });
  await assertFeedLayout(4);
  assert.equal(await page.evaluate(() => new Set([...document.querySelectorAll<HTMLElement>('[data-post-id]')].map(n => n.dataset.postId)).size),28);
  await page.goto(new URL('/posts/p29',url).href); assert.equal(await page.locator('[data-slide]').count(),2); assert.equal(await page.locator('video[autoplay]').count(),0);
  await page.locator('[data-caption-more]').waitFor({ state: 'visible' });
  await page.locator('[data-caption-more]').click();
  assert.ok((await page.locator('[data-caption-text]').textContent())?.includes('Caption line 12'));
  await page.goto(new URL('/posts/p28',url).href);
  assert.equal(await page.locator('[data-caption-more]').isVisible(),false);
  await page.goto(url.href); await page.setViewportSize({ width: 390,height: 844 }); await page.screenshot({ path: 'test-results/mobile.png',fullPage: true });
  await page.locator('#load-more').click();
  await page.waitForFunction(() => document.querySelectorAll('[data-post-id]').length === 28);
  await assertFeedLayout(1);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),false);
  await page.locator('[data-post-id="p29"]').click();
  await page.locator('#post-content [data-caption-more]').waitFor({ state: 'visible' });
  const mobileDialog = await page.locator('#post-dialog').boundingBox();
  assert.ok(mobileDialog && mobileDialog.y >= 23 && mobileDialog.y + mobileDialog.height <= 821);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),false);
  await page.locator('#post-close').scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/mobile-post.png' });
  await page.locator('#post-close').click();
  await page.waitForFunction(() => !document.querySelector<HTMLDialogElement>('#post-dialog')!.open);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await toggle.click();
  assert.equal(await page.locator('#archive-hero').evaluate(el => el.getBoundingClientRect().height),0);
  await toggle.click();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.locator('#refine').click(); await page.screenshot({ path: 'test-results/mobile-filter.png' }); await page.keyboard.press('Escape');
  for (const path of ['/curate','/__local/state','/posts/p01','/api/posts/p01']) assert.equal((await server.fetch(path)).status,404);
  await page.route('**/api/posts?**',route => route.fulfill({ status: 403,headers: { 'cf-mitigated': 'challenge','content-type': 'text/html' },body: '<html>Browser check</html>' }));
  await page.locator('#refine').click();
  await page.locator('label:has(input[value="architecture"])').click();
  await page.locator('#filter-form button[type="submit"]').click();
  await page.locator('#state-message').filter({ hasText: 'Refresh this page to complete Cloudflare' }).waitFor();
  await page.unroute('**/api/posts?**');
  await page.locator('#retry').click(); await page.locator('[data-post-id]').first().waitFor();
  // Firefox caps implicit grid tracks at roughly 10,000. A full mobile feed
  // must remain in normal flow even after pagination takes it past that height.
  const firefoxBrowser = await firefox.launch({ headless: true });
  try {
    const mobile = await firefoxBrowser.newPage({ viewport: { width: 390,height: 844 } });
    await mobile.goto(url.href);
    await mobile.waitForFunction(() => document.querySelector<HTMLElement>('#archive-grid')!.dataset.columns === '1');
    await mobile.locator('#load-more').evaluate((button: HTMLButtonElement) => button.click());
    await mobile.waitForFunction(() => document.querySelectorAll('[data-post-id]').length === 28);
    const flow = await mobile.locator('#archive-grid').evaluate(grid => {
      const cards = [...grid.querySelectorAll('[data-post-id]')].map(card => card.getBoundingClientRect());
      return { height: grid.getBoundingClientRect().height,
        overlaps: cards.some((card, index) => index > 0 && card.top < cards[index - 1]!.bottom + 15),
        lastBottom: cards.at(-1)!.bottom, footerTop: document.querySelector('footer')!.getBoundingClientRect().top };
    });
    assert.ok(flow.height > 10000, 'fixture must exceed the old grid track limit');
    assert.equal(flow.overlaps,false,JSON.stringify(flow));
    assert.ok(flow.footerTop >= flow.lastBottom,JSON.stringify(flow));
    await mobile.locator('footer').scrollIntoViewIfNeeded();
    await mobile.waitForFunction(() => {
      const footer = document.querySelector('footer')!.getBoundingClientRect();
      return document.querySelector('#refine')!.getBoundingClientRect().bottom <= footer.top;
    });
    await mobile.evaluate(() => scrollTo(0, 0));
    await mobile.waitForFunction(() => !document.querySelector('#refine')!.classList.contains('footer-visible'));
    await mobile.locator('footer').scrollIntoViewIfNeeded();
    assert.ok(await mobile.locator('footer').evaluate(el => {
      const box = el.getBoundingClientRect(); return box.top >= 0 && box.bottom <= innerHeight;
    }));
  } finally { await firefoxBrowser.close(); }
  // Admin auth wall & Linkding-style extension API key lifecycle
  for (const adminPath of ['/api/admin/tags', '/api/admin/saved']) {
    assert.equal((await server.fetch(adminPath)).status, 401);
  }
  const authHeader = { Authorization: 'Bearer test-extension-api-key-123456', Origin: 'chrome-extension://unrot-test-id' };
  const extTagRes = await server.fetch('/api/admin/tags', { method: 'POST', headers: { ...authHeader, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'From Extension', color: 'emerald' }) });
  assert.equal(extTagRes.status, 201);
  const { tag: extTag } = (await extTagRes.json()) as { tag: { id: string } };
  const extImg = await sharp({ create: { width: 400, height: 500, channels: 3, background: '#10b981' } }).jpeg().toBuffer();
  const uploadRes = await server.fetch('/api/admin/media', { method: 'POST', headers: { ...authHeader, 'Content-Type': 'image/jpeg' }, body: new Uint8Array(extImg) });
  assert.equal(uploadRes.status, 201);
  const uploaded = (await uploadRes.json()) as { key: string; hash: string; bytes: number; mime: string };
  const createRes = await server.fetch('/api/admin/posts', {
    method: 'POST',
    headers: { ...authHeader, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: 'ext99',
      source_url: 'https://www.instagram.com/reel/EXTCODE99/',
      creator: 'ext_creator',
      caption: 'Saved via extension',
      source_date: '2025-02-01T00:00:00.000Z',
      notes: 'Extension note',
      tags: [extTag.id],
      assets: [{ position: 0, key: uploaded.key, preview_key: uploaded.key, type: 'image', mime: uploaded.mime, width: 400, height: 500, hash: uploaded.hash, bytes: uploaded.bytes }],
    }),
  });
  assert.equal(createRes.status, 201);
  const savedList = (await (await server.fetch('/api/admin/saved', { headers: authHeader })).json()) as { shortcodes: string[] };
  assert.ok(savedList.shortcodes.includes('EXTCODE99'));
  const patchRes = await server.fetch('/api/admin/posts/ext99', { method: 'PATCH', headers: { ...authHeader, 'Content-Type': 'application/json' }, body: JSON.stringify({ notes: 'Edited note', tags: [extTag.id] }) });
  assert.equal(patchRes.status, 200);
  const delRes = await server.fetch('/api/admin/posts/ext99', { method: 'DELETE', headers: authHeader });
  assert.equal(delRes.status, 200);
  assert.equal((await server.fetch('/api/posts/ext99')).status, 404);
  const loginRes = await server.fetch('/login');
  assert.equal(loginRes.status, 200);
  assert.ok((await loginRes.text()).includes('Continue with Google'));
  assert.deepEqual(errors,[]);
  console.log('Browser checks passed: filters and URL restoration, pagination, history/focus, carousel playback/seeking, mobile layout, and production privacy.');
  console.log(`Isolated fixture preview: ${url.href}`);
  if (process.argv.includes('--keep-open')) { await browser.close(); await new Promise<void>(resolve => process.once('SIGINT',() => resolve())); }
} finally { await browser.close(); await server.close(); await rm(temporary,{ recursive: true,force: true }); }
