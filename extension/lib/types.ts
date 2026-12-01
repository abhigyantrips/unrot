export const COLORS = ['amber', 'orange', 'rose', 'lime', 'emerald', 'teal', 'sky', 'violet', 'stone'] as const;
export type TagColor = typeof COLORS[number];

export interface Tag {
  id: string;
  name: string;
  color: TagColor;
}

export interface ExtensionConfig {
  instanceUrl: string;
  apiKey: string;
}

export interface SavedSummary {
  id: string;
  shortcode: string;
  source_url: string;
  notes: string;
  tags: string[];
}

export interface ExtractedMedia {
  url: string;
  type: 'image' | 'video';
  width: number;
  height: number;
}

export interface ExtractedPost {
  id: string;
  shortcode: string;
  source_url: string;
  creator: string;
  caption: string | null;
  source_date: string | null;
  media: ExtractedMedia[];
  expected_count: number;
}

export interface AssetPayload {
  position: number;
  key: string;
  preview_key: string;
  type: 'image' | 'video';
  mime: string;
  width: number;
  height: number;
  hash: string;
  bytes: number;
}

export const TAG_PALETTE: Record<TagColor, { bg: string; text: string; dot: string }> = {
  amber: { bg: '#fef3c7', text: '#78350f', dot: '#d97706' },
  orange: { bg: '#ffedd5', text: '#7c2d12', dot: '#ea580c' },
  rose: { bg: '#ffe4e6', text: '#881337', dot: '#e11d48' },
  lime: { bg: '#ecfccb', text: '#365314', dot: '#65a30d' },
  emerald: { bg: '#d1fae5', text: '#064e3b', dot: '#059669' },
  teal: { bg: '#ccfbf1', text: '#134e4a', dot: '#0d9488' },
  sky: { bg: '#e0f2fe', text: '#0c4a6e', dot: '#0284c7' },
  violet: { bg: '#ede9fe', text: '#4c1d95', dot: '#7c3aed' },
  stone: { bg: '#e7e5e4', text: '#292524', dot: '#78716c' },
};
