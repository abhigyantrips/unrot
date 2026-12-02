import { bg } from '../lib/bridge';
import { extractShortcodeFromUrl, fetchInstagramPost } from '../lib/instagram';
import type { SavedSummary } from '../lib/types';
import {
  createBookmarkCheckSvg,
  createBookmarkPlusSvg,
  renderSaveForm,
  SAVE_FORM_STYLES,
} from '../lib/ui-modal';

const SAVED_BADGE_ICON_URI = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#92400e" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2Z"/><path d="m9 10 2 2 4-4"/></svg>',
)}`;

const PAGE_STYLES = `
  a[data-unrot-saved="1"] {
    position: relative !important;
  }
  a[data-unrot-saved="1"]::after {
    content: "";
    position: absolute;
    top: 8px;
    left: 8px;
    z-index: 5;
    width: 28px;
    height: 28px;
    border-radius: 999px;
    background: rgba(254, 243, 199, 0.94) url("${SAVED_BADGE_ICON_URI}") center / 16px 16px no-repeat;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.28);
    pointer-events: none;
  }
  .unrot-collection-row {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    height: 50px;
    padding: 0 16px;
    border: none;
    background: transparent;
    color: inherit;
    font-family: inherit;
    font-size: 14px;
    line-height: 20px;
    font-weight: 400;
    text-align: left;
    cursor: pointer;
    box-sizing: border-box;
    transition: background 120ms ease;
  }
  .unrot-collection-row:hover {
    background: rgba(0, 0, 0, 0.05);
  }
  .unrot-collection-row[data-theme="dark"]:hover {
    background: rgba(255, 255, 255, 0.08);
  }
  .unrot-collection-icon {
    flex-shrink: 0;
    width: 32px;
    height: 32px;
    border-radius: 6px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: rgba(180, 83, 9, 0.12);
    color: #b45309;
  }
  .unrot-collection-row[data-theme="dark"] .unrot-collection-icon {
    background: rgba(255, 255, 255, 0.1);
    color: #f5f5f5;
  }
  .unrot-collection-row[data-saved="true"] .unrot-collection-icon {
    background: #d97706;
    color: #ffffff;
  }
  .unrot-collection-label {
    display: flex;
    flex-direction: column;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .unrot-collection-sub {
    font-size: 11px;
    line-height: 14px;
    opacity: 0.65;
    font-weight: 400;
  }
`;

export default defineContentScript({
  matches: ['*://*.instagram.com/*'],
  runAt: 'document_idle',
  main() {
    let savedByShortcode = new Map<string, SavedSummary>();
    let modalHost: HTMLElement | null = null;
    let scanTimer: number | null = null;
    let lastHoveredSave: { nativeBtn: HTMLElement; shortcode: string; at: number } | null = null;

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
      document.documentElement.append(host);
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
      const scope = el.closest('div[role="dialog"], article');
      if (scope) {
        if (fromUrl && scope.matches('div[role="dialog"]')) return fromUrl;
        const timeLink = scope
          .querySelector<HTMLElement>('a[href*="/p/"] time, a[href*="/reel/"] time, a[href*="/reels/"] time')
          ?.closest<HTMLAnchorElement>('a');
        const fromTimeLink = timeLink ? extractShortcodeFromUrl(timeLink.href) : null;
        if (fromTimeLink) return fromTimeLink;
        const link = scope.querySelector<HTMLAnchorElement>(
          'a[href*="/p/"], a[href*="/reel/"], a[href*="/reels/"]',
        );
        const fromLink = link ? extractShortcodeFromUrl(link.href) : null;
        if (fromLink) return fromLink;
      }
      return fromUrl;
    };

    const trackHoveredSaveButton = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const btn = target.closest<HTMLElement>('button, [role="button"]');
      if (!btn) return;
      if (!btn.querySelector('svg[aria-label="Save"], svg[aria-label="Remove"]')) return;
      const shortcode = resolveShortcodeForElement(btn);
      if (shortcode) {
        lastHoveredSave = { nativeBtn: btn, shortcode, at: Date.now() };
      }
    };

    const updateCollectionRow = (row: HTMLButtonElement, shortcode: string) => {
      const isSaved = savedByShortcode.has(shortcode);
      row.dataset.shortcode = shortcode;
      row.dataset.saved = String(isSaved);

      const iconWrap = document.createElement('span');
      iconWrap.className = 'unrot-collection-icon';
      iconWrap.append(isSaved ? createBookmarkCheckSvg(18) : createBookmarkPlusSvg(18));

      const labelWrap = document.createElement('span');
      labelWrap.className = 'unrot-collection-label';
      const title = document.createElement('span');
      title.textContent = isSaved ? 'Saved in Unrot' : 'Save to Unrot';
      labelWrap.append(title);
      if (isSaved) {
        const sub = document.createElement('span');
        sub.className = 'unrot-collection-sub';
        sub.textContent = 'Edit tags & note';
        labelWrap.append(sub);
      }

      row.replaceChildren(iconWrap, labelWrap);
    };

    const resolveShortcodeNearPopover = (popover: HTMLElement): string | null => {
      if (lastHoveredSave && Date.now() - lastHoveredSave.at < 15_000) {
        return lastHoveredSave.shortcode;
      }
      const popRect = popover.getBoundingClientRect();
      if (popRect.width > 0 && popRect.height > 0) {
        // The popover caret points down toward the Save icon that opened it.
        const anchorX = popRect.right - 32;
        const anchorY = popRect.bottom + 16;
        let bestBtn: HTMLElement | null = null;
        let bestDist = Infinity;
        for (const svg of document.querySelectorAll<SVGElement>(
          'svg[aria-label="Save"], svg[aria-label="Remove"]',
        )) {
          const btn = svg.closest<HTMLElement>('button, [role="button"]');
          if (!btn) continue;
          const r = svg.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          const dist = Math.hypot(r.left + r.width / 2 - anchorX, r.top + r.height / 2 - anchorY);
          if (dist < bestDist) {
            bestDist = dist;
            bestBtn = btn;
          }
        }
        if (bestBtn && bestDist < 220) {
          const code = resolveShortcodeForElement(bestBtn);
          if (code) return code;
        }
      }
      return extractShortcodeFromUrl(location.href);
    };

    const isLightColor = (rgb: string): boolean => {
      const m = /rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/.exec(rgb);
      if (!m) return false;
      return Number(m[1]) + Number(m[2]) + Number(m[3]) > 380;
    };

    const syncCollectionRowStyle = (
      row: HTMLButtonElement,
      scrollBox: HTMLElement,
      popover: HTMLElement,
    ) => {
      const sampleRow = scrollBox.querySelector<HTMLElement>('[role="button"]');
      const sampleText =
        sampleRow?.querySelector<HTMLElement>('span[dir="auto"]') ??
        popover.querySelector<HTMLElement>('h4');

      if (sampleText) {
        const cs = getComputedStyle(sampleText);
        row.style.color = cs.color;
        row.style.fontFamily = cs.fontFamily;
        row.dataset.theme = isLightColor(cs.color) ? 'dark' : 'light';
        if (sampleRow && sampleText.tagName !== 'H4') {
          row.style.fontSize = cs.fontSize;
          row.style.fontWeight = cs.fontWeight;
          row.style.lineHeight = cs.lineHeight;
        }
      }

      if (!sampleRow) return;
      const rowRect = sampleRow.getBoundingClientRect();
      if (rowRect.height >= 36 && rowRect.height <= 80) {
        row.style.height = `${Math.round(rowRect.height)}px`;
      }

      const sampleThumb =
        sampleRow.querySelector<HTMLElement>('[style*="--x-width"]') ??
        sampleRow.querySelector<HTMLElement>('[style*="background-image"]');
      const iconEl = row.querySelector<HTMLElement>('.unrot-collection-icon');
      if (sampleThumb && iconEl) {
        const thumbRect = sampleThumb.getBoundingClientRect();
        if (thumbRect.width >= 20 && thumbRect.width <= 48) {
          iconEl.style.width = `${Math.round(thumbRect.width)}px`;
          iconEl.style.height = `${Math.round(thumbRect.height)}px`;
        }
        const padLeft = Math.round(thumbRect.left - rowRect.left);
        if (padLeft >= 8 && padLeft <= 32) {
          row.style.paddingLeft = `${padLeft}px`;
          row.style.paddingRight = `${padLeft}px`;
        }
        if (sampleText) {
          const textRect = sampleText.getBoundingClientRect();
          const gap = Math.round(textRect.left - thumbRect.right);
          if (gap >= 6 && gap <= 28) {
            row.style.gap = `${gap}px`;
          }
        }
        const thumbBox = sampleThumb.parentElement ?? sampleThumb;
        const radius = getComputedStyle(thumbBox).borderRadius;
        if (radius && radius !== '0px') {
          iconEl.style.borderRadius = radius;
        }
      }
    };

    /**
     * Injects a "Save to Unrot" row at the top of Instagram's transient Collections hover popover
     * (works on Home, posts, and modals without touching Instagram's feed DOM or virtualized list).
     */
    const injectCollectionsPopover = () => {
      const addIcons = document.querySelectorAll<SVGElement>('svg[aria-label="Add collection"]');
      if (!addIcons.length) return;

      for (const addSvg of addIcons) {
        // Walk up from the "+" icon to the popover card that also contains the <hr> divider.
        let popover: HTMLElement | null = addSvg.parentElement;
        for (let depth = 0; depth < 8 && popover; depth++) {
          if (popover.querySelector('hr')) break;
          popover = popover.parentElement;
        }
        if (!popover || !popover.querySelector('hr')) continue;

        const scrollBox =
          popover.querySelector<HTMLElement>('div[style*="overflow"]') ??
          (popover.querySelector('hr')?.nextElementSibling?.firstElementChild as HTMLElement | null);
        if (!scrollBox) continue;

        const shortcode = resolveShortcodeNearPopover(popover);
        if (!shortcode) continue;

        injectPageStyles();
        let row = scrollBox.querySelector<HTMLButtonElement>(':scope > button.unrot-collection-row');
        if (!row) {
          row = document.createElement('button');
          row.type = 'button';
          row.className = 'unrot-collection-row';
          row.addEventListener('mousedown', event => event.stopPropagation());
          row.addEventListener('click', event => {
            event.preventDefault();
            event.stopPropagation();
            const code = row!.dataset.shortcode;
            if (code) void openSaveModal(code);
          });
          // Prepend above Instagram's inner virtualized flex list so we never mutate its items.
          scrollBox.prepend(row);
        }
        if (row.dataset.shortcode !== shortcode || row.dataset.saved !== String(savedByShortcode.has(shortcode))) {
          updateCollectionRow(row, shortcode);
        }
        syncCollectionRowStyle(row, scrollBox, popover);
      }
    };

    /**
     * Marks saved post/reel thumbnail links with a pure `data-unrot-saved` attribute
     * rendered via CSS ::after—never inserting or removing DOM nodes inside Instagram's tree.
     */
    const annotateGridLinks = () => {
      if (location.pathname === '/') return;
      const links = document.querySelectorAll<HTMLAnchorElement>(
        'a[href*="/p/"], a[href*="/reel/"], a[href*="/reels/"]',
      );
      for (const link of links) {
        const shortcode = extractShortcodeFromUrl(link.href);
        if (!shortcode) continue;
        const hasThumbnail = Boolean(link.querySelector('img, video'));
        const isSaved = hasThumbnail && savedByShortcode.has(shortcode);
        if (isSaved) {
          if (link.dataset.unrotSaved !== '1') link.dataset.unrotSaved = '1';
        } else if ('unrotSaved' in link.dataset) {
          delete link.dataset.unrotSaved;
        }
      }
    };

    const scan = () => {
      scanTimer = null;
      injectPageStyles();
      annotateGridLinks();
      injectCollectionsPopover();
    };

    const scheduleScan = (delay = 100) => {
      if (scanTimer !== null) return;
      scanTimer = window.setTimeout(scan, delay);
    };

    const isOwnMutation = (records: MutationRecord[]) =>
      records.every(record => {
        const target = record.target;
        if (target instanceof Element && target.closest('.unrot-collection-row, #unrot-modal-host')) {
          return true;
        }
        const nodes = [...record.addedNodes, ...record.removedNodes];
        return (
          nodes.length > 0 &&
          nodes.every(
            node =>
              node instanceof Element &&
              (node.matches('.unrot-collection-row, #unrot-modal-host') || node.id === 'unrot-ig-styles'),
          )
        );
      });

    const setSavedList = (posts: SavedSummary[]) => {
      savedByShortcode = new Map(posts.map(p => [p.shortcode, p]));
      scheduleScan(0);
    };

    // Initial load of saved shortcodes from Unrot instance
    bg.getSaved()
      .then(data => setSavedList(data.posts))
      .catch(() => {
        // Extension may not be configured yet; still inject Unrot buttons on post/reel views.
        scheduleScan(0);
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
      if (isOwnMutation(records)) return;
      injectCollectionsPopover();
      scheduleScan(120);
    });
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }
    document.addEventListener('pointerover', trackHoveredSaveButton, { passive: true, capture: true });
    document.addEventListener('focusin', trackHoveredSaveButton, { passive: true, capture: true });
    window.addEventListener('popstate', () => scheduleScan(50));
    scheduleScan(0);
  },
});
