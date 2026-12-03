import { describe, expect, it } from 'vitest';
import { SKIP_AFTER_MS, type RoomMode } from '../room-modes.js';
import { reduceGame } from './index.js';
import { LOBBY, keys, makeCtx } from './test-support.js';
import type { GameData, GameEvent, PlayerKey } from './types.js';
import { toGameView } from './view.js';

// プレイテスト 4: 時間は 60 秒(判断 43)。全モード・全場面で、境目が同じであること
const START = 1_000;
const players = keys(3);

function start(mode: RoomMode): GameData {
  const r = reduceGame(
    LOBBY,
    { type: 'start', players },
    makeCtx({ now: START, enabledModes: [mode] }),
  );
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function apply(state: GameData, event: GameEvent, now: number): GameData {
  const r = reduceGame(state, event, makeCtx({ now }));
  if (!r.ok) throw new Error(`${event.type}: ${r.error}`);
  return r.state;
}

/** その場面の始まりの時刻 */
function stepStart(state: GameData): number {
  if (state.phase !== 'playing') throw new Error('not playing');
  return state.stepStartedAt;
}

/** 場面の始まりから 60 秒の 1 ms 前は断られ、ちょうどで受け付けられる */
function expectBoundary(state: GameData, label: string) {
  const at = stepStart(state);
  const by = players[0] as PlayerKey;
  expect(toGameView(state, 3).skipAvailableAt, label).toBe(at + SKIP_AFTER_MS);
  const early = reduceGame(state, { type: 'skip', by }, makeCtx({ now: at + SKIP_AFTER_MS - 1 }));
  expect(early, label).toEqual({ ok: false, error: 'wrong_phase' });
  const onTime = reduceGame(state, { type: 'skip', by }, makeCtx({ now: at + SKIP_AFTER_MS }));
  expect(onTime.ok, label).toBe(true);
}

describe('60 秒(Property 29、判断 43)', () => {
  it('SKIP_AFTER_MS は 60,000', () => {
    expect(SKIP_AFTER_MS).toBe(60_000);
  });

  it('story の描く場面', () => {
    expectBoundary(start('story'), 'story');
  });

  it('theme_contest の描く場面と、投票の場面と、審査の場面', () => {
    const drawing = start('theme_contest');
    expectBoundary(drawing, 'theme_contest drawing');
    let state = drawing;
    for (const key of players) {
      state = apply(state, { type: 'drawing', by: key, drawingId: `d-${key}` }, START + 10);
    }
    expect(state).toMatchObject({ step: 'voting' });
    expectBoundary(state, 'theme_contest voting');
    // 1票ずつに割れて同点になり、審査の場面へ
    const [a, b, c] = players as [PlayerKey, PlayerKey, PlayerKey];
    state = apply(state, { type: 'vote', by: a, drawingId: `d-${b}` }, START + 20);
    state = apply(state, { type: 'vote', by: b, drawingId: `d-${c}` }, START + 20);
    state = apply(state, { type: 'vote', by: c, drawingId: `d-${a}` }, START + 20);
    expect(state).toMatchObject({ step: 'judging' });
    expectBoundary(state, 'theme_contest judging');
  });

  it('whats_this の描く場面と、推測の場面', () => {
    const drawing = start('whats_this');
    expectBoundary(drawing, 'whats_this drawing');
    if (drawing.phase !== 'playing' || drawing.mode !== 'whats_this') throw new Error('mode');
    const drawer = drawing.order[drawing.round - 1] as PlayerKey;
    const guessing = apply(drawing, { type: 'drawing', by: drawer, drawingId: 'pic' }, START + 10);
    expect(guessing).toMatchObject({ step: 'guessing' });
    expectBoundary(guessing, 'whats_this guessing');
  });

  it('picture_chain の描く場面と、読み取りの場面', () => {
    const drawing = start('picture_chain');
    expectBoundary(drawing, 'picture_chain drawing');
    if (drawing.phase !== 'playing' || drawing.mode !== 'picture_chain') throw new Error('mode');
    const actor = drawing.order[0] as PlayerKey;
    const reading = apply(drawing, { type: 'drawing', by: actor, drawingId: 'd0' }, START + 10);
    expect(reading).toMatchObject({ step: 'reading' });
    expectBoundary(reading, 'picture_chain reading');
  });
});
