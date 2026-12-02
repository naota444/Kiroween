import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  ENABLED_MODES,
  MIN_HUMANS,
  MODE_MIN_HUMANS,
  eligibleModes,
  ROOM_MODES,
  PANEL_LABELS,
  pickRoomMode,
  panelLabelIndex,
  type RoomMode,
} from './room-modes.js';

/** random() を 0 から 1 未満まで等間隔に動かして、選ばれた数を数える */
function sweep(enabled: readonly RoomMode[], steps = 1000): Map<RoomMode, number> {
  const counts = new Map<RoomMode, number>();
  for (let k = 0; k < steps; k++) {
    const mode = pickRoomMode(() => k / steps, enabled);
    counts.set(mode, (counts.get(mode) ?? 0) + 1);
  }
  return counts;
}

describe('MIN_HUMANS と MODE_MIN_HUMANS(プレイテスト 2)', () => {
  it('Start に必要な人数は 2 で、MODE_MIN_HUMANS の最小値と同じ', () => {
    expect(MIN_HUMANS).toBe(2);
    expect(Math.min(...ROOM_MODES.map((mode) => MODE_MIN_HUMANS[mode]))).toBe(MIN_HUMANS);
  });

  it('whats_this は 3、ほかのモードは 2', () => {
    expect(MODE_MIN_HUMANS).toEqual({
      theme_contest: 2,
      picture_chain: 2,
      whats_this: 3,
      story: 2,
      find_the_one: 2,
    });
  });

  it('eligibleModes: 人の数で選べるモードだけを、順番を変えずに返す', () => {
    expect(eligibleModes(ENABLED_MODES, 2)).toEqual(
      ENABLED_MODES.filter((mode) => mode !== 'whats_this'),
    );
    expect(eligibleModes(ENABLED_MODES, 3)).toEqual([...ENABLED_MODES]);
    expect(eligibleModes(['whats_this'], 2)).toEqual([]);
    expect(eligibleModes(ENABLED_MODES, 1)).toEqual([]);
  });
});

describe('ENABLED_MODES(プレイテスト 1)', () => {
  it('ROOM_MODES から find_the_one を除いた4つ(足し忘れの検出)', () => {
    const expected = ROOM_MODES.filter((mode) => mode !== 'find_the_one');
    expect([...ENABLED_MODES].sort()).toEqual([...expected].sort());
    expect(ENABLED_MODES).toHaveLength(4);
  });
  it('find_the_one は型の一覧に残る(古い部屋の状態を読むため)', () => {
    expect(ROOM_MODES).toContain('find_the_one');
    expect(ENABLED_MODES).not.toContain('find_the_one');
  });
  it('既定の ENABLED_MODES では、4つが同じ数ずつ選ばれ、find_the_one は選ばれない', () => {
    const steps = 1000;
    const counts = new Map<RoomMode, number>();
    for (let k = 0; k < steps; k++) {
      const mode = pickRoomMode(() => k / steps);
      counts.set(mode, (counts.get(mode) ?? 0) + 1);
    }
    expect(counts.has('find_the_one')).toBe(false);
    expect(counts.size).toBe(4);
    for (const mode of ENABLED_MODES) expect(counts.get(mode)).toBe(steps / 4);
  });
  it('どんな乱数でも、既定では find_the_one にならない(fast-check)', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), (r) => {
        expect(pickRoomMode(() => r)).not.toBe('find_the_one');
      }),
      { numRuns: 200 },
    );
  });
});
describe('pickRoomMode (Property 1)', () => {
  it('random() を等間隔に動かすと、5つが同じ数ずつ選ばれる', () => {
    const steps = 1000;
    const counts = sweep(ROOM_MODES, steps);
    expect(counts.size).toBe(ROOM_MODES.length);
    for (const mode of ROOM_MODES) expect(counts.get(mode)).toBe(steps / ROOM_MODES.length);
  });
  it('random() が 0 のとき最初、1 に近いとき最後の候補になる', () => {
    expect(pickRoomMode(() => 0, ROOM_MODES)).toBe(ROOM_MODES[0]);
    expect(pickRoomMode(() => 0.999999, ROOM_MODES)).toBe(ROOM_MODES[4]);
  });
  it('範囲外の乱数は端に収める', () => {
    expect(pickRoomMode(() => 1, ROOM_MODES)).toBe(ROOM_MODES[4]);
    expect(pickRoomMode(() => -0.5, ROOM_MODES)).toBe(ROOM_MODES[0]);
  });
  it('enabled が story だけなら、必ず story。既定は ENABLED_MODES', () => {
    expect([...sweep(['story'], 100).keys()]).toEqual(['story']);
    expect(ENABLED_MODES).toContain(pickRoomMode(() => 0.5));
    expect(ENABLED_MODES).toContain(pickRoomMode(() => 0.9));
  });
  it('enabled の一部だけが対象になる', () => {
    const counts = sweep(['story', 'whats_this'], 100);
    expect([...counts.keys()].sort()).toEqual(['story', 'whats_this']);
    expect(counts.get('story')).toBe(50);
  });
  it('どんな乱数でも、結果は ROOM_MODES のどれか(fast-check)', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 0.999999, noNaN: true }), (r) => {
        expect(ROOM_MODES).toContain(pickRoomMode(() => r, ROOM_MODES));
      }),
      { numRuns: 200 },
    );
  });
  it('enabled が空なら例外にする', () => {
    expect(() => pickRoomMode(() => 0, [])).toThrow();
  });
});
describe('panelLabelIndex (Property 3)', () => {
  for (let n = 2; n <= 8; n++) {
    it(`n=${n}: 値が減らず、最初が 0(Beginning)、最後が 3(Ending)`, () => {
      const values = Array.from({ length: n }, (_, i) => panelLabelIndex(i, n));
      for (let i = 1; i < values.length; i++) {
        expect(values[i]).toBeGreaterThanOrEqual(values[i - 1] as number);
      }
      expect(values[0]).toBe(0);
      expect(values[n - 1]).toBe(3);
      if (n >= 4) expect(new Set(values)).toEqual(new Set([0, 1, 2, 3]));
    });
  }
  it('n=2 は 0,3、n=3 は 0,2,3', () => {
    expect([0, 1].map((i) => panelLabelIndex(i, 2))).toEqual([0, 3]);
    expect([0, 1, 2].map((i) => panelLabelIndex(i, 3))).toEqual([0, 2, 3]);
  });
  it('n=4 では各値が1回ずつ', () => {
    expect([0, 1, 2, 3].map((i) => panelLabelIndex(i, 4))).toEqual([0, 1, 2, 3]);
  });
  it('n=5 は 0,0,1,2,3', () => {
    expect([0, 1, 2, 3, 4].map((i) => panelLabelIndex(i, 5))).toEqual([0, 0, 1, 2, 3]);
  });
  it('範囲外の i は 0〜3 に収める', () => {
    expect(panelLabelIndex(10, 4)).toBe(3);
    expect(panelLabelIndex(-1, 4)).toBe(0);
    expect(panelLabelIndex(5, 2)).toBe(3);
  });
  it('n が 1 以下でも 0(落ちない)', () => {
    expect(panelLabelIndex(0, 1)).toBe(0);
    expect(panelLabelIndex(0, 0)).toBe(0);
  });
  it('PANEL_LABELS は4段階', () => {
    expect(PANEL_LABELS).toHaveLength(4);
  });
});
