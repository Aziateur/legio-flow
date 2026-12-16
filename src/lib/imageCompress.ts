/**
 * Compresses an image File/Blob (from clipboard paste, drag-drop, or file input)
 * into a lightweight WebP/JPEG data URL suitable for offline localStorage + Supabase JSON sync.
 */
export async function compressScreenshotToDataUrl(
  file: Blob,
  options?: { maxWidth?: number; maxHeight?: number; quality?: number }
): Promise<string> {
  const maxWidth = options?.maxWidth ?? 1280;
  const maxHeight = options?.maxHeight ?? 1280;
  const quality = options?.quality ?? 0.78;

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image file'));
    el.src = rawDataUrl;
  });

  let { width, height } = img;
  if (width > maxWidth || height > maxHeight) {
    const ratio = Math.min(maxWidth / width, maxHeight / height);
    width = Math.max(1, Math.round(width * ratio));
    height = Math.max(1, Math.round(height * ratio));
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawDataUrl;

  ctx.fillStyle = '#09090b';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  // Prefer WebP for crisp UI screenshots at ~40-75KB; fall back to JPEG if unsupported
  let out = canvas.toDataURL('image/webp', quality);
  if (!out.startsWith('data:image/webp')) {
    out = canvas.toDataURL('image/jpeg', quality);
  }
  return out;
}

const loadImage = (src: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image'));
    img.src = src;
  });

export async function dataUrlToPngBlob(dataUrl: string): Promise<Blob> {
  const img = await loadImage(dataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unsupported');
  ctx.drawImage(img, 0, 0);
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Could not convert screenshot to PNG');
  return blob;
}

export async function copyPngBlobToClipboard(pngBlob: Blob): Promise<void> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard?.write ||
    typeof ClipboardItem === 'undefined'
  ) {
    throw new Error('Image clipboard copy is not supported in this browser.');
  }
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
}

export async function buildLabeledScreenshotsSheetPng(
  items: Array<{ label: string; dataUrl: string }>
): Promise<Blob> {
  if (items.length === 0) throw new Error('No screenshots to combine');
  if (items.length === 1) {
    return dataUrlToPngBlob(items[0].dataUrl);
  }

  const loaded = await Promise.all(
    items.map(async item => ({
      label: item.label,
      img: await loadImage(item.dataUrl)
    }))
  );

  const maxWidth = 1100;
  const pad = 24;
  const labelHeight = 32;
  const gap = 22;

  const layouts = loaded.map(({ label, img }) => {
    const natW = img.naturalWidth || img.width || 800;
    const natH = img.naturalHeight || img.height || 450;
    const scale = natW > maxWidth ? maxWidth / natW : 1;
    const drawW = Math.round(natW * scale);
    const drawH = Math.round(natH * scale);
    return { label, img, drawW, drawH };
  });

  const sheetW = Math.max(...layouts.map(l => l.drawW)) + pad * 2;
  const sheetH =
    pad * 2 +
    layouts.reduce((sum, l) => sum + labelHeight + l.drawH + gap, 0) -
    gap;

  const canvas = document.createElement('canvas');
  canvas.width = sheetW;
  canvas.height = sheetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unsupported');

  ctx.fillStyle = '#09090b';
  ctx.fillRect(0, 0, sheetW, sheetH);

  let y = pad;
  layouts.forEach(item => {
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 15px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText(item.label.slice(0, 110), pad, y + 20);
    y += labelHeight;

    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.strokeRect(pad - 1, y - 1, item.drawW + 2, item.drawH + 2);
    ctx.drawImage(item.img, pad, y, item.drawW, item.drawH);
    y += item.drawH + gap;
  });

  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Failed to export screenshots sheet');
  return blob;
}
