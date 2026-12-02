export interface ProcessedMedia {
  type: 'image' | 'video';
  width: number;
  height: number;
  originalMime: string;
  originalBytes: ArrayBuffer;
  previewMime: string;
  previewBytes: ArrayBuffer;
}

const MAX_PREVIEW = 960;

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function fitDimensions(width: number, height: number): { width: number; height: number } {
  if (width <= MAX_PREVIEW && height <= MAX_PREVIEW) return { width, height };
  const scale = Math.min(MAX_PREVIEW / width, MAX_PREVIEW / height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * Uses canvas.toDataURL() instead of canvas.toBlob(callback) to avoid Firefox
 * content-script Xray wrapper errors when passing callbacks into DOM methods.
 */
function canvasToPreview(canvas: HTMLCanvasElement): { bytes: ArrayBuffer; mime: string } {
  let dataUrl = canvas.toDataURL('image/webp', 0.82);
  let mime = 'image/webp';
  if (!dataUrl.startsWith('data:image/webp;base64,')) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.84);
    mime = 'image/jpeg';
  }
  const comma = dataUrl.indexOf(',');
  if (comma < 0) throw new Error('Could not encode media preview.');
  return { bytes: base64ToArrayBuffer(dataUrl.slice(comma + 1)), mime };
}

/**
 * Decodes images via HTMLImageElement + data URL instead of createImageBitmap(Blob)
 * to avoid Firefox content-script Xray wrapper errors on cross-compartment Blobs.
 */
async function processImage(bytes: ArrayBuffer, mime: string): Promise<ProcessedMedia> {
  const cleanMime = mime.startsWith('image/') ? mime : 'image/jpeg';
  const img = document.createElement('img');
  img.decoding = 'async';

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out decoding image.')), 15000);
    img.onload = () => {
      clearTimeout(timer);
      resolve();
    };
    img.onerror = () => {
      clearTimeout(timer);
      reject(new Error('Browser could not decode this image.'));
    };
    img.src = `data:${cleanMime};base64,${arrayBufferToBase64(bytes)}`;
  });

  const width = img.naturalWidth;
  const height = img.naturalHeight;
  if (!width || !height) throw new Error('Invalid image dimensions.');
  const target = fitDimensions(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = target.width;
  canvas.height = target.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  ctx.drawImage(img, 0, 0, target.width, target.height);
  const preview = canvasToPreview(canvas);
  return {
    type: 'image',
    width,
    height,
    originalMime: cleanMime,
    originalBytes: bytes,
    previewMime: preview.mime,
    previewBytes: preview.bytes,
  };
}

async function processVideo(bytes: ArrayBuffer, mime: string): Promise<ProcessedMedia> {
  const cleanMime = mime.startsWith('video/') ? mime : 'video/mp4';
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';

  let objectUrl: string | null = null;
  const dataUrl = () => `data:${cleanMime};base64,${arrayBufferToBase64(bytes)}`;
  const primarySrc = (() => {
    try {
      const blob = new Blob([bytes], { type: cleanMime });
      const candidate = URL.createObjectURL(blob);
      if (candidate.startsWith(`blob:${location.origin}/`)) {
        objectUrl = candidate;
        return candidate;
      }
      URL.revokeObjectURL(candidate);
      return dataUrl();
    } catch {
      return dataUrl();
    }
  })();

  const loadVideoSrc = (src: string) =>
    new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out decoding video metadata.')), 20000);
      video.onloadeddata = () => {
        clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        clearTimeout(timer);
        reject(new Error('Browser could not decode this video format.'));
      };
      video.src = src;
    });

  try {
    try {
      await loadVideoSrc(primarySrc);
    } catch (err) {
      if (!objectUrl) throw err;
      await loadVideoSrc(dataUrl());
    }

    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height) throw new Error('Video has no playable dimensions.');

    if (video.duration && video.duration > 0.15) {
      await new Promise<void>(resolve => {
        const done = () => {
          video.onseeked = null;
          resolve();
        };
        video.onseeked = done;
        setTimeout(done, 1200);
        video.currentTime = 0.05;
      });
    }

    const target = fitDimensions(width, height);
    const canvas = document.createElement('canvas');
    canvas.width = target.width;
    canvas.height = target.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.drawImage(video, 0, 0, target.width, target.height);
    const preview = canvasToPreview(canvas);

    return {
      type: 'video',
      width,
      height,
      originalMime: cleanMime,
      originalBytes: bytes,
      previewMime: preview.mime,
      previewBytes: preview.bytes,
    };
  } finally {
    video.onloadeddata = null;
    video.onerror = null;
    video.onseeked = null;
    video.pause();
    video.removeAttribute('src');
    video.load();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

export async function processMediaBytes(
  bytes: ArrayBuffer,
  contentType: string,
  hintType?: 'image' | 'video',
): Promise<ProcessedMedia> {
  const cleanType = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  const isVideo =
    cleanType.startsWith('video/') ||
    (!cleanType.startsWith('image/') && hintType === 'video');
  if (isVideo) {
    return processVideo(bytes, cleanType || 'video/mp4');
  }
  try {
    return await processImage(bytes, cleanType || 'image/jpeg');
  } catch {
    return processVideo(bytes, 'video/mp4');
  }
}
