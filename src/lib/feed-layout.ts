import type { Asset } from './types';

const ratios = ['9/16', '3/4', '4/3'] as const;
const value = (ratio: string) => {
  const [width, height] = ratio.split('/').map(Number);
  return width! / height!;
};

/** Snap the first media item's dimensions to the closest supported preview ratio. */
export function previewRatio(asset?: Pick<Asset, 'width' | 'height'>): typeof ratios[number] {
  if (!asset || !Number.isFinite(asset.width) || !Number.isFinite(asset.height) || asset.width <= 0 || asset.height <= 0) return '3/4';
  const source = asset.width / asset.height;
  // Log distance compares proportional cropping equally for wide and tall media.
  // Square posts use 3:4 when equally close to the two post ratios.
  return ratios.reduce((best, ratio) =>
    Math.abs(Math.log(source / value(ratio))) < Math.abs(Math.log(source / value(best))) - 1e-9 ? ratio : best);
}

/** CSS stacks each column; JavaScript only distributes cards in arrival order. */
export function masonry(grid: HTMLElement) {
  const cards = [...grid.querySelectorAll<HTMLElement>('[data-post-id]')];
  const tablet = matchMedia('(min-width: 640px)');
  const desktop = matchMedia('(min-width: 1024px)');
  let columns: HTMLElement[] = [];
  let pending: HTMLElement[] = [];
  let loading = false;
  const columnCount = () => desktop.matches ? 4 : tablet.matches ? 3 : 1;
  const prepare = (card: HTMLElement) => {
    const image = card.querySelector('img');
    const reveal = () => card.classList.remove('feed-pending');
    if (!image || image.complete) reveal();
    else {
      card.classList.add('feed-pending');
      image.addEventListener('load', reveal, { once: true });
      image.addEventListener('error', reveal, { once: true });
    }
  };
  const placeholders = () => {
    pending.forEach(node => node.remove());
    pending = [];
    if (!loading) return;
    const count = columns.length === 1 ? 1 : columns.length * 2;
    for (let index = 0; index < count; index++) {
      const node = document.createElement('div');
      node.className = 'feed-skeleton rounded-2xl';
      node.dataset.skeleton = '';
      node.setAttribute('aria-hidden', 'true');
      node.style.aspectRatio = ratios[index % ratios.length]!;
      node.style.animationDelay = `${index * -0.3}s`;
      columns[(cards.length + index) % columns.length]!.append(node);
      pending.push(node);
    }
  };
  const distribute = () => {
    const focused = document.activeElement instanceof HTMLElement && grid.contains(document.activeElement) ? document.activeElement : null;
    columns = Array.from({ length: columnCount() }, () => {
      const column = document.createElement('div');
      column.className = 'feed-column';
      return column;
    });
    cards.forEach((card, index) => columns[index % columns.length]!.append(card));
    grid.replaceChildren(...columns);
    grid.dataset.columns = String(columns.length);
    placeholders();
    focused?.focus({ preventScroll: true });
  };
  cards.forEach(prepare);
  distribute();
  tablet.addEventListener('change', distribute);
  desktop.addEventListener('change', distribute);
  return {
    append(items: HTMLElement[]) {
      items.forEach(card => {
        prepare(card);
        columns[cards.length % columns.length]!.append(card);
        cards.push(card);
      });
    },
    reset() {
      cards.length = 0;
      columns.forEach(column => column.replaceChildren());
      pending = [];
    },
    loading(value: boolean) {
      loading = value;
      grid.setAttribute('aria-busy', String(value));
      placeholders();
    },
  };
}
