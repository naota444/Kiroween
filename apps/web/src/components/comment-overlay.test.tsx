import { readFileSync } from 'node:fs';
import path from 'node:path';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  COMMENT_FLOW_MS,
  COMMENT_LANES,
  COMMENT_MAX_VISIBLE,
  CommentOverlay,
  visibleComments,
  type FlowingComment,
} from './comment-overlay.js';
import source from './comment-overlay.tsx?raw';

const css = readFileSync(path.resolve(process.cwd(), 'apps/web/src/styles/game.css'), 'utf8');

const comment = (n: number, addedAt: number, text = `c${n}`): FlowingComment => ({
  commentId: `id${n}`,
  sender: { color: 'red', icon: 'cat' },
  text,
  addedAt,
  seq: n,
});

describe('定数', () => {
  it('約 6 秒、4 レーン、同時に最大 6 件', () => {
    expect(COMMENT_FLOW_MS).toBe(6_000);
    expect(COMMENT_LANES).toBe(4);
    expect(COMMENT_MAX_VISIBLE).toBe(6);
  });
});

describe('visibleComments', () => {
  it('6 秒たったものは消える(5,999 ミリ秒は出て、6,000 ミリ秒で消える)', () => {
    const list = [comment(1, 0)];
    expect(visibleComments(list, 5_999)).toHaveLength(1);
    expect(visibleComments(list, 6_000)).toHaveLength(0);
  });

  it('同時に 6 件まで。超えたら、古いものから出さない', () => {
    const list = Array.from({ length: 9 }, (_, i) => comment(i, 1_000 + i));
    const shown = visibleComments(list, 2_000);
    expect(shown.map((c) => c.seq)).toEqual([3, 4, 5, 6, 7, 8]);
  });

  it('期限切れを除いてから 6 件に絞る', () => {
    const list = [
      comment(1, 0),
      comment(2, 100),
      ...Array.from({ length: 3 }, (_, i) => comment(10 + i, 7_000)),
    ];
    expect(visibleComments(list, 7_100).map((c) => c.seq)).toEqual([10, 11, 12]);
  });

  it('元の配列を変えない', () => {
    const list = Array.from({ length: 8 }, (_, i) => comment(i, 0));
    visibleComments(list, 1);
    expect(list).toHaveLength(8);
  });
});

describe('CommentOverlay(流れる)', () => {
  it('コメントの本文と送った人の名札を、テキストとして出す', () => {
    const html = renderToString(
      <CommentOverlay comments={[comment(0, 0, 'cat')]} now={100} reducedMotion={false} />,
    );
    expect(html).toContain('data-motion="flow"');
    expect(html).toContain('>cat<');
    expect(html).toContain('aria-label="red cat"');
  });

  it('本文の HTML は、文字として出る(タグにならない)', () => {
    const html = renderToString(
      <CommentOverlay comments={[comment(0, 0, '<b>x</b>')]} now={0} reducedMotion={false} />,
    );
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(html).not.toContain('<b>');
  });

  it('レーンは seq % 4 で、4 つに分かれる。経過した分だけ進めて描く', () => {
    const list = [0, 1, 2, 3, 4].map((n) => comment(n, 0));
    const html = renderToString(
      <CommentOverlay comments={list} now={1_500} reducedMotion={false} />,
    );
    expect([...html.matchAll(/data-lane="(\d)"/g)].map((m) => m[1])).toEqual([
      '0',
      '1',
      '2',
      '3',
      '0',
    ]);
    expect(html).toContain('top:25%');
    expect(html).toContain('animation-duration:6000ms');
    expect(html).toContain('animation-delay:-1500ms');
  });

  it('同時に 7 件あっても、出るのは 6 件', () => {
    const list = Array.from({ length: 7 }, (_, i) => comment(i, 0));
    const html = renderToString(<CommentOverlay comments={list} now={10} reducedMotion={false} />);
    expect(html.match(/<li /g)).toHaveLength(6);
  });

  it('6 秒たつと、何も出ない', () => {
    const html = renderToString(
      <CommentOverlay comments={[comment(0, 0)]} now={6_000} reducedMotion={false} />,
    );
    expect(html).not.toContain('<li');
  });
});

describe('CommentOverlay(動きを減らす)', () => {
  it('reducedMotion のときは、アニメーションなしの止まった一覧になる(消える時刻と最大数は同じ)', () => {
    const list = Array.from({ length: 8 }, (_, i) => comment(i, 0));
    const html = renderToString(<CommentOverlay comments={list} now={10} reducedMotion />);
    expect(html).toContain('data-motion="reduced"');
    expect(html).toContain('comment-overlay--static');
    expect(html).not.toContain('animation');
    expect(html.match(/<li /g)).toHaveLength(6);
    expect(
      renderToString(<CommentOverlay comments={list} now={6_000} reducedMotion />),
    ).not.toContain('<li');
  });

  it('CSS にも prefers-reduced-motion の設定がある', () => {
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{[^@]*comment-overlay__item[^@]*animation:\s*none/,
    );
  });
});

describe('CommentOverlay(タッチと安全)', () => {
  it('オーバーレイと中身は、タッチを受けない', () => {
    expect(css).toMatch(/\.comment-overlay\s*\{[^}]*pointer-events:\s*none/);
    expect(css).not.toMatch(/\.comment-overlay[^{]*\{[^}]*pointer-events:\s*auto/);
  });

  it('ボタンも入力欄もなく、HTML を直接差し込まない', () => {
    const html = renderToString(
      <CommentOverlay comments={[comment(0, 0)]} now={0} reducedMotion={false} />,
    );
    expect(html).not.toMatch(/<button|<input|<textarea|contenteditable/);
    expect(source).not.toMatch(/dangerouslySetInnerHTML|innerHTML/);
  });
});
