import { createHash } from 'node:crypto';

export type ExecutiveReceipt = { imageDataUrl: string; captureLabel: string };

function objectKey(value: string): string | null {
  if (!value.startsWith('https://')) return value;
  try { return decodeURIComponent(new URL(value).pathname.replace(/^\//, '')); } catch { return null; }
}

/** Only a reviewed derivative of this pin's current recording can become a receipt thumbnail. */
export function parseExecutiveReceipt(raw: string, scanId: string, pinId: string, sourceVideo: string): ExecutiveReceipt | null {
  if (raw.length > 800_000) return null;
  try {
    const item = JSON.parse(raw);
    const source = objectKey(sourceVideo);
    if (item.version !== 1 || item.scanId !== scanId || item.pinId !== pinId || !source
      || !source.startsWith(`scans/${scanId}/`) || item.sourceVideoKey !== source) return null;
    if (typeof item.imageBase64 !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(item.imageBase64)
      || typeof item.imageSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(item.imageSha256)) return null;
    const bytes = Buffer.from(item.imageBase64, 'base64');
    if (bytes.length < 100 || bytes.length > 500_000 || createHash('sha256').update(bytes).digest('hex') !== item.imageSha256) return null;
    const isWebp = bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP';
    const isPng = bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
    const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const mime = isWebp ? 'image/webp' : isPng ? 'image/png' : isJpeg ? 'image/jpeg' : null;
    if (!mime || typeof item.frameSeconds !== 'number' || !Number.isFinite(item.frameSeconds)
      || item.frameSeconds < 0 || item.frameSeconds > 7200) return null;
    const seconds = Math.floor(item.frameSeconds), minutes = Math.floor(seconds / 60);
    return {
      imageDataUrl: `data:${mime};base64,${item.imageBase64}`,
      captureLabel: `Original video frame · ${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')} · cropped`,
    };
  } catch { return null; }
}
