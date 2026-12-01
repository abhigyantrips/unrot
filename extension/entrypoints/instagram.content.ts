import { bg } from '../lib/bridge';
import { extractShortcodeFromUrl, fetchInstagramPost } from '../lib/instagram';
import type { SavedSummary } from '../lib/types';
import {
  createBookmarkCheckSvg,
  createBookmarkPlusSvg,
  renderSaveForm,
  SAVE_FORM_STYLES,
} from '../lib/ui-modal';

const PAGE_STYLES = `
  .unrot-saved-badge {
    position: absolute;
    top: 8px;
    left: 8px;
    z-index: 5;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: 999px;
    background: rgba(254, 243, 199, 0.94);
    color: #92400e;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.28);
    pointer-events: none;
  }
  .unrot-action-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    border: none;
    border-radius: 999px;
    background: transparent;
    color: inherit;
    cursor: pointer;
    padding: 0;
    transition: opacity 120ms ease, transform 120ms ease, color 120ms ease;
  }
  .unrot-action-btn svg { pointer-events: none; }
  .unrot-action-btn:hover { opacity: 0.72; }
  .unrot-action-btn:active { transform: scale(0.92); }
  .unrot-action-btn[data-saved="true"] {
    color: #d97706 !important;
  }
`;

export default defineContentScript({
  matches: ['*://*.instagram.com/*'],
  runAt: 'document_idle',
  main() {
    let savedByShortcode = new Map<string, SavedSummary>();
    let modalHost: HTMLElement | null = null;
    let rafPending = false;

    const injectPageStyles = () => {
      if (document.getElementById('unrot-ig-styles')) return;
      const style = document.createElement('style');
      style.id = 'unrot-ig-styles';
      style.textContent = PAGE_STYLES;
      document.head.append(style);
    };

    const closeModal = () => {
      modalHost?.remove();
      modalHost = null;
    };

    const openSaveModal = async (shortcode: string) => {
      closeModal();
      const host = document.createElement('div');
      host.id = 'unrot-modal-host';
      host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;';
      const shadow = host.attachShadow({ mode: 'open' });

      const style = document.createElement('style');
      style.textContent = `
        ${SAVE_FORM_STYLES}
        .unrot-backdrop {
          position: fixed;
          inset: 0;
          background: rgba(28, 25, 23, 0.6);
          backdrop-filter: blur(4px);
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 16px;
        }
        .unrot-loading {
          padding: 28px 24px;
          text-align: center;
          font-size: 13px;
          color: #57534e;
        }
      `;

      const backdrop = document.createElement('div');
      backdrop.className = 'unrot-backdrop';
      backdrop.addEventListener('click', event => {
        if (event.target === backdrop) closeModal();
      });

      const slot = document.createElement('div');
      slot.style.width = '100%';
      slot.style.maxWidth = '400px';
      slot.innerHTML = `<div class="unrot-card"><div class="unrot-loading">Loading Instagram post…</div></div>`;
      backdrop.append(slot);
      shadow.append(style, backdrop);
      document.body.append(host);
      modalHost = host;

      const onKey = (event: KeyboardEvent) => {
        if (event.key === 'Escape') {
          closeModal();
          window.removeEventListener('keydown', onKey);
        }
      };
      window.addEventListener('keydown', onKey);

      try {
        const post = await fetchInstagramPost(shortcode);
        const existing = savedByShortcode.get(shortcode) ?? null;
        renderSaveForm({
          container: slot,
          post,
          existing,
          bridge: bg,
          onClose: () => {
            closeModal();
            window.removeEventListener('keydown', onKey);
          },
          onSaved: () => {
            setTimeout(() => {
              closeModal();
              window.removeEventListener('keydown', onKey);
            }, 650);
          },
        });
      } catch (err) {
        slot.innerHTML = `<div class="unrot-card"><div class="unrot-loading" style="color:#881337">${(err as Error).message}</div></div>`;
      }
    };

    const resolveShortcodeForElement = (el: Element): string | null => {
      const fromUrl = extractShortcodeFromUrl(location.href);
      const scope = el.closest('article, div[role="dialog"]');
      if (scope) {
        const link = scope.querySelector<HTMLAnchorElement>(
          'a[href*="/p/"], a[href*="/reel/"], a[href*="/reels/"]',
        );
        const fromLink = link ? extractShortcodeFromUrl(link.href) : null;
        if (fromLink) return fromLink;
      }
      return fromUrl;
    };

    const updateButtonAppearance = (btn: HTMLButtonElement, saved: boolean) => {
      const target = String(saved);
      // Avoid unnecessary DOM replacement (which would re-trigger MutationObserver and swallow clicks).
      if (btn.dataset.saved === target && btn.childElementCount > 0) return;
      btn.dataset.saved = target;
      btn.title = saved ? 'Saved in Unrot (click to edit)' : 'Save to Unrot';
      btn.setAttribute('aria-label', btn.title);
      btn.replaceChildren(saved ? createBookmarkCheckSvg(22) : createBookmarkPlusSvg(22));
    };

    const annotateGridLinks = () => {
      const links = document.querySelectorAll<HTMLAnchorElement>(
        'a[href*="/p/"], a[href*="/reel/"], a[href*="/reels/"]',
      );
      for (const link of links) {
        const shortcode = extractShortcodeFromUrl(link.href);
        if (!shortcode) continue;
        // Only decorate visual tiles (grid items that contain an image/canvas/video preview)
        const hasThumbnail = Boolean(link.querySelector('img, video'));
        if (!hasThumbnail) continue;

        const isSaved = savedByShortcode.has(shortcode);
        const existing = link.querySelector<HTMLElement>(':scope > .unrot-saved-badge');
        if (isSaved && !existing) {
          if (getComputedStyle(link).position === 'static') {
            link.style.position = 'relative';
          }
          const badge = document.createElement('span');
          badge.className = 'unrot-saved-badge';
          badge.title = 'Saved in Unrot';
          badge.append(createBookmarkCheckSvg(16));
          link.append(badge);
        } else if (!isSaved && existing) {
          existing.remove();
        }
      }
    };

    const injectActionButtons = () => {
      // Instagram's native Save / Remove bookmark icon sits in the action bar of posts, modals, and reels.
      const saveIcons = document.querySelectorAll<SVGElement>(
        'svg[aria-label="Save"], svg[aria-label="Remove"]',
      );
      for (const svg of saveIcons) {
        const nativeBtn = svg.closest<HTMLElement>('button, [role="button"]');
        if (!nativeBtn) continue;
        const barItem = nativeBtn.parentElement;
        if (!barItem || !barItem.parentElement) continue;

        const shortcode = resolveShortcodeForElement(nativeBtn);
        if (!shortcode) continue;

        const isSaved = savedByShortcode.has(shortcode);
        const container = barItem.parentElement;
        let unrotBtn = container.querySelector<HTMLButtonElement>(':scope > button.unrot-action-btn');

        if (!unrotBtn) {
          unrotBtn = document.createElement('button');
          unrotBtn.type = 'button';
          unrotBtn.className = 'unrot-action-btn';
          unrotBtn.dataset.shortcode = shortcode;
          unrotBtn.addEventListener('click', event => {
            event.preventDefault();
            event.stopPropagation();
            const activeCode = unrotBtn!.dataset.shortcode || resolveShortcodeForElement(unrotBtn!);
            if (activeCode) void openSaveModal(activeCode);
          });
          barItem.insertAdjacentElement('beforebegin', unrotBtn);
        } else if (unrotBtn.dataset.shortcode !== shortcode) {
          unrotBtn.dataset.shortcode = shortcode;
        }
        updateButtonAppearance(unrotBtn, isSaved);
      }
    };

    const scan = () => {
      rafPending = false;
      injectPageStyles();
      annotateGridLinks();
      injectActionButtons();
    };

    const scheduleScan = () => {
      if (rafPending) return;
      rafPending = true;
      requestAnimationFrame(scan);
    };

    const isOwnMutation = (records: MutationRecord[]) =>
      records.every(record => {
        const target = record.target;
        if (target instanceof Element && target.closest('.unrot-action-btn, .unrot-saved-badge, #unrot-modal-host')) {
          return true;
        }
        const nodes = [...record.addedNodes, ...record.removedNodes];
        return (
          nodes.length > 0 &&
          nodes.every(
            node =>
              node instanceof Element &&
              (node.matches('.unrot-action-btn, .unrot-saved-badge, #unrot-modal-host') ||
                node.id === 'unrot-ig-styles'),
          )
        );
      });

    const setSavedList = (posts: SavedSummary[]) => {
      savedByShortcode = new Map(posts.map(p => [p.shortcode, p]));
      scheduleScan();
    };

    // Initial load of saved shortcodes from Unrot instance
    bg.getSaved()
      .then(data => setSavedList(data.posts))
      .catch(() => {
        // Extension may not be configured yet; still inject Unrot buttons.
        scheduleScan();
      });

    // Listen for live updates when posts are saved & respond to popup extraction requests
    browser.runtime.onMessage.addListener((message: Record<string, unknown>, _sender, sendResponse) => {
      if (message.type === 'UNROT_SAVED_UPDATED') {
        const data = message.data as { posts: SavedSummary[] };
        setSavedList(data.posts);
        return;
      }
      if (message.type === 'EXTRACT_CURRENT_POST') {
        const shortcode = extractShortcodeFromUrl(location.href);
        if (!shortcode) {
          sendResponse({ ok: false, error: 'Open an Instagram post or reel first.' });
          return;
        }
        fetchInstagramPost(shortcode)
          .then(post => sendResponse({ ok: true, data: post }))
          .catch((err: unknown) =>
            sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }),
          );
        return true;
      }
    });

    const observer = new MutationObserver(records => {
      if (!isOwnMutation(records)) scheduleScan();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('popstate', scheduleScan);
    scheduleScan();
  },
});
