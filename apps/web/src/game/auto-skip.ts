import type { ClientMessage, GameView, ParticipantIdentity } from '@doodle-nearby/core';
import { useEffect, useRef, useState } from 'react';

/** 60 秒の時刻(skipAvailableAt)のあと、自分の順番の分に足す余裕 */
export const AUTO_SKIP_MARGIN_MS = 1_000;
/** order の i 番目の人は、i × この値だけ遅らせる(全員が同時に送らない) */
export const AUTO_SKIP_STAGGER_MS = 1_500;
/** 送ったあと、version が変わらなければ、送り直すまでの時間 */
export const AUTO_SKIP_RETRY_MS = 5_000;
/** 1つの場面で送る最大の回数。使い切ったら、あきらめて Skip ボタンを出す */
export const AUTO_SKIP_MAX_TRIES = 6;

/** 最初に送る時刻までの待ち(ミリ秒。0 以上)。skipAvailableAt はサーバーの時計、nowMs は画面の時計 */
export function autoSkipDelay(skipAvailableAt: number, position: number, nowMs: number): number {
  return Math.max(
    0,
    skipAvailableAt + AUTO_SKIP_MARGIN_MS + position * AUTO_SKIP_STAGGER_MS - nowMs,
  );
}

const same = (a: ParticipantIdentity, b: ParticipantIdentity): boolean =>
  a.color === b.color && a.icon === b.icon;

type Options = {
  game: GameView | null;
  you: ParticipantIdentity | null;
  roomId: string;
  send: (message: ClientMessage) => void;
};

/**
 * 60 秒たったら、画面が自動で game_skip を送る(プレイテスト 3、判断 36)。
 * playing で、自分が order にいるときだけ。version が変わる(場面が進む)たびに、予約し直す。
 * 送って AUTO_SKIP_RETRY_MS たっても version が変わらなければ送り直し、AUTO_SKIP_MAX_TRIES 回で止めて gaveUp にする。
 * サーバーは、早い送信と重複を、エラーなしで捨てる(画面は何も出さない)
 */
export function useAutoSkip({ game, you, roomId, send }: Options): { gaveUp: boolean } {
  const [gaveUp, setGaveUp] = useState(false);
  const sendRef = useRef(send);
  sendRef.current = send;

  const position =
    game !== null && game.phase === 'playing' && you !== null
      ? game.order.findIndex((p) => same(p, you))
      : -1;
  const skipAt = game !== null && game.phase === 'playing' ? game.skipAvailableAt : null;
  const version = game?.version ?? -1;
  const eligible = position >= 0 && skipAt !== null;

  useEffect(() => {
    setGaveUp(false);
    if (!eligible || skipAt === null) return undefined;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fire = () => {
      sendRef.current({ type: 'game_skip', roomId });
      tries += 1;
      if (tries >= AUTO_SKIP_MAX_TRIES) {
        setGaveUp(true);
        return;
      }
      timer = setTimeout(fire, AUTO_SKIP_RETRY_MS);
    };
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(fire, autoSkipDelay(skipAt, position, Date.now()));
    };
    schedule();
    // 画面が消えていた間に時刻を過ぎたときは、戻ったときにすぐ送る(まだ送っていなければ)
    const onVisible = () => {
      if (document.visibilityState === 'visible' && tries === 0) schedule();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [eligible, skipAt, position, version, roomId]);

  return { gaveUp };
}
