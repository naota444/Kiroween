import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PadEngine, UNDO_LIMIT } from './pad-engine.js';
import type { Renderer, Tool } from './pad-engine.js';

// 1つ戻る(undo)。local-prototype 要件 2.14〜2.18、Property 29

const W = 512;
const H = 512;

/**
 * 画素の代わりに、描いた命令の列を「画面の中身」として持つ偽の Renderer。
 * 中身は、それまでに描いた命令だけで決まるので、命令の列が同じなら画素も同じとみなせる
 */
function pixelRenderer() {
  let pixels: string[] = [];
  const renderer: Renderer = {
    fill: (x, y, c) => void pixels.push(`fill ${x} ${y} ${c}`),
    drawDot: (x, y, color, width) => void pixels.push(`dot ${x} ${y} ${color} ${width}`),
    drawLine: (x1, y1, x2, y2, color, width) =>
      void pixels.push(`line ${x1} ${y1} ${x2} ${y2} ${color} ${width}`),
    clear: () => {
      pixels = [];
    },
    snapshot: () => [...pixels],
    restore: (snapshot) => {
      pixels = [...(snapshot as string[])];
    },
  };
  return { renderer, pixels: () => [...pixels] };
}

type Op =
  | { kind: 'down'; x: number; y: number }
  | { kind: 'move'; x: number; y: number }
  | { kind: 'up' }
  | { kind: 'clear' }
  | { kind: 'set'; tool: Tool; color: number; width: number };

const coord = fc.integer({ min: -60, max: W + 60 });
const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({ kind: fc.constant('down' as const), x: coord, y: coord }),
  fc.record({ kind: fc.constant('move' as const), x: coord, y: coord }),
  fc.record({ kind: fc.constant('up' as const) }),
  fc.record({ kind: fc.constant('clear' as const) }),
  fc.record({
    kind: fc.constant('set' as const),
    tool: fc.constantFrom<Tool>('pen', 'eraser', 'fill'),
    color: fc.integer({ min: 0, max: 7 }),
    width: fc.integer({ min: 0, max: 2 }),
  }),
);

const inBounds = (x: number, y: number) => x >= 0 && x <= W && y >= 0 && y <= H;

describe('PadEngine の undo(要件 2.14〜2.18)', () => {
  it('Property 29: k 回の undo で、最後の k 操作の前の画素と hasContent に戻る(ツール・色・太さは変わらない)', () => {
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 40 }), fc.nat(), (ops, seed) => {
        const { renderer, pixels } = pixelRenderer();
        const engine = new PadEngine(renderer, W, H);
        // 積まれるはずの状態(操作の直前の画素と hasContent)を、モデルとして記録する
        const before: { pixels: string[]; hasContent: boolean }[] = [];
        let settings = { tool: 'pen' as Tool, color: 0, width: 0 };
        for (const op of ops) {
          if (op.kind === 'down') {
            if (inBounds(op.x, op.y))
              before.push({ pixels: pixels(), hasContent: engine.hasContent });
            engine.pointerDown(op.x, op.y);
          } else if (op.kind === 'move') {
            engine.pointerMove(op.x, op.y);
          } else if (op.kind === 'up') {
            engine.pointerUp();
          } else if (op.kind === 'clear') {
            before.push({ pixels: pixels(), hasContent: engine.hasContent });
            engine.clearAll();
          } else {
            settings = { tool: op.tool, color: op.color, width: op.width };
            engine.set(op.tool, op.color, op.width);
          }
        }
        const kept = before.slice(-UNDO_LIMIT);
        expect(engine.canUndo).toBe(kept.length > 0);
        const k = kept.length === 0 ? 0 : (seed % kept.length) + 1;
        for (let i = 0; i < k; i += 1) engine.undo();
        if (k > 0) {
          const target = kept[kept.length - k]!;
          expect(pixels()).toEqual(target.pixels);
          expect(engine.hasContent).toBe(target.hasContent);
        }
        expect(engine.canUndo).toBe(kept.length - k > 0);
        // ツール・色・太さは変わらない: 次の点は、最後に選んだ設定で描かれる
        const fresh = pixelRenderer();
        const expected = new PadEngine(fresh.renderer, W, H);
        expected.set(settings.tool, settings.color, settings.width);
        expected.pointerDown(10, 10);
        engine.pointerUp();
        const after = pixels().length;
        engine.pointerDown(10, 10);
        expect(pixels().slice(after)).toEqual(fresh.pixels());
      }),
      { numRuns: 300 },
    );
  });

  it('全消しを戻すと、消す前の絵と hasContent に戻る(Send がまた押せる)', () => {
    const { renderer, pixels } = pixelRenderer();
    const engine = new PadEngine(renderer, W, H);
    engine.pointerDown(100, 100);
    engine.pointerMove(120, 120);
    engine.pointerUp();
    const drawn = pixels();
    engine.clearAll();
    expect(engine.hasContent).toBe(false);
    engine.undo();
    expect(pixels()).toEqual(drawn);
    expect(engine.hasContent).toBe(true);
  });

  it('1ストローク(Down から Up まで)は1操作。1回の undo で、ストロークの全部が消える', () => {
    const { renderer, pixels } = pixelRenderer();
    const engine = new PadEngine(renderer, W, H);
    engine.pointerDown(10, 10);
    for (let i = 1; i <= 5; i += 1) engine.pointerMove(10 + i * 10, 10);
    engine.pointerUp();
    engine.undo();
    expect(pixels()).toEqual([]);
    expect(engine.hasContent).toBe(false);
    expect(engine.canUndo).toBe(false);
  });

  it(`戻せるのは ${UNDO_LIMIT} 回まで。それより古い状態は捨てる`, () => {
    const { renderer, pixels } = pixelRenderer();
    const engine = new PadEngine(renderer, W, H);
    for (let i = 0; i < UNDO_LIMIT + 1; i += 1) {
      engine.pointerDown(10 + i, 10);
      engine.pointerUp();
    }
    for (let i = 0; i < UNDO_LIMIT; i += 1) engine.undo();
    expect(engine.canUndo).toBe(false);
    expect(pixels()).toHaveLength(1); // 1つ目の点は、もう戻せない
    engine.undo(); // 何もしない
    expect(pixels()).toHaveLength(1);
  });

  it('範囲の外で始まった操作は積まない', () => {
    const { renderer } = pixelRenderer();
    const engine = new PadEngine(renderer, W, H);
    engine.pointerDown(-5, 10);
    engine.pointerMove(20, 20);
    engine.pointerUp();
    expect(engine.canUndo).toBe(false);
  });

  it('塗りつぶし1回も1操作として戻せる', () => {
    const { renderer, pixels } = pixelRenderer();
    const engine = new PadEngine(renderer, W, H);
    engine.set('fill', 2, 0);
    engine.pointerDown(50, 50);
    engine.pointerUp();
    expect(pixels()).toHaveLength(1);
    engine.undo();
    expect(pixels()).toEqual([]);
    expect(engine.hasContent).toBe(false);
  });

  it('resetHistory のあとは戻せない(送った絵が受理されて消えたあと)', () => {
    const { renderer, pixels } = pixelRenderer();
    const engine = new PadEngine(renderer, W, H);
    engine.pointerDown(30, 30);
    engine.pointerUp();
    engine.clearAll();
    engine.resetHistory();
    expect(engine.canUndo).toBe(false);
    engine.undo();
    expect(pixels()).toEqual([]);
    expect(engine.hasContent).toBe(false);
  });
});
