import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { COMMENT_MAX_CHARS } from '../room-modes.js';
import { BANNED_WORDS } from './banned-words.js';
import {
  containsBannedWord,
  hintChar,
  isValidCommentLength,
  normalizeAnswer,
  sanitizeComment,
  startsWithHint,
} from './text.js';

const LATIN = 'abcdefghijklmnopqrstuvwxyz'.split('');
/** ひらがな(ぁ〜ん)。カタカナは +0x60 */
const HIRAGANA = Array.from({ length: 0x3093 - 0x3041 + 1 }, (_, i) =>
  String.fromCodePoint(0x3041 + i),
);
const toKatakana = (text: string): string =>
  Array.from(text, (ch) => String.fromCodePoint((ch.codePointAt(0) as number) + 0x60)).join('');
const toFullWidth = (text: string): string =>
  Array.from(text, (ch) => String.fromCodePoint((ch.codePointAt(0) as number) + 0xfee0)).join('');

describe('normalizeAnswer', () => {
  it('例: 大文字小文字、全角半角、空白、記号、カタカナの違いをなくす', () => {
    expect(normalizeAnswer('Cat')).toBe('cat');
    expect(normalizeAnswer('ＣＡＴ')).toBe('cat');
    expect(normalizeAnswer(' c a\tt! ')).toBe('cat');
    expect(normalizeAnswer('ネコ')).toBe('ねこ');
    expect(normalizeAnswer('ﾈｺ')).toBe('ねこ');
    expect(normalizeAnswer('ラーメン')).toBe('らーめん');
    expect(normalizeAnswer('は゛')).toBe(normalizeAnswer('ば'));
  });

  it('空白と記号だけなら空文字になる', () => {
    expect(normalizeAnswer(' \n!?・、。')).toBe('');
  });

  it('Property 8: 冪等(2回かけても同じ)', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary' }), (text) => {
        const once = normalizeAnswer(text);
        return normalizeAnswer(once) === once;
      }),
      { numRuns: 500 },
    );
    fc.assert(
      fc.property(fc.string({ unit: 'grapheme' }), (text) => {
        const once = normalizeAnswer(text);
        return normalizeAnswer(once) === once;
      }),
      { numRuns: 500 },
    );
  });

  it('Property 8: 大文字小文字、全角半角、空白の違いは結果に影響しない', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...LATIN), { minLength: 1, maxLength: 12 }),
        fc.nat(5),
        (letters, gap) => {
          const word = letters.join('');
          const spaced = letters.join(' '.repeat(gap));
          return (
            normalizeAnswer(word.toUpperCase()) === normalizeAnswer(word) &&
            normalizeAnswer(toFullWidth(word)) === normalizeAnswer(word) &&
            normalizeAnswer(` ${spaced}\u3000`) === normalizeAnswer(word)
          );
        },
      ),
    );
  });

  it('Property 8: カタカナとひらがなの違いは結果に影響しない', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...HIRAGANA), { minLength: 1, maxLength: 10 }),
        (chars) => {
          const hira = chars.join('');
          return normalizeAnswer(toKatakana(hira)) === normalizeAnswer(hira);
        },
      ),
    );
  });
});

describe('sanitizeComment', () => {
  it('例: 制御文字を除き、連続する空白を1つにし、前後を削る', () => {
    expect(sanitizeComment('  hello   world  ')).toBe('hello world');
    expect(sanitizeComment('a\u0000b\u0007c')).toBe('abc');
    expect(sanitizeComment('a\nb')).toBe('ab');
    expect(sanitizeComment('a \n b')).toBe('a b');
    expect(sanitizeComment('\u3000ねこ\u3000\u3000いぬ\u3000')).toBe('ねこ いぬ');
    expect(sanitizeComment(' \t\n ')).toBe('');
  });

  it('Property 10: 結果に、制御文字も、連続する空白も、前後の空白もない。冪等', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'grapheme' }), (text) => {
        const result = sanitizeComment(text);
        return (
          !/\p{Cc}/u.test(result) &&
          !/\s\s/u.test(result) &&
          result === result.trim() &&
          sanitizeComment(result) === result
        );
      }),
      { numRuns: 500 },
    );
    fc.assert(
      fc.property(fc.string({ unit: 'binary' }), (text) => {
        const result = sanitizeComment(text);
        return (
          !/\p{Cc}/u.test(result) && result === result.trim() && sanitizeComment(result) === result
        );
      }),
      { numRuns: 500 },
    );
  });

  it('空白だけの連続は、空白1つではなく、前後を削って空になる', () => {
    expect(sanitizeComment('     ')).toBe('');
  });
});

describe('isValidCommentLength', () => {
  it('20 文字ちょうどは通り、21 文字は拒否する(短くして通すことはしない)', () => {
    expect(COMMENT_MAX_CHARS).toBe(20);
    expect(isValidCommentLength('あ'.repeat(20))).toBe(true);
    expect(isValidCommentLength('あ'.repeat(21))).toBe(false);
  });

  it('空、空白だけ、制御文字だけは拒否する', () => {
    expect(isValidCommentLength('')).toBe(false);
    expect(isValidCommentLength('   ')).toBe(false);
    expect(isValidCommentLength('\n\u0000')).toBe(false);
  });

  it('コードポイントで数える(絵文字などのサロゲートペアは1文字)', () => {
    expect(isValidCommentLength('😀'.repeat(20))).toBe(true);
    expect(isValidCommentLength('😀'.repeat(21))).toBe(false);
    expect('😀'.length).toBe(2);
  });

  it('整形してから数える(前後の空白と、重なった空白は数えない)', () => {
    expect(isValidCommentLength(`  ${'a'.repeat(20)}  `)).toBe(true);
    expect(isValidCommentLength(`${'a'.repeat(10)}     ${'b'.repeat(9)}`)).toBe(true);
    expect(isValidCommentLength(`${'a'.repeat(10)} ${'b'.repeat(10)}`)).toBe(false);
  });

  it('Property 10: 整形後の長さが 1 以上 20 以下のときだけ受け付ける', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 40 }), (text) => {
        const length = Array.from(sanitizeComment(text)).length;
        return isValidCommentLength(text) === (length >= 1 && length <= 20);
      }),
      { numRuns: 500 },
    );
  });
});

describe('containsBannedWord', () => {
  it('一覧にあるどの言葉も、そのまま、大文字、全角、空白入りでも検出する', () => {
    for (const word of BANNED_WORDS) {
      expect(containsBannedWord(word), word).toBe(true);
      expect(containsBannedWord(word.toUpperCase()), word).toBe(true);
      expect(containsBannedWord(`xx ${word} yy`), word).toBe(true);
      expect(containsBannedWord(Array.from(word).join(' ')), word).toBe(true);
    }
  });

  it('カタカナで書いても検出する', () => {
    expect(containsBannedWord('シネ')).toBe(true);
    expect(containsBannedWord('コロス')).toBe(true);
  });

  it('ふつうの言葉は通る', () => {
    for (const text of ['cat', 'ねこ', 'りんご', 'Hello, world', 'ラーメン', '犬', 'sun']) {
      expect(containsBannedWord(text), text).toBe(false);
    }
  });

  it('空文字は通る', () => {
    expect(containsBannedWord('')).toBe(false);
  });

  it('一覧に空の項目と、重複がない', () => {
    for (const word of BANNED_WORDS) expect(normalizeAnswer(word).length).toBeGreaterThan(0);
    const normalized = BANNED_WORDS.map(normalizeAnswer);
    expect(new Set(normalized).size).toBe(normalized.length);
  });
});

describe('しりとりの文字の規則', () => {
  it('hintChar: 例', () => {
    expect(hintChar('りんご')).toBe('ご');
    expect(hintChar('ラーメン')).toBe('ん');
    expect(hintChar('コーヒー')).toBe('ひ');
    expect(hintChar('ちゃ')).toBe('や');
    expect(hintChar('きっ')).toBe('つ');
    expect(hintChar('cat')).toBe('t');
    expect(hintChar('Cat!')).toBe('t');
    expect(hintChar('')).toBeNull();
    expect(hintChar(' !?')).toBeNull();
    expect(hintChar('ーー')).toBeNull();
  });

  it('startsWithHint: 例', () => {
    expect(startsWithHint('ごりら', 'ご')).toBe(true);
    expect(startsWithHint('ゴリラ', 'ご')).toBe(true);
    expect(startsWithHint(' Dog', 'd')).toBe(true);
    expect(startsWithHint('いぬ', 'ご')).toBe(false);
    expect(startsWithHint('', 'ご')).toBe(false);
    expect(startsWithHint('ごりら', '')).toBe(false);
  });

  it('Property 9: startsWithHint は、整形した最初の文字が hint と等しいときだけ真', () => {
    fc.assert(
      fc.property(
        fc.string({ unit: 'grapheme' }),
        fc.string({ unit: 'grapheme', maxLength: 2 }),
        (word, hint) => {
          const first = Array.from(normalizeAnswer(word))[0];
          return startsWithHint(word, hint) === (first !== undefined && first === hint);
        },
      ),
      { numRuns: 500 },
    );
  });

  it('Property 9: hintChar は1文字で、小さい仮名と末尾の「ー」を含まない', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'grapheme' }), (word) => {
        const hint = hintChar(word);
        return (
          hint === null || (Array.from(hint).length === 1 && !'ぁぃぅぇぉっゃゅょゎ'.includes(hint))
        );
      }),
      { numRuns: 500 },
    );
  });
});
