import { COMMENT_MAX_CHARS } from '../room-modes.js';
import { BANNED_WORDS } from './banned-words.js';

/** カタカナ(ァ〜ヶ、ヽヾ)をひらがなにする。ひらがなとの差は 0x60 */
function katakanaToHiragana(text: string): string {
  return text.replace(/[\u30A1-\u30F6\u30FD\u30FE]/gu, (ch) =>
    String.fromCodePoint((ch.codePointAt(0) as number) - 0x60),
  );
}

/** 空白、区切り、記号、制御文字を除く(「ー」は文字なので残る) */
function stripSpacesAndSymbols(text: string): string {
  return text.replace(/[\s\p{Z}\p{P}\p{S}\p{C}]+/gu, '');
}

function normalizeOnce(text: string): string {
  return katakanaToHiragana(stripSpacesAndSymbols(text.normalize('NFKC').toLowerCase()));
}

/**
 * 答えを比べるための整形。NFKC → 小文字 → 空白と記号を除く → カタカナをひらがなに。
 * 除いたあとに、文字が結合する場合などがあるので、結果が変わらなくなるまで繰り返す(冪等にするため)
 */
export function normalizeAnswer(text: string): string {
  let current = normalizeOnce(text);
  for (let i = 0; i < 8; i += 1) {
    const next = normalizeOnce(current);
    if (next === current) break;
    current = next;
  }
  return current;
}

/** Comment の整形。制御文字(改行を含む)を除き、連続する空白を1つにし、前後を削る */
export function sanitizeComment(text: string): string {
  return text
    .replace(/\p{Cc}/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

/** 整形したあとの文字数(コードポイント)が 1 以上 COMMENT_MAX_CHARS 以下か */
export function isValidCommentLength(text: string): boolean {
  const length = Array.from(sanitizeComment(text)).length;
  return length >= 1 && length <= COMMENT_MAX_CHARS;
}

const NORMALIZED_BANNED_WORDS: readonly string[] = BANNED_WORDS.map(normalizeAnswer).filter(
  (word) => word.length > 0,
);

/** 整形した文字列に、禁止語が含まれるか(部分一致) */
export function containsBannedWord(text: string): boolean {
  const normalized = normalizeAnswer(text);
  return NORMALIZED_BANNED_WORDS.some((word) => normalized.includes(word));
}
