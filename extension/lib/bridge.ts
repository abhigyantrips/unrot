import type { ExtensionConfig, SavedSummary, Tag, TagColor } from './types';
import type { SaveFormBridge } from './ui-modal';

async function send<T>(message: Record<string, unknown>): Promise<T> {
  const response = (await browser.runtime.sendMessage(message)) as { ok: true; data: T } | { ok: false; error: string };
  if (!response) throw new Error('Extension background did not respond.');
  if (!response.ok) throw new Error(response.error);
  return response.data;
}

export const bg = {
  getConfig: () => send<ExtensionConfig | null>({ type: 'GET_CONFIG' }),
  saveConfig: (config: ExtensionConfig) => send<{ tagsCount: number }>({ type: 'SAVE_CONFIG', config }),
  getSaved: (force = false) => send<{ shortcodes: string[]; posts: SavedSummary[] }>({ type: 'GET_SAVED', force }),
  getTags: () => send<Tag[]>({ type: 'GET_TAGS' }),
  createTag: (name: string, color: TagColor) => send<Tag>({ type: 'CREATE_TAG', name, color }),
  fetchMedia: (url: string) => send<{ base64: string; contentType: string }>({ type: 'FETCH_MEDIA', url }),
  cobaltFallback: (postUrl: string) =>
    send<{ url: string; type?: 'image' | 'video' }[]>({ type: 'COBALT_FALLBACK', postUrl }),
  uploadMedia: (base64: string, mime: string) =>
    send<{ key: string; hash: string; bytes: number; mime: string }>({ type: 'UPLOAD_MEDIA', base64, mime }),
  savePost: (payload: Parameters<SaveFormBridge['savePost']>[0]) =>
    send<void>({ type: 'SAVE_POST', payload }),
  updatePost: (id: string, payload: { notes: string; tags: string[] }) =>
    send<void>({ type: 'UPDATE_POST', id, payload }),
};
