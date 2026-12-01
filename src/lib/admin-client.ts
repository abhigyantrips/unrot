import { COLORS, tagClass, type Post, type Tag, type TagColor } from './types';
import { element } from './dom';
import { authClient } from './auth-client';

export function isAdmin(): boolean {
  return document.body.dataset.admin === 'true';
}

async function adminApi<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/admin/${path}`, {
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
    cache: 'no-store',
  });
  const data = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(data.error ?? `Request failed (${response.status}).`);
  return data;
}

export async function fetchAdminTags(): Promise<Tag[]> {
  const { tags } = await adminApi<{ tags: Tag[] }>('tags');
  return tags;
}

export function openInlineDelete(
  detail: HTMLElement,
  post: Post,
  onDeleted: () => void,
) {
  const existing = detail.querySelector('.admin-confirm');
  if (existing) {
    existing.remove();
    return;
  }
  const box = element('div', 'admin-confirm rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-950 space-y-3');
  box.setAttribute('role', 'alert');
  box.append(element('p', '', 'Remove this post from the public archive?'));
  const errorNode = element('p', 'text-xs text-rose-700');
  errorNode.hidden = true;
  const row = element('div', 'flex items-center gap-2');
  const confirmBtn = element('button', 'rounded-full bg-rose-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-rose-800', 'Delete');
  confirmBtn.type = 'button';
  const cancelBtn = element('button', 'rounded-full border border-stone-300 bg-white px-4 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100', 'Cancel');
  cancelBtn.type = 'button';
  cancelBtn.onclick = () => box.remove();
  confirmBtn.onclick = async () => {
    confirmBtn.disabled = true;
    errorNode.hidden = true;
    try {
      await adminApi(`posts/${encodeURIComponent(post.id)}`, { method: 'DELETE' });
      onDeleted();
    } catch (err) {
      errorNode.textContent = (err as Error).message;
      errorNode.hidden = false;
      confirmBtn.disabled = false;
    }
  };
  row.append(confirmBtn, cancelBtn);
  box.append(errorNode, row);
  const header = detail.querySelector('.post-author-row');
  if (header) header.insertAdjacentElement('afterend', box);
  else detail.prepend(box);
}

export async function openInlineEditor(
  detail: HTMLElement,
  post: Post,
  callbacks: { onSaved: (post: Post, notesHtml: string) => void; onCancel: () => void },
) {
  if (detail.querySelector('.admin-edit-form')) {
    callbacks.onCancel();
    return;
  }
  detail.querySelector('.admin-confirm')?.remove();
  // Hide non-header sections while editing
  const hiddenSections: HTMLElement[] = [];
  for (const child of [...detail.children]) {
    if (child instanceof HTMLElement && !child.classList.contains('post-author-row')) {
      child.hidden = true;
      hiddenSections.push(child);
    }
  }
  const restore = () => {
    form.remove();
    hiddenSections.forEach(s => { s.hidden = false; });
  };

  const form = element('form', 'admin-edit-form space-y-5');
  const status = element('p', 'rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-800');
  status.setAttribute('role', 'alert');
  status.hidden = true;

  let allTags: Tag[] = [];
  const selectedIds = new Set(post.tags.map(t => t.id));
  let newColor: TagColor = 'amber';

  const tagsField = element('div', 'space-y-2');
  tagsField.append(element('label', 'post-section-label block', 'Tags'));
  const selectedWrap = element('div', 'flex flex-wrap gap-1.5');
  const searchInput = element('input', 'w-full text-sm');
  searchInput.type = 'search';
  searchInput.placeholder = 'Filter or create a tag…';
  searchInput.setAttribute('aria-label', 'Filter or create a tag');
  const suggestions = element('div', 'flex flex-wrap gap-1.5');
  const createRow = element('div', 'flex flex-wrap items-center gap-2 pt-1');
  createRow.hidden = true;
  tagsField.append(selectedWrap, searchInput, suggestions, createRow);

  const renderTags = () => {
    selectedWrap.replaceChildren();
    for (const tag of allTags.filter(t => selectedIds.has(t.id))) {
      const chip = element('button', `tag ${tagClass[tag.color] ?? tagClass.stone} hover:opacity-80`, `${tag.name} ×`);
      chip.type = 'button';
      chip.onclick = () => { selectedIds.delete(tag.id); renderTags(); };
      selectedWrap.append(chip);
    }
    const query = searchInput.value.trim();
    const lower = query.toLowerCase();
    const matches = allTags.filter(t => !selectedIds.has(t.id) && (!lower || t.name.toLowerCase().includes(lower)));
    suggestions.replaceChildren();
    for (const tag of matches.slice(0, 16)) {
      const chip = element('button', `tag border border-stone-300 bg-white text-stone-700 hover:border-stone-500`, `+ ${tag.name}`);
      chip.type = 'button';
      chip.onclick = () => { selectedIds.add(tag.id); searchInput.value = ''; renderTags(); };
      suggestions.append(chip);
    }
    const exactMatch = allTags.some(t => t.name.toLowerCase() === lower);
    createRow.replaceChildren();
    if (query && !exactMatch) {
      createRow.hidden = false;
      const colorSelect = element('select', 'text-xs py-1 px-2');
      for (const c of COLORS) {
        const opt = element('option', '', c);
        opt.value = c;
        if (c === newColor) opt.selected = true;
        colorSelect.append(opt);
      }
      colorSelect.onchange = () => { newColor = colorSelect.value as TagColor; };
      const addBtn = element('button', 'rounded-full bg-stone-800 px-3 py-1 text-xs font-medium text-white', `Create "${query}"`);
      addBtn.type = 'button';
      addBtn.onclick = async () => {
        addBtn.disabled = true;
        status.hidden = true;
        try {
          const { tag } = await adminApi<{ tag: Tag }>('tags', {
            method: 'POST',
            body: JSON.stringify({ name: query, color: newColor }),
          });
          allTags.push(tag);
          allTags.sort((a, b) => a.name.localeCompare(b.name));
          selectedIds.add(tag.id);
          searchInput.value = '';
          renderTags();
        } catch (err) {
          status.textContent = (err as Error).message;
          status.hidden = false;
          addBtn.disabled = false;
        }
      };
      createRow.append(colorSelect, addBtn);
    } else {
      createRow.hidden = true;
    }
  };

  searchInput.oninput = renderTags;
  searchInput.onkeydown = event => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const firstSuggestion = suggestions.querySelector<HTMLButtonElement>('button');
    if (firstSuggestion) firstSuggestion.click();
    else createRow.querySelector<HTMLButtonElement>('button')?.click();
  };

  const notesField = element('div', 'space-y-2');
  const notesLabel = element('label', 'post-section-label block', "Curator's note");
  notesLabel.htmlFor = `edit-notes-${post.id}`;
  const notesInput = element('textarea', 'w-full text-sm leading-relaxed');
  notesInput.id = `edit-notes-${post.id}`;
  notesInput.rows = 6;
  notesInput.value = post.notes;
  notesInput.placeholder = 'Markdown notes (optional)';
  notesField.append(notesLabel, notesInput);

  const actions = element('div', 'flex items-center gap-2');
  const saveBtn = element('button', 'button py-2 text-xs', 'Save changes');
  saveBtn.type = 'submit';
  const cancelBtn = element('button', 'button-secondary py-2 text-xs', 'Cancel');
  cancelBtn.type = 'button';
  cancelBtn.onclick = () => { restore(); callbacks.onCancel(); };
  actions.append(saveBtn, cancelBtn);

  form.append(status, tagsField, notesField, actions);
  form.onsubmit = async event => {
    event.preventDefault();
    saveBtn.disabled = true;
    status.hidden = true;
    try {
      const result = await adminApi<{ post: Post; notesHtml: string }>(`posts/${encodeURIComponent(post.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ notes: notesInput.value, tags: [...selectedIds] }),
      });
      callbacks.onSaved(result.post, result.notesHtml);
    } catch (err) {
      status.textContent = (err as Error).message;
      status.hidden = false;
      saveBtn.disabled = false;
    }
  };

  detail.append(form);
  try {
    allTags = await fetchAdminTags();
    renderTags();
  } catch (err) {
    status.textContent = (err as Error).message;
    status.hidden = false;
  }
}

export function mountAdminFooter() {
  if (!isAdmin()) return;
  document.querySelector<HTMLButtonElement>('#admin-sign-out')?.addEventListener('click', async () => {
    await authClient.signOut();
    location.reload();
  });

  const tagsBtn = document.querySelector<HTMLButtonElement>('#admin-manage-tags');
  const dialog = document.querySelector<HTMLDialogElement>('#admin-tags-dialog');
  if (!tagsBtn || !dialog) return;

  const notice = dialog.querySelector<HTMLElement>('#admin-tags-notice')!;
  const list = dialog.querySelector<HTMLElement>('#admin-tags-list')!;
  const form = dialog.querySelector<HTMLFormElement>('#admin-tag-form')!;
  const idInput = dialog.querySelector<HTMLInputElement>('#admin-tag-id')!;
  const nameInput = dialog.querySelector<HTMLInputElement>('#admin-tag-name')!;
  const colorSelect = dialog.querySelector<HTMLSelectElement>('#admin-tag-color')!;
  const mergeForm = dialog.querySelector<HTMLFormElement>('#admin-merge-form')!;
  const mergeFrom = dialog.querySelector<HTMLSelectElement>('#admin-merge-from')!;
  const mergeInto = dialog.querySelector<HTMLSelectElement>('#admin-merge-into')!;

  const showNotice = (msg: string) => { notice.textContent = msg; notice.hidden = !msg; };

  const refresh = async () => {
    const tags = await fetchAdminTags();
    list.replaceChildren();
    for (const tag of tags) {
      const btn = element('button', `tag ${tagClass[tag.color] ?? tagClass.stone}`, `${tag.name} · edit`);
      btn.type = 'button';
      btn.onclick = () => { idInput.value = tag.id; nameInput.value = tag.name; colorSelect.value = tag.color; nameInput.focus(); };
      list.append(btn);
    }
    for (const select of [mergeFrom, mergeInto]) {
      select.replaceChildren();
      for (const tag of tags) {
        const opt = element('option', '', tag.name);
        opt.value = tag.id;
        select.append(opt);
      }
    }
  };

  tagsBtn.addEventListener('click', async () => {
    showNotice('');
    dialog.showModal();
    try { await refresh(); } catch (err) { showNotice((err as Error).message); }
  });
  dialog.querySelector('#admin-tags-close')?.addEventListener('click', () => dialog.close());
  dialog.querySelector('#admin-tag-reset')?.addEventListener('click', () => { form.reset(); idInput.value = ''; });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    showNotice('');
    try {
      const payload = { name: nameInput.value, color: colorSelect.value };
      if (idInput.value) {
        await adminApi(`tags/${encodeURIComponent(idInput.value)}`, { method: 'PATCH', body: JSON.stringify(payload) });
      } else {
        await adminApi('tags', { method: 'POST', body: JSON.stringify(payload) });
      }
      form.reset();
      idInput.value = '';
      await refresh();
    } catch (err) { showNotice((err as Error).message); }
  });
  mergeForm.addEventListener('submit', async event => {
    event.preventDefault();
    showNotice('');
    try {
      await adminApi('tags/merge', { method: 'POST', body: JSON.stringify({ from: mergeFrom.value, into: mergeInto.value }) });
      await refresh();
    } catch (err) { showNotice((err as Error).message); }
  });
}
