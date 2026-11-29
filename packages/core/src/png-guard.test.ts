import { describe, expect, it } from 'vitest';
import { isAcceptableForAi } from './png-guard.js';

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const u32 = (n: number): number[] => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const toBase64 = (bytes: number[]): string => btoa(String.fromCharCode(...bytes));
const header = (w: number, h: number): string =>
  toBase64([...SIGNATURE, ...u32(13), 0x49, 0x48, 0x44, 0x52, ...u32(w), ...u32(h), 8, 3, 0, 0, 0]);

describe('isAcceptableForAi', () => {
  it('正しい PNG ヘッダーは真', () => {
    expect(isAcceptableForAi(header(100, 80))).toBe(true);
  });
  it('512 は真、513 は偽(幅・高さとも)', () => {
    expect(isAcceptableForAi(header(512, 512))).toBe(true);
    expect(isAcceptableForAi(header(513, 100))).toBe(false);
    expect(isAcceptableForAi(header(100, 513))).toBe(false);
  });
  it('幅または高さが 0 なら偽', () => {
    expect(isAcceptableForAi(header(0, 10))).toBe(false);
    expect(isAcceptableForAi(header(10, 0))).toBe(false);
  });
  it('PNG でないものは偽', () => {
    expect(isAcceptableForAi(btoa('GIF89a'.repeat(10)))).toBe(false);
    expect(isAcceptableForAi('not base64 !!!')).toBe(false);
    expect(isAcceptableForAi('')).toBe(false);
  });
  it('署名だけ・短いものは偽', () => {
    expect(isAcceptableForAi(toBase64(SIGNATURE))).toBe(false);
    expect(isAcceptableForAi(toBase64([...SIGNATURE, ...u32(13), 0x49, 0x48, 0x44, 0x52]))).toBe(
      false,
    );
  });
  it('IHDR でないチャンクは偽', () => {
    const bytes = [...SIGNATURE, ...u32(13), 0x49, 0x44, 0x41, 0x54, ...u32(10), ...u32(10)];
    expect(isAcceptableForAi(toBase64(bytes))).toBe(false);
  });
});
