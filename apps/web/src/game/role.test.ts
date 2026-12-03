import { describe, expect, it } from 'vitest';
import { roleOf } from './role.js';
import { KEYS, finishedStoryView, lobbyView, storyView, who } from './test-support.js';

describe('roleOf', () => {
  it('game がない古い部屋は none', () => {
    expect(roleOf(null, who(KEYS[0]))).toBe('none');
  });
  it('lobby と finished', () => {
    expect(roleOf(lobbyView(1), who(KEYS[0]))).toBe('lobby');
    expect(roleOf(finishedStoryView(['a', null]), who(KEYS[0]))).toBe('finished');
  });
  it('story: 今のコマの人が drawer、ほかの参加者は waiting', () => {
    const view = storyView(3, 1);
    expect(roleOf(view, who(KEYS[1]))).toBe('drawer');
    expect(roleOf(view, who(KEYS[0]))).toBe('waiting');
    expect(roleOf(view, who(KEYS[2]))).toBe('waiting');
  });
  it('順番にいない人(途中参加)は spectator。自分の識別が分からないときも spectator', () => {
    const view = storyView(2, 0);
    expect(roleOf(view, who(KEYS[3]))).toBe('spectator');
    expect(roleOf(view, null)).toBe('spectator');
  });
  it('段階3〜5の場面: voting は voter、guessing は answerer、naming(プレイテスト 4 でやめた)は waiting、drawing は drawer', () => {
    const base = storyView(3, 0);
    const me = who(KEYS[0]);
    const withStep = (step: typeof base.step) => ({ ...base, step, actors: [me] });
    expect(roleOf(withStep('voting'), me)).toBe('voter');
    expect(roleOf(withStep('guessing'), me)).toBe('answerer');
    expect(roleOf(withStep('naming'), me)).toBe('waiting');
    expect(roleOf(withStep('drawing'), me)).toBe('drawer');
    expect(roleOf(withStep('turn'), me)).toBe('drawer');
  });
});
