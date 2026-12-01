import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  ENABLED_MODES,
  MIN_HUMANS,
  ROOM_MODES,
  PANEL_LABELS,
  pickRoomMode,
  playableModes,
  panelLabelIndex,
  type RoomMode,
} from './room-modes.js';

const FOUR = ROOM_MODES.filter((mode) => mode !== 'whats_this');

/** random() を 0 から 1 未満まで等間隔に動かして、選ばれた数を数える */
function sweep(humans: number, enabled: readonly RoomMode[], steps = 1000): Map<RoomMode, number> {
  const counts = new Map<RoomMode, number>();
  for (let k = 0; k < steps; k++) {
    const mode = pickRoomMode(() => k / steps, humans, enabled);
    counts.set(mode, (counts.get(mode) ?? 0) + 1);
  }
  return counts;
}

describe('MIN_HUMANS', () => {
  it('whats_this だけが 2 で、ほかの4つは 1', () => {
    expect(Object.keys(MIN_HUMANS).sort()).toEqual([...ROOM_MODES].sort());
    for (const mode of ROOM_MODES) {
      expect(MIN_HUMANS[mode]).toBe(mode === 'whats_this' ? 2 : 1);
    }
  });
});

describe('ENABLED_MODES(段階2)', () => {
  it('story だけ。MIN_HUMANS が 1 のモードを含む', () => {
    expect(ENABLED_MODES).toEqual(['story']);
    expect(ENABLED_MODES.some((mode) => MIN_HUMANS[mode] === 1)).toBe(true);
  });
});

describe('playableModes', () => {
  it('人が1人のときは whats_this を除く4つ、2人以上では5つ(ROOM_MODES の順)', () => {
    expect(playableModes(1, ROOM_MODES)).toEqual(FOUR);
    for (let humans = 2; humans <= 8; humans++) {
      expect(playableModes(humans, ROOM_MODES)).toEqual(ROOM_MODES);
    }
  });
  it('人の数が 1 未満や小数でも、空にならず、1人として扱う', () => {
    expect(playableModes(0, ROOM_MODES)).toEqual(FOUR);
    expect(playableModes(-3, ROOM_MODES)).toEqual(FOUR);
    expect(playableModes(Number.NaN, ROOM_MODES)).toEqual(FOUR);
    expect(playableModes(1.9, ROOM_MODES)).toEqual(FOUR);
    expect(playableModes(2.1, ROOM_MODES)).toEqual(ROOM_MODES);
  });
  it('enabled に入っていないモードは含まれない。既定は ENABLED_MODES', () => {
    expect(playableModes(8, ['story', 'whats_this'])).toEqual(['whats_this', 'story']);
    expect(playableModes(1, ['story', 'whats_this'])).toEqual(['story']);
    expect(playableModes(8)).toEqual(ENABLED_MODES);
  });
});

describe('pickRoomMode (Property 1)', () => {
  it('人が1人のとき、random() がどんな値でも whats_this は選ばれず、ほかの4つが同じ数ずつ選ばれる', () => {
    const steps = 1000;
    const counts = sweep(1, ROOM_MODES, steps);
    expect(counts.has('whats_this')).toBe(false);
    expect([...counts.keys()].sort()).toEqual([...FOUR].sort());
    for (const mode of FOUR) expect(counts.get(mode)).toBe(steps / FOUR.length);
  });
  it('人が2人から8人のとき、5つすべてが同じ数ずつ選ばれる', () => {
    const steps = 1000;
    for (let humans = 2; humans <= 8; humans++) {
      const counts = sweep(humans, ROOM_MODES, steps);
      expect(counts.size).toBe(ROOM_MODES.length);
      for (const mode of ROOM_MODES) expect(counts.get(mode)).toBe(steps / ROOM_MODES.length);
    }
  });
  it('random() が 0 のとき最初、1 に近いとき最後の候補になる', () => {
    expect(pickRoomMode(() => 0, 2, ROOM_MODES)).toBe(ROOM_MODES[0]);
    expect(pickRoomMode(() => 0.999999, 2, ROOM_MODES)).toBe(ROOM_MODES[4]);
    expect(pickRoomMode(() => 0, 1, ROOM_MODES)).toBe(FOUR[0]);
    expect(pickRoomMode(() => 0.999999, 1, ROOM_MODES)).toBe(FOUR[3]);
  });
  it('範囲外の乱数は端に収める', () => {
    expect(pickRoomMode(() => 1, 2, ROOM_MODES)).toBe(ROOM_MODES[4]);
    expect(pickRoomMode(() => -0.5, 2, ROOM_MODES)).toBe(ROOM_MODES[0]);
  });
  it('enabled が story だけなら、人の数にかかわらず、必ず story', () => {
    for (const humans of [1, 2, 5, 8]) {
      expect([...sweep(humans, ['story'], 100).keys()]).toEqual(['story']);
    }
    expect(pickRoomMode(() => 0.5, 3)).toBe('story');
  });
  it('人の数だけで決まり、候補は playableModes のどれか(fast-check)', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 0.999999, noNaN: true }),
        fc.integer({ min: 1, max: 8 }),
        (r, humans) => {
          const mode = pickRoomMode(() => r, humans, ROOM_MODES);
          expect(playableModes(humans, ROOM_MODES)).toContain(mode);
          if (humans === 1) expect(mode).not.toBe('whats_this');
        },
      ),
      { numRuns: 200 },
    );
  });
  it('選ぶ対象が空になる enabled は例外にする', () => {
    expect(() => pickRoomMode(() => 0, 1, ['whats_this'])).toThrow();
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
