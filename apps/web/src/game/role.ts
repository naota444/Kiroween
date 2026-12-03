import type { GameView, ParticipantIdentity } from '@doodle-nearby/core';

/** 下の画面を切り替えるための、いまの自分の役割 */
export type Role =
  | 'none' // game がない古い部屋。今までどおり、キャンバスだけ
  | 'lobby'
  | 'finished'
  | 'drawer' // いま描く
  | 'answerer' // いま答えを送る(段階4〜5)
  | 'voter' // いま投票する(段階3)
  | 'waiting' // 参加者だが、いまの番ではない
  | 'spectator'; // ゲームの途中から入った人

const same = (a: ParticipantIdentity, b: ParticipantIdentity): boolean =>
  a.color === b.color && a.icon === b.icon;

/**
 * 自分の役割。ゲームに参加していた人(order にいる人)のうち、actors にいる人が、場面に応じて
 * 描く人・答える人・投票する人になる。order にいない人は Spectator。
 */
export function roleOf(view: GameView | null, you: ParticipantIdentity | null): Role {
  if (view === null) return 'none';
  if (view.phase === 'lobby') return 'lobby';
  if (view.phase === 'finished') return 'finished';
  if (you === null || !view.order.some((p) => same(p, you))) return 'spectator';
  if (!view.actors.some((p) => same(p, you))) return 'waiting';
  switch (view.step) {
    case 'voting':
      return 'voter';
    case 'guessing':
      return 'answerer';
    case 'naming':
      // naming はプレイテスト 4 でやめた。古い View が届いても、何もさせない
      return 'waiting';
    default:
      return 'drawer';
  }
}
