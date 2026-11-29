import { MAX_IMAGE_SIDE_PX } from './messages.js';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const IHDR = [0x49, 0x48, 0x44, 0x52];
const HEAD_BASE64_CHARS = 32; // 24 バイト分
const HEAD_BYTES = 24;

function readUint32(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] ?? 0) * 0x1000000 +
    ((bytes[offset + 1] ?? 0) << 16) +
    ((bytes[offset + 2] ?? 0) << 8) +
    (bytes[offset + 3] ?? 0)
  );
}

/**
 * AI に送ってよい画像か。PNG の署名・IHDR・幅と高さ(1〜MAX_IMAGE_SIDE_PX)だけを検査する。
 * 先頭だけを復号するので軽い。復号失敗・短すぎる場合は false。例外は投げない。
 */
export function isAcceptableForAi(imageData: string): boolean {
  try {
    if (typeof imageData !== 'string') return false;
    const binary = atob(imageData.slice(0, HEAD_BASE64_CHARS));
    if (binary.length < HEAD_BYTES) return false;
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    if (!PNG_SIGNATURE.every((b, i) => bytes[i] === b)) return false;
    if (!IHDR.every((b, i) => bytes[12 + i] === b)) return false;
    const width = readUint32(bytes, 16);
    const height = readUint32(bytes, 20);
    return width >= 1 && width <= MAX_IMAGE_SIDE_PX && height >= 1 && height <= MAX_IMAGE_SIDE_PX;
  } catch {
    return false;
  }
}
