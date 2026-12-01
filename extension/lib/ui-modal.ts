import { COLORS, TAG_PALETTE, type AssetPayload, type ExtractedPost, type SavedSummary, type Tag, type TagColor } from './types';
import { arrayBufferToBase64, base64ToArrayBuffer, processMediaBytes } from './media-process';

export function createBookmarkCheckSvg(size = 20): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.1');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  for (const d of ['m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2Z', 'm9 10 2 2 4-4']) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

export function createBookmarkPlusSvg(size = 20): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  for (const d of ['m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z', 'M12 7v6', 'M9 10h6']) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

export interface SaveFormBridge {
  getTags: () => Promise<Tag[]>;
  createTag: (name: string, color: TagColor) => Promise<Tag>;
  fetchMedia: (url: string) => Promise<{ base64: string; contentType: string }>;
  cobaltFallback: (postUrl: string) => Promise<{ url: string; type?: 'image' | 'video' }[]>;
  uploadMedia: (base64: string, mime: string) => Promise<{ key: string; hash: string; bytes: number; mime: string }>;
  savePost: (payload: {
    id: string;
    source_url: string;
    creator: string;
    caption: string | null;
    source_date: string | null;
    notes: string;
    tags: string[];
    assets: AssetPayload[];
  }) => Promise<void>;
  updatePost: (id: string, payload: { notes: string; tags: string[] }) => Promise<void>;
}

export const SAVE_FORM_STYLES = `
  *, *::before, *::after { box-sizing: border-box; }
  .unrot-card {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: #fafaf9;
    color: #292524;
    border-radius: 18px;
    border: 1px solid #e7e5e4;
    box-shadow: 0 24px 64px rgba(28, 25, 23, 0.35);
    width: 100%;
    max-width: 400px;
    overflow: hidden;
  }
  .unrot-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 14px 16px;
    border-bottom: 1px solid #e7e5e4;
    background: #ffffff;
  }
  .unrot-brand {
    display: flex;
    align-items: center;
    gap: 8px;
    font-weight: 700;
    font-size: 15px;
    letter-spacing: -0.02em;
  }
  .unrot-dot { color: #b45309; }
  .unrot-meta { font-size: 12px; color: #78716c; margin-top: 2px; }
  .unrot-close {
    border: none;
    background: transparent;
    color: #78716c;
    cursor: pointer;
    width: 30px;
    height: 30px;
    border-radius: 999px;
    font-size: 18px;
    line-height: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .unrot-close:hover { background: #e7e5e4; color: #292524; }
  .unrot-body { padding: 16px; display: flex; flex-direction: column; gap: 14px; }
  .unrot-label { display: block; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.08em; color: #78716c; margin-bottom: 6px; }
  .unrot-input, .unrot-textarea {
    width: 100%;
    border: 1px solid #d6d3d1;
    border-radius: 12px;
    background: #ffffff;
    color: #292524;
    padding: 9px 12px;
    font-size: 13px;
    font-family: inherit;
    outline: none;
  }
  .unrot-input:focus, .unrot-textarea:focus { border-color: #b45309; box-shadow: 0 0 0 2px rgba(180, 83, 9, 0.15); }
  .unrot-textarea { resize: vertical; min-height: 86px; line-height: 1.45; }
  .unrot-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
  .unrot-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    border: none;
    border-radius: 999px;
    padding: 4px 10px;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    font-family: inherit;
  }
  .unrot-suggestions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 8px;
    max-height: 112px;
    overflow-y: auto;
  }
  .unrot-suggest-btn {
    border: 1px solid #d6d3d1;
    background: #ffffff;
    color: #44403c;
    border-radius: 999px;
    padding: 4px 10px;
    font-size: 12px;
    cursor: pointer;
    font-family: inherit;
  }
  .unrot-suggest-btn:hover { border-color: #78716c; background: #f5f5f4; }
  .unrot-create-row {
    margin-top: 8px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 10px;
    border-radius: 12px;
    background: #f5f5f4;
  }
  .unrot-colors { display: flex; gap: 5px; flex-wrap: wrap; }
  .unrot-color-dot {
    width: 16px;
    height: 16px;
    border-radius: 999px;
    border: 2px solid transparent;
    cursor: pointer;
    padding: 0;
  }
  .unrot-color-dot[aria-pressed="true"] { border-color: #292524; transform: scale(1.1); }
  .unrot-btn {
    border: none;
    border-radius: 999px;
    background: #292524;
    color: #fafaf9;
    padding: 10px 16px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    font-family: inherit;
    width: 100%;
    transition: background 140ms ease;
  }
  .unrot-btn:hover:not(:disabled) { background: #44403c; }
  .unrot-btn:disabled { opacity: 0.6; cursor: wait; }
  .unrot-btn-sm { width: auto; padding: 5px 11px; font-size: 12px; }
  .unrot-status {
    font-size: 12px;
    padding: 8px 10px;
    border-radius: 10px;
    background: #fef3c7;
    color: #78350f;
  }
  .unrot-status.error { background: #ffe4e6; color: #881337; }
  .unrot-status.ok { background: #d1fae5; color: #064e3b; }
  .unrot-badge-saved {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 11px;
    font-weight: 600;
    padding: 2px 8px;
    border-radius: 999px;
    background: #fef3c7;
    color: #92400e;
  }
`;

export function renderSaveForm(options: {
  container: HTMLElement;
  post: ExtractedPost;
  existing?: SavedSummary | null;
  bridge: SaveFormBridge;
  onClose?: () => void;
  onSaved?: () => void;
}) {
  const { container, post, existing, bridge, onClose, onSaved } = options;
  container.replaceChildren();

  const card = document.createElement('div');
  card.className = 'unrot-card';

  const head = document.createElement('div');
  head.className = 'unrot-head';
  const left = document.createElement('div');
  const brand = document.createElement('div');
  brand.className = 'unrot-brand';
  brand.innerHTML = `<span>unrot<span class="unrot-dot">.</span></span>`;
  if (existing) {
    const savedPill = document.createElement('span');
    savedPill.className = 'unrot-badge-saved';
    savedPill.append(createBookmarkCheckSvg(12), document.createTextNode('Saved'));
    brand.append(savedPill);
  }
  const meta = document.createElement('div');
  meta.className = 'unrot-meta';
  const countLabel = post.expected_count > 1 ? ` · ${post.expected_count} media` : '';
  meta.textContent = `${post.creator ? `@${post.creator}` : post.shortcode}${countLabel}`;
  left.append(brand, meta);
  head.append(left);

  if (onClose) {
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'unrot-close';
    closeBtn.setAttribute('aria-label', 'Close');
    closeBtn.textContent = '×';
    closeBtn.onclick = onClose;
    head.append(closeBtn);
  }

  const form = document.createElement('form');
  form.className = 'unrot-body';

  const statusEl = document.createElement('div');
  statusEl.className = 'unrot-status';
  statusEl.hidden = true;
  const setStatus = (text: string, kind: 'info' | 'error' | 'ok' = 'info') => {
    statusEl.textContent = text;
    statusEl.className = kind === 'info' ? 'unrot-status' : `unrot-status ${kind}`;
    statusEl.hidden = !text;
  };

  let allTags: Tag[] = [];
  const selectedIds = new Set<string>(existing?.tags ?? []);
  let selectedColor: TagColor = 'amber';

  const tagsSection = document.createElement('div');
  const tagsLabel = document.createElement('label');
  tagsLabel.className = 'unrot-label';
  tagsLabel.textContent = 'Tags';

  const chipsWrap = document.createElement('div');
  chipsWrap.className = 'unrot-chips';

  const tagInput = document.createElement('input');
  tagInput.type = 'text';
  tagInput.className = 'unrot-input';
  tagInput.placeholder = 'Search or create a tag…';
  tagInput.autocomplete = 'off';

  const suggestionsWrap = document.createElement('div');
  suggestionsWrap.className = 'unrot-suggestions';

  const createRow = document.createElement('div');
  createRow.className = 'unrot-create-row';
  createRow.hidden = true;

  tagsSection.append(tagsLabel, chipsWrap, tagInput, suggestionsWrap, createRow);

  const renderTags = () => {
    chipsWrap.replaceChildren();
    for (const tag of allTags.filter(t => selectedIds.has(t.id))) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'unrot-chip';
      const colors = TAG_PALETTE[tag.color] ?? TAG_PALETTE.stone;
      chip.style.background = colors.bg;
      chip.style.color = colors.text;
      chip.textContent = `${tag.name} ×`;
      chip.onclick = () => {
        selectedIds.delete(tag.id);
        renderTags();
      };
      chipsWrap.append(chip);
    }

    const query = tagInput.value.trim();
    const lower = query.toLowerCase();
    const matches = allTags.filter(
      t => !selectedIds.has(t.id) && (!lower || t.name.toLowerCase().includes(lower)),
    );
    suggestionsWrap.replaceChildren();
    for (const tag of matches.slice(0, 14)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'unrot-suggest-btn';
      btn.textContent = `+ ${tag.name}`;
      btn.onclick = () => {
        selectedIds.add(tag.id);
        tagInput.value = '';
        renderTags();
        tagInput.focus();
      };
      suggestionsWrap.append(btn);
    }

    const exact = allTags.some(t => t.name.toLowerCase() === lower);
    createRow.replaceChildren();
    if (query && !exact) {
      createRow.hidden = false;
      const dots = document.createElement('div');
      dots.className = 'unrot-colors';
      for (const c of COLORS) {
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.className = 'unrot-color-dot';
        dot.style.background = TAG_PALETTE[c].dot;
        dot.title = c;
        dot.setAttribute('aria-pressed', String(c === selectedColor));
        dot.onclick = () => {
          selectedColor = c;
          renderTags();
        };
        dots.append(dot);
      }
      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'unrot-btn unrot-btn-sm';
      addBtn.textContent = `+ "${query}"`;
      addBtn.onclick = async () => {
        addBtn.disabled = true;
        setStatus('');
        try {
          const created = await bridge.createTag(query, selectedColor);
          allTags.push(created);
          allTags.sort((a, b) => a.name.localeCompare(b.name));
          selectedIds.add(created.id);
          tagInput.value = '';
          renderTags();
          tagInput.focus();
        } catch (err) {
          setStatus((err as Error).message, 'error');
          addBtn.disabled = false;
        }
      };
      createRow.append(dots, addBtn);
    } else {
      createRow.hidden = true;
    }
  };

  tagInput.oninput = renderTags;
  tagInput.onkeydown = event => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const first = suggestionsWrap.querySelector<HTMLButtonElement>('button');
    if (first) first.click();
    else createRow.querySelector<HTMLButtonElement>('.unrot-btn-sm')?.click();
  };

  const noteSection = document.createElement('div');
  const noteLabel = document.createElement('label');
  noteLabel.className = 'unrot-label';
  noteLabel.textContent = 'Note (optional, Markdown)';
  const noteInput = document.createElement('textarea');
  noteInput.className = 'unrot-textarea';
  noteInput.placeholder = 'Why is this worth keeping?';
  noteInput.value = existing?.notes ?? '';
  noteSection.append(noteLabel, noteInput);

  const submitBtn = document.createElement('button');
  submitBtn.type = 'submit';
  submitBtn.className = 'unrot-btn';
  submitBtn.textContent = existing ? 'Update saved post' : 'Save to Unrot';

  form.append(statusEl, tagsSection, noteSection, submitBtn);

  form.onsubmit = async event => {
    event.preventDefault();
    submitBtn.disabled = true;
    setStatus('');

    try {
      if (existing) {
        setStatus('Updating post…');
        await bridge.updatePost(existing.id, {
          notes: noteInput.value,
          tags: [...selectedIds],
        });
        setStatus('Updated!', 'ok');
        onSaved?.();
        return;
      }

      let sources = post.media.filter(m => Boolean(m.url));
      if (!sources.length || (post.expected_count > 0 && sources.length < post.expected_count)) {
        setStatus('Fetching media links via Cobalt…');
        const cobaltFiles = await bridge.cobaltFallback(post.source_url);
        sources = cobaltFiles.map(f => ({ url: f.url, type: f.type ?? 'image', width: 0, height: 0 }));
      }
      if (!sources.length) throw new Error('No downloadable media found for this post.');

      const assets: AssetPayload[] = [];
      const downloadAndUpload = async (list: typeof sources) => {
        for (let i = 0; i < list.length; i++) {
          const item = list[i]!;
          setStatus(`Downloading media ${i + 1} / ${list.length}…`);
          const fetched = await bridge.fetchMedia(item.url);
          setStatus(`Processing media ${i + 1} / ${list.length}…`);
          const processed = await processMediaBytes(
            base64ToArrayBuffer(fetched.base64),
            fetched.contentType,
            item.type,
          );
          setStatus(`Uploading media ${i + 1} / ${list.length}…`);
          const [orig, prev] = await Promise.all([
            bridge.uploadMedia(arrayBufferToBase64(processed.originalBytes), processed.originalMime),
            bridge.uploadMedia(arrayBufferToBase64(processed.previewBytes), processed.previewMime),
          ]);
          assets.push({
            position: i,
            key: orig.key,
            preview_key: prev.key,
            type: processed.type,
            mime: orig.mime,
            width: processed.width,
            height: processed.height,
            hash: orig.hash,
            bytes: orig.bytes,
          });
        }
      };

      try {
        await downloadAndUpload(sources);
      } catch (directError) {
        // Fallback to Cobalt if direct Instagram CDN URLs failed/expired.
        assets.length = 0;
        setStatus('Retrying media via Cobalt…');
        try {
          const cobaltFiles = await bridge.cobaltFallback(post.source_url);
          await downloadAndUpload(
            cobaltFiles.map(f => ({ url: f.url, type: f.type ?? 'image', width: 0, height: 0 })),
          );
        } catch (cobaltError) {
          throw new Error(
            `${(directError as Error).message} (Cobalt fallback: ${(cobaltError as Error).message})`,
          );
        }
      }

      setStatus('Saving to archive…');
      await bridge.savePost({
        id: post.id,
        source_url: post.source_url,
        creator: post.creator,
        caption: post.caption,
        source_date: post.source_date,
        notes: noteInput.value,
        tags: [...selectedIds],
        assets,
      });

      setStatus('Saved to Unrot!', 'ok');
      onSaved?.();
    } catch (err) {
      setStatus((err as Error).message, 'error');
      submitBtn.disabled = false;
    }
  };

  card.append(head, form);
  container.append(card);

  // Load tags asynchronously
  bridge
    .getTags()
    .then(tags => {
      allTags = tags;
      renderTags();
      tagInput.focus();
    })
    .catch(err => setStatus((err as Error).message, 'error'));
}
