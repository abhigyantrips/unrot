import { bg } from '../../lib/bridge';
import { extractShortcodeFromUrl } from '../../lib/instagram';
import type { ExtractedPost } from '../../lib/types';
import { renderSaveForm, SAVE_FORM_STYLES } from '../../lib/ui-modal';

const styleEl = document.createElement('style');
styleEl.textContent = `
  ${SAVE_FORM_STYLES}
  .unrot-card { border: none; border-radius: 0; box-shadow: none; max-width: none; }
`;
document.head.append(styleEl);

const app = document.querySelector<HTMLElement>('#app')!;

function renderSettings(initialUrl = 'https://unrot.abhi.now', initialKey = '', onDone?: () => void) {
  app.replaceChildren();
  const shell = document.createElement('div');
  shell.className = 'popup-shell';

  const header = document.createElement('div');
  header.className = 'popup-header';
  header.innerHTML = `<div class="popup-brand">unrot<span>.</span></div>`;
  if (onDone) {
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'popup-link-btn';
    back.textContent = 'Back';
    back.onclick = onDone;
    header.append(back);
  }

  const intro = document.createElement('p');
  intro.className = 'popup-muted';
  intro.textContent = 'Connect your Unrot instance URL and API key to save Instagram posts & reels directly.';

  const status = document.createElement('div');
  status.className = 'unrot-status';
  status.hidden = true;
  const setStatus = (text: string, kind: 'info' | 'error' | 'ok' = 'info') => {
    status.textContent = text;
    status.className = kind === 'info' ? 'unrot-status' : `unrot-status ${kind}`;
    status.hidden = !text;
  };

  const form = document.createElement('form');
  form.style.display = 'flex';
  form.style.flexDirection = 'column';
  form.style.gap = '12px';

  const urlField = document.createElement('div');
  const urlLabel = document.createElement('label');
  urlLabel.className = 'unrot-label';
  urlLabel.textContent = 'Instance URL';
  const urlInput = document.createElement('input');
  urlInput.type = 'url';
  urlInput.required = true;
  urlInput.className = 'unrot-input';
  urlInput.placeholder = 'https://unrot.abhi.now';
  urlInput.value = initialUrl;
  urlField.append(urlLabel, urlInput);

  const keyField = document.createElement('div');
  const keyLabel = document.createElement('label');
  keyLabel.className = 'unrot-label';
  keyLabel.textContent = 'API Key';
  const keyInput = document.createElement('input');
  keyInput.type = 'password';
  keyInput.required = true;
  keyInput.className = 'unrot-input';
  keyInput.placeholder = 'Bearer API key configured in Worker env';
  keyInput.value = initialKey;
  keyField.append(keyLabel, keyInput);

  const saveBtn = document.createElement('button');
  saveBtn.type = 'submit';
  saveBtn.className = 'unrot-btn';
  saveBtn.textContent = 'Test & Save';

  form.append(status, urlField, keyField, saveBtn);
  form.onsubmit = async event => {
    event.preventDefault();
    saveBtn.disabled = true;
    setStatus('Checking connection…');
    try {
      const result = await bg.saveConfig({ instanceUrl: urlInput.value, apiKey: keyInput.value });
      setStatus(`Connected! (${result.tagsCount} tags available)`, 'ok');
      setTimeout(() => void boot(), 500);
    } catch (err) {
      setStatus((err as Error).message, 'error');
      saveBtn.disabled = false;
    }
  };

  shell.append(header, intro, form);
  app.append(shell);
}

async function boot() {
  app.innerHTML = `<div class="popup-shell"><p class="popup-muted">Loading…</p></div>`;
  const cfg = await bg.getConfig();
  if (!cfg) {
    renderSettings();
    return;
  }

  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  const tabUrl = tab?.url ?? '';
  const shortcode = /instagram\.com\//.test(tabUrl) ? extractShortcodeFromUrl(tabUrl) : null;

  if (shortcode && tab?.id !== undefined) {
    try {
      const extracted = (await browser.tabs.sendMessage(tab.id, {
        type: 'EXTRACT_CURRENT_POST',
      })) as { ok: true; data: ExtractedPost } | { ok: false; error: string };

      if (!extracted?.ok) throw new Error(extracted?.error ?? 'Could not read Instagram post from this tab.');

      const saved = await bg.getSaved();
      const existing = saved.posts.find(p => p.shortcode === shortcode) ?? null;

      app.replaceChildren();
      const formHost = document.createElement('div');
      renderSaveForm({
        container: formHost,
        post: extracted.data,
        existing,
        bridge: bg,
        onSaved: () => setTimeout(() => window.close(), 700),
      });

      const footer = document.createElement('div');
      footer.className = 'popup-shell';
      footer.style.paddingTop = '0';
      const row = document.createElement('div');
      row.className = 'popup-footer';
      const openLink = document.createElement('a');
      openLink.href = cfg.instanceUrl;
      openLink.target = '_blank';
      openLink.rel = 'noopener noreferrer';
      openLink.className = 'popup-link-btn';
      openLink.textContent = 'Open archive ↗';
      const settingsBtn = document.createElement('button');
      settingsBtn.type = 'button';
      settingsBtn.className = 'popup-link-btn';
      settingsBtn.textContent = 'Settings';
      settingsBtn.onclick = () => renderSettings(cfg.instanceUrl, cfg.apiKey, () => void boot());
      row.append(openLink, settingsBtn);
      footer.append(row);

      app.append(formHost, footer);
      return;
    } catch (err) {
      app.replaceChildren();
      const shell = document.createElement('div');
      shell.className = 'popup-shell';
      shell.innerHTML = `<div class="popup-header"><div class="popup-brand">unrot<span>.</span></div></div>`;
      const msg = document.createElement('div');
      msg.className = 'unrot-status error';
      msg.textContent = `${(err as Error).message} Refresh the Instagram tab and try again.`;
      const settingsBtn = document.createElement('button');
      settingsBtn.type = 'button';
      settingsBtn.className = 'popup-link-btn';
      settingsBtn.textContent = 'Settings';
      settingsBtn.onclick = () => renderSettings(cfg.instanceUrl, cfg.apiKey, () => void boot());
      shell.append(msg, settingsBtn);
      app.append(shell);
      return;
    }
  }

  // Non-post tab: show connected summary + archive link + settings
  app.replaceChildren();
  const shell = document.createElement('div');
  shell.className = 'popup-shell';

  const header = document.createElement('div');
  header.className = 'popup-header';
  header.innerHTML = `<div class="popup-brand">unrot<span>.</span></div>`;
  const settingsBtn = document.createElement('button');
  settingsBtn.type = 'button';
  settingsBtn.className = 'popup-link-btn';
  settingsBtn.textContent = 'Settings';
  settingsBtn.onclick = () => renderSettings(cfg.instanceUrl, cfg.apiKey, () => void boot());
  header.append(settingsBtn);

  const info = document.createElement('p');
  info.className = 'popup-muted';
  info.textContent = 'Open any Instagram post or reel to save it to Unrot—or click the Unrot button directly on Instagram.';

  const countEl = document.createElement('p');
  countEl.className = 'popup-muted';
  countEl.style.fontSize = '12px';
  countEl.textContent = 'Checking archive…';

  const openBtn = document.createElement('a');
  openBtn.href = cfg.instanceUrl;
  openBtn.target = '_blank';
  openBtn.rel = 'noopener noreferrer';
  openBtn.className = 'unrot-btn';
  openBtn.style.textAlign = 'center';
  openBtn.style.textDecoration = 'none';
  openBtn.textContent = 'Open Unrot archive ↗';

  shell.append(header, info, countEl, openBtn);
  app.append(shell);

  bg.getSaved(true)
    .then(data => {
      countEl.textContent = `Connected to ${cfg.instanceUrl} · ${data.shortcodes.length} saved posts`;
    })
    .catch(err => {
      countEl.textContent = `Connection issue: ${(err as Error).message}`;
      countEl.style.color = '#881337';
    });
}

void boot();
