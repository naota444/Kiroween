import { describe, expect, it, vi } from 'vitest';
import { PadEngine, toolAfterColorPick } from './pad-engine.js';
import type { Renderer } from './pad-engine.js';

/** 偽の Renderer — 呼び出しを記録するだけ */
function makeRenderer(): Renderer {
  return {
    fill: vi.fn(),
    drawDot: vi.fn(),
    drawLine: vi.fn(),
    clear: vi.fn(),
    snapshot: vi.fn(),
    restore: vi.fn(),
  };
}

const W = 512;
const H = 512;

describe('PadEngine', () => {
  it('タップ（Down→Up）で drawDot が1回呼ばれる', () => {
    const r = makeRenderer();
    const engine = new PadEngine(r, W, H);

    engine.pointerDown(100, 100);
    engine.pointerUp();

    expect(r.drawDot).toHaveBeenCalledOnce();
    expect(r.drawLine).not.toHaveBeenCalled();
  });

  it('ドラッグ（Down→Move→Up）で drawLine が呼ばれる', () => {
    const r = makeRenderer();
    const engine = new PadEngine(r, W, H);

    engine.pointerDown(50, 50);
    engine.pointerMove(100, 100);
    engine.pointerUp();

    expect(r.drawLine).toHaveBeenCalledOnce();
  });

  it('clearAll で hasContent が false になり設定が変わらない', () => {
    const r = makeRenderer();
    const engine = new PadEngine(r, W, H);

    engine.set('pen', 1, 1);
    engine.pointerDown(100, 100);
    engine.pointerUp();
    expect(engine.hasContent).toBe(true);

    engine.clearAll();

    expect(engine.hasContent).toBe(false);
    expect(r.clear).toHaveBeenCalledOnce();

    // 設定が変わっていないことを確認：再描画で同じ色・太さが使われる
    engine.pointerDown(50, 50);
    const [, , color, width] = (r.drawDot as ReturnType<typeof vi.fn>).mock.calls[1]!;
    expect(color).not.toBe('#000000'); // index 1 = red
    expect(width).toBe(10); // index 1 = thick
  });

  it('極太(3番目の太さ)は 20px で、ペンも消しゴムも同じ太さで描く', () => {
    const r = makeRenderer();
    const engine = new PadEngine(r, W, H);

    engine.set('pen', 0, 2);
    engine.pointerDown(100, 100);
    engine.pointerUp();
    engine.set('eraser', 0, 2);
    engine.pointerDown(200, 200);
    engine.pointerUp();

    const dots = (r.drawDot as ReturnType<typeof vi.fn>).mock.calls;
    expect(dots[0]![3]).toBe(20);
    expect(dots[1]![3]).toBe(20);
  });

  it('太さは細い順に 4、10、20 の3種類', () => {
    const r = makeRenderer();
    const engine = new PadEngine(r, W, H);
    const widths: number[] = [];

    for (const widthIndex of [0, 1, 2]) {
      engine.set('pen', 0, widthIndex);
      engine.pointerDown(100, 100);
      engine.pointerUp();
    }
    for (const call of (r.drawDot as ReturnType<typeof vi.fn>).mock.calls) {
      widths.push(call[3] as number);
    }
    expect(widths).toEqual([4, 10, 20]);
  });

  it('消しゴムは白色で描画される', () => {
    const r = makeRenderer();
    const engine = new PadEngine(r, W, H);

    engine.set('eraser', 0, 0);
    engine.pointerDown(100, 100);

    const [, , color] = (r.drawDot as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(color).toMatch(/^rgb\(255,255,255\)$/);
  });

  it('消しゴムで描いても hasContent は true にならない', () => {
    const r = makeRenderer();
    const engine = new PadEngine(r, W, H);

    engine.set('eraser', 0, 0);
    engine.pointerDown(100, 100);
    engine.pointerUp();

    expect(engine.hasContent).toBe(false);
  });

  it('境界外に出た後の pointerMove は描画されない', () => {
    const r = makeRenderer();
    const engine = new PadEngine(r, W, H);

    engine.pointerDown(100, 100);
    engine.pointerMove(600, 300); // 境界外 → 境界点まで線を引いて以降は無視
    const callsAfterOutOfBounds = (r.drawLine as ReturnType<typeof vi.fn>).mock.calls.length;

    engine.pointerMove(400, 300); // まだ無視
    expect(r.drawLine).toHaveBeenCalledTimes(callsAfterOutOfBounds); // 増えない
  });

  it('pointerUp 後に境界外フラグがリセットされ次の Down を受け付ける', () => {
    const r = makeRenderer();
    const engine = new PadEngine(r, W, H);

    engine.pointerDown(100, 100);
    engine.pointerMove(600, 300); // 境界外へ
    engine.pointerUp();

    // 次のタップは正常に受け付ける
    engine.pointerDown(200, 200);
    expect(r.drawDot).toHaveBeenCalledTimes(2);
  });
});

describe('PadEngine の塗りつぶし', () => {
  it('タップした点から、選んだペンの色の番号で1回だけ塗る', () => {
    const r = makeRenderer();
    const engine = new PadEngine(r, W, H);

    engine.set('fill', 5, 0); // 5番目の色(緑)
    engine.pointerDown(120, 340);
    engine.pointerUp();

    expect(r.fill).toHaveBeenCalledOnce();
    expect(r.fill).toHaveBeenCalledWith(120, 340, 5);
  });

  it('塗りつぶしでは点も線も描かない', () => {
    const r = makeRenderer();
    const engine = new PadEngine(r, W, H);

    engine.set('fill', 2, 1);
    engine.pointerDown(100, 100);
    engine.pointerUp();

    expect(r.drawDot).not.toHaveBeenCalled();
    expect(r.drawLine).not.toHaveBeenCalled();
  });

  it('ドラッグしても、塗り直さず、線も引かない', () => {
    const r = makeRenderer();
    const engine = new PadEngine(r, W, H);

    engine.set('fill', 2, 1);
    engine.pointerDown(100, 100);
    engine.pointerMove(150, 150);
    engine.pointerMove(200, 200);
    engine.pointerMove(600, 600); // 境界の外へ出ても何も起きない
    engine.pointerUp();

    expect(r.fill).toHaveBeenCalledOnce();
    expect(r.drawLine).not.toHaveBeenCalled();
    expect(r.drawDot).not.toHaveBeenCalled();
  });

  it('範囲の外をタップしても塗らない(境界ちょうどは塗る)', () => {
    const r = makeRenderer();
    const engine = new PadEngine(r, W, H);

    engine.set('fill', 0, 0);
    engine.pointerDown(-1, 100);
    engine.pointerUp();
    engine.pointerDown(100, H + 1);
    engine.pointerUp();
    expect(r.fill).not.toHaveBeenCalled();
    expect(engine.hasContent).toBe(false);

    engine.pointerDown(0, H);
    engine.pointerUp();
    expect(r.fill).toHaveBeenCalledOnce();
  });

  it('塗ったら hasContent が true になり、全消しで false に戻る', () => {
    const r = makeRenderer();
    const engine = new PadEngine(r, W, H);

    engine.set('fill', 0, 0);
    expect(engine.hasContent).toBe(false);
    engine.pointerDown(10, 10);
    engine.pointerUp();
    expect(engine.hasContent).toBe(true);

    engine.clearAll();
    expect(engine.hasContent).toBe(false);
  });

  it('塗ったあと、ペンに戻すと、いつもどおり線が引ける', () => {
    const r = makeRenderer();
    const engine = new PadEngine(r, W, H);

    engine.set('fill', 1, 2);
    engine.pointerDown(10, 10);
    engine.pointerUp();
    engine.set('pen', 1, 2);
    engine.pointerDown(50, 50);
    engine.pointerMove(80, 80);
    engine.pointerUp();

    expect(r.fill).toHaveBeenCalledOnce();
    expect(r.drawDot).toHaveBeenCalledOnce();
    expect(r.drawLine).toHaveBeenCalledOnce();
  });

  it('消しゴムは塗らない', () => {
    const r = makeRenderer();
    const engine = new PadEngine(r, W, H);

    engine.set('eraser', 0, 1);
    engine.pointerDown(100, 100);
    engine.pointerUp();

    expect(r.fill).not.toHaveBeenCalled();
  });
});

describe('toolAfterColorPick', () => {
  it('塗りつぶしの最中に色を選んでも、塗りつぶしのまま', () => {
    expect(toolAfterColorPick('fill')).toBe('fill');
  });

  it('ペンと消しゴムは、色を選ぶとペンになる', () => {
    expect(toolAfterColorPick('pen')).toBe('pen');
    expect(toolAfterColorPick('eraser')).toBe('pen');
  });
});
