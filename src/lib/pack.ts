import JSZip from 'jszip';
import type { StoredCard, StoredPack } from './storage.ts';

const EXT_TO_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

const SKIP_BASENAMES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);

function getExt(path: string): string {
  const base = path.split('/').pop()?.split('\\').pop() ?? path;
  const dot = base.lastIndexOf('.');
  return dot >= 0 ? base.slice(dot).toLowerCase() : '';
}

function isSupportedImagePath(path: string): boolean {
  const normalized = path.replace(/\\/g, '/');
  if (normalized.startsWith('__MACOSX/') || normalized.includes('/__MACOSX/')) return false;
  const base = (normalized.split('/').pop() ?? '').toLowerCase();
  if (SKIP_BASENAMES.has(base)) return false;
  // Intentionally KEEP filenames starting with ".trashed-" (Android gallery prefix).
  const ext = getExt(base);
  return ext in EXT_TO_MIME;
}

function guessMime(name: string, fallbackType?: string): string {
  const ext = getExt(name);
  if (ext in EXT_TO_MIME) return EXT_TO_MIME[ext];
  if (fallbackType && fallbackType.startsWith('image/')) return fallbackType;
  return 'image/jpeg';
}

async function hashBlob(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', buf);
    const bytes = new Uint8Array(digest);
    let hex = '';
    for (let i = 0; i < 12; i++) {
      hex += bytes[i].toString(16).padStart(2, '0');
    }
    return `${buf.byteLength}-${hex}`;
  }
  return `${buf.byteLength}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function loadPackFromZip(
  file: File,
  onProgress?: (done: number, total: number) => void,
): Promise<{ pack: StoredPack; skippedDuplicates: number }> {
  const zip = await JSZip.loadAsync(file);
  const entries = Object.values(zip.files).filter(
    (entry) => !entry.dir && isSupportedImagePath(entry.name),
  );

  if (entries.length === 0) {
    throw new Error('В архиве не нашлось картинок (JPG, PNG, WebP, GIF).');
  }

  const seenHashes = new Set<string>();
  const items: StoredCard[] = [];
  let skippedDuplicates = 0;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const mime = guessMime(entry.name);
    const rawBytes = await entry.async('uint8array');
    const copy = new Uint8Array(rawBytes.byteLength);
    copy.set(rawBytes);
    const blob = new Blob([copy], { type: mime });
    const sig = await hashBlob(blob);

    if (seenHashes.has(sig)) {
      skippedDuplicates++;
    } else {
      seenHashes.add(sig);
      const base = entry.name.replace(/\\/g, '/').split('/').pop() ?? entry.name;
      items.push({
        id: `c${items.length + 1}`,
        name: base,
        mime,
        blob,
      });
    }

    onProgress?.(i + 1, entries.length);
  }

  return {
    pack: {
      name: file.name,
      updatedAt: Date.now(),
      items,
    },
    skippedDuplicates,
  };
}

export async function loadPackFromFiles(
  fileList: FileList | File[],
  onProgress?: (done: number, total: number) => void,
): Promise<{ pack: StoredPack; skippedDuplicates: number }> {
  const files = Array.from(fileList).filter((f) => isSupportedImagePath(f.name) || f.type.startsWith('image/'));
  if (files.length === 0) {
    throw new Error('Не выбрано ни одной картинки (JPG, PNG, WebP, GIF).');
  }

  const seenHashes = new Set<string>();
  const items: StoredCard[] = [];
  let skippedDuplicates = 0;

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const mime = guessMime(file.name, file.type);
    const blob = new Blob([await file.arrayBuffer()], { type: mime });
    const sig = await hashBlob(blob);

    if (seenHashes.has(sig)) {
      skippedDuplicates++;
    } else {
      seenHashes.add(sig);
      items.push({
        id: `c${items.length + 1}`,
        name: file.name,
        mime,
        blob,
      });
    }

    onProgress?.(i + 1, files.length);
  }

  return {
    pack: {
      name: `Выбрано файлов: ${items.length}`,
      updatedAt: Date.now(),
      items,
    },
    skippedDuplicates,
  };
}

const MAX_TRANSFER_DIM = 1024;
const COMPRESS_THRESHOLD_BYTES = 160 * 1024;

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image decode failed'));
    img.src = url;
  });
}

export async function prepareCardTransfer(card: StoredCard): Promise<{
  mime: string;
  buffer: ArrayBuffer;
}> {
  if (card.mime === 'image/gif' || card.blob.size <= COMPRESS_THRESHOLD_BYTES) {
    return { mime: card.mime, buffer: await card.blob.arrayBuffer() };
  }

  const url = URL.createObjectURL(card.blob);
  try {
    const img = await loadImage(url);
    const maxSide = Math.max(img.naturalWidth, img.naturalHeight);
    if (maxSide === 0) {
      return { mime: card.mime, buffer: await card.blob.arrayBuffer() };
    }
    const scale = maxSide > MAX_TRANSFER_DIM ? MAX_TRANSFER_DIM / maxSide : 1;
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { mime: card.mime, buffer: await card.blob.arrayBuffer() };
    }
    ctx.drawImage(img, 0, 0, width, height);

    const compressed = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.82),
    );
    if (compressed && compressed.size < card.blob.size) {
      return { mime: 'image/jpeg', buffer: await compressed.arrayBuffer() };
    }
    return { mime: card.mime, buffer: await card.blob.arrayBuffer() };
  } catch {
    return { mime: card.mime, buffer: await card.blob.arrayBuffer() };
  } finally {
    URL.revokeObjectURL(url);
  }
}
