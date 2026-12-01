import { arrayBufferToBase64, base64ToArrayBuffer } from '../lib/media-process';
import type { ExtensionConfig, SavedSummary, Tag } from '../lib/types';

const CONFIG_KEY = 'unrot_config';

let savedCache: { at: number; data: { shortcodes: string[]; posts: SavedSummary[] } } | null = null;

function normalizeUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

async function getConfig(): Promise<ExtensionConfig | null> {
  const stored = await browser.storage.local.get(CONFIG_KEY);
  const cfg = stored[CONFIG_KEY] as ExtensionConfig | undefined;
  if (!cfg?.instanceUrl || !cfg?.apiKey) return null;
  return { instanceUrl: normalizeUrl(cfg.instanceUrl), apiKey: cfg.apiKey.trim() };
}

async function apiRequest<T>(
  cfg: ExtensionConfig,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${cfg.instanceUrl}/api/admin/${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${cfg.apiKey}`,
      ...(init.headers ?? {}),
    },
  });
  if (response.headers.get('cf-mitigated') === 'challenge') {
    throw new Error('Cloudflare challenge blocked request. Visit your Unrot site in this browser and retry.');
  }
  const text = await response.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text || '{}') as Record<string, unknown>;
  } catch {
    // non-JSON response
  }
  if (!response.ok) {
    throw new Error(String(json.error ?? `Unrot returned HTTP ${response.status}.`));
  }
  return json as T;
}

async function broadcastSaved(data: { shortcodes: string[]; posts: SavedSummary[] }) {
  try {
    const tabs = await browser.tabs.query({ url: ['*://*.instagram.com/*'] });
    for (const tab of tabs) {
      if (tab.id !== undefined) {
        browser.tabs.sendMessage(tab.id, { type: 'UNROT_SAVED_UPDATED', data }).catch(() => {});
      }
    }
  } catch {
    // ignore tabs query errors
  }
}

async function fetchSaved(force = false) {
  const cfg = await getConfig();
  if (!cfg) return { shortcodes: [], posts: [] };
  if (!force && savedCache && Date.now() - savedCache.at < 30_000) {
    return savedCache.data;
  }
  const data = await apiRequest<{ shortcodes: string[]; posts: SavedSummary[] }>(cfg, 'saved');
  savedCache = { at: Date.now(), data };
  return data;
}

export default defineBackground(() => {
  browser.runtime.onMessage.addListener((message: Record<string, unknown>, _sender, sendResponse) => {
    const handle = async () => {
      switch (message.type) {
        case 'GET_CONFIG':
          return getConfig();

        case 'SAVE_CONFIG': {
          const raw = message.config as ExtensionConfig;
          const cfg: ExtensionConfig = {
            instanceUrl: normalizeUrl(raw.instanceUrl),
            apiKey: raw.apiKey.trim(),
          };
          if (!/^https?:\/\//.test(cfg.instanceUrl)) {
            throw new Error('Instance URL must start with https:// or http://.');
          }
          if (!cfg.apiKey) throw new Error('API key is required.');
          const { tags } = await apiRequest<{ tags: Tag[] }>(cfg, 'tags');
          await browser.storage.local.set({ [CONFIG_KEY]: cfg });
          savedCache = null;
          const saved = await fetchSaved(true);
          void broadcastSaved(saved);
          return { tagsCount: tags.length };
        }

        case 'GET_SAVED':
          return fetchSaved(Boolean(message.force));

        case 'GET_TAGS': {
          const cfg = await getConfig();
          if (!cfg) throw new Error('Configure your Unrot instance URL and API key in the extension popup first.');
          const { tags } = await apiRequest<{ tags: Tag[] }>(cfg, 'tags');
          return tags;
        }

        case 'CREATE_TAG': {
          const cfg = await getConfig();
          if (!cfg) throw new Error('Unrot extension is not configured.');
          const { tag } = await apiRequest<{ tag: Tag }>(cfg, 'tags', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: message.name, color: message.color }),
          });
          return tag;
        }

        case 'FETCH_MEDIA': {
          const url = String(message.url ?? '');
          const response = await fetch(url);
          if (!response.ok) throw new Error(`Media download failed (${response.status}).`);
          const buffer = await response.arrayBuffer();
          return {
            base64: arrayBufferToBase64(buffer),
            contentType: response.headers.get('content-type') ?? 'application/octet-stream',
          };
        }

        case 'COBALT_FALLBACK': {
          const cfg = await getConfig();
          if (!cfg) throw new Error('Unrot extension is not configured.');
          const { files } = await apiRequest<{ files: { url: string; type?: 'image' | 'video' }[] }>(cfg, 'cobalt', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: message.postUrl }),
          });
          return files;
        }

        case 'UPLOAD_MEDIA': {
          const cfg = await getConfig();
          if (!cfg) throw new Error('Unrot extension is not configured.');
          const bytes = base64ToArrayBuffer(String(message.base64 ?? ''));
          return apiRequest<{ key: string; hash: string; bytes: number; mime: string }>(cfg, 'media', {
            method: 'POST',
            headers: { 'Content-Type': String(message.mime ?? 'application/octet-stream') },
            body: bytes,
          });
        }

        case 'SAVE_POST': {
          const cfg = await getConfig();
          if (!cfg) throw new Error('Unrot extension is not configured.');
          await apiRequest(cfg, 'posts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(message.payload),
          });
          savedCache = null;
          const saved = await fetchSaved(true);
          void broadcastSaved(saved);
          return { ok: true };
        }

        case 'UPDATE_POST': {
          const cfg = await getConfig();
          if (!cfg) throw new Error('Unrot extension is not configured.');
          await apiRequest(cfg, `posts/${encodeURIComponent(String(message.id))}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(message.payload),
          });
          savedCache = null;
          const saved = await fetchSaved(true);
          void broadcastSaved(saved);
          return { ok: true };
        }

        default:
          throw new Error(`Unknown message type: ${String(message.type)}`);
      }
    };

    handle()
      .then(data => sendResponse({ ok: true, data }))
      .catch((error: unknown) =>
        sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) }),
      );
    return true;
  });
});
