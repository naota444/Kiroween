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

const SMALL_KANA: Readonly<Record<string, string>> = {
  ぁ: 'あ',
  ぃ: 'い',
  ぅ: 'う',
  ぇ: 'え',
  ぉ: 'お',
  っ: 'つ',
  ゃ: 'や',
  ゅ: 'ゆ',
  ょ: 'よ',
  ゎ: 'わ',
};

/**
 * しりとりで、次の人が使う文字。整形したあと、末尾の「ー」を除き、小さい仮名を大きくして、最後の1文字。
 * 文字がなければ null。英語は最後の1文字
 */
export function hintChar(word: string): string | null {
  const chars = Array.from(normalizeAnswer(word));
  while (chars.length > 0 && chars[chars.length - 1] === 'ー') chars.pop();
  const last = chars[chars.length - 1];
  if (last === undefined) return null;
  return SMALL_KANA[last] ?? last;
}

/** 整形した word の最初の1文字が hint と等しいか(hint は hintChar の結果)。word が空なら偽 */
export function startsWithHint(word: string, hint: string): boolean {
  const first = Array.from(normalizeAnswer(word))[0];
  return first !== undefined && first === hint;
}
// ---- しりとり(チェーン v3)の AI の読み ----

/** Reading の最大の長さ(英字の数) */
export const MAX_READING_LENGTH = 24;
/** AI が返す候補の最大の数 */
export const MAX_READING_CANDIDATES = 3;

/**
 * AI の読み(英単語)を、つながりと比較に使う形に整える(判断 32)。
 * NFKC → 小文字 → 前後の空白を除く → 先頭の冠詞(a、an、the)を除く → a から z 以外をすべて除く。
 * 空、または MAX_READING_LENGTH を超えるなら null
 */
export function normalizeReading(raw: string): string | null {
  const lower = raw.normalize('NFKC').toLowerCase().trim();
  const withoutArticle = lower.replace(/^(?:a|an|the)\s+/u, '');
  const letters = withoutArticle.replace(/[^a-z]/gu, '');
  if (letters === '' || letters.length > MAX_READING_LENGTH) return null;
  return letters;
}

/**
 * AI の候補を整える。それぞれを normalizeReading で整え、null を捨て、重複を除き、MAX_READING_CANDIDATES までにする。
 * 元の順番を保つ。1つも残らなければ null(読めなかった)
 */
export function normalizeCandidates(words: readonly string[]): string[] | null {
  const out: string[] = [];
  for (const raw of words) {
    if (typeof raw !== 'string') continue;
    const word = normalizeReading(raw);
    if (word === null || out.includes(word)) continue;
    out.push(word);
    if (out.length >= MAX_READING_CANDIDATES) break;
  }
  return out.length === 0 ? null : out;
}
