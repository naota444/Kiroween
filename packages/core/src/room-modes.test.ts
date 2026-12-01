import { describe, expect, it } from 'vitest';
import {
  ROOM_MODES,
  PANEL_LABELS,
  pickRoomMode,
  panelLabelIndex,
  type RoomMode,
} from './room-modes.js';

describe('pickRoomMode (Property 1)', () => {
  it('random() を等間隔に動かすと、5つが同じ数ずつ選ばれる', () => {
    const steps = 1000;
    const counts = new Map<RoomMode, number>();
    for (let k = 0; k < steps; k++) {
      const mode = pickRoomMode(() => k / steps);
      expect(ROOM_MODES).toContain(mode);
      counts.set(mode, (counts.get(mode) ?? 0) + 1);
    }
    expect(counts.size).toBe(ROOM_MODES.length);
    for (const mode of ROOM_MODES) {
      expect(counts.get(mode)).toBe(steps / ROOM_MODES.length);
    }
  });

  it('範囲外の乱数でも ROOM_MODES のどれかを返す', () => {
    expect(pickRoomMode(() => 1)).toBe(ROOM_MODES[4]);
    expect(pickRoomMode(() => -0.5)).toBe(ROOM_MODES[0]);
  });
});

describe('panelLabelIndex (Property 3)', () => {
  for (let n = 4; n <= 8; n++) {
    it(`n=${n}: 値が減らず、0〜3 がすべて現れる`, () => {
      const values = Array.from({ length: n }, (_, i) => panelLabelIndex(i, n));
      for (let i = 1; i < values.length; i++) {
        expect(values[i]).toBeGreaterThanOrEqual(values[i - 1] as number);
      }
      expect(new Set(values)).toEqual(new Set([0, 1, 2, 3]));
    });
  }

  it('n=4 では各値が1回ずつ', () => {
    expect([0, 1, 2, 3].map((i) => panelLabelIndex(i, 4))).toEqual([0, 1, 2, 3]);
  });

  it('n=5 は 0,0,1,2,3', () => {
    expect([0, 1, 2, 3, 4].map((i) => panelLabelIndex(i, 5))).toEqual([0, 0, 1, 2, 3]);
  });

  it('範囲外の i は 0〜3 に収める', () => {
    expect(panelLabelIndex(10, 4)).toBe(3);
    expect(panelLabelIndex(-1, 4)).toBe(0);
  });

  it('PANEL_LABELS は4段階', () => {
    expect(PANEL_LABELS).toHaveLength(4);
  });
});
