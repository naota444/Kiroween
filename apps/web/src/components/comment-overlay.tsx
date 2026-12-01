import type { ParticipantIdentity } from '@doodle-nearby/core';
import { useEffect, useState } from 'react';
import '../styles/game.css';
import { NameTag } from './name-tag.js';

/** 1つのコメントが、右から左へ流れきるまでの時間(ミリ秒) */
export const COMMENT_FLOW_MS = 6_000;
/** 流れるレーンの数 */
export const COMMENT_LANES = 4;
/** 同時に出す最大の数。超える分は、古いものから出さない */
export const COMMENT_MAX_VISIBLE = 6;

export const COMMENT_OVERLAY_LABEL = 'Comments';

/** 流すコメント1件(CommentAdded を、受け取った時刻と通し番号つきにしたもの) */
export type FlowingComment = {
  commentId: string;
  sender: ParticipantIdentity;
  /** 本文。必ず React のテキストとして出す */
  text: string;
  /** 受け取った時刻(epoch ミリ秒)。now との差で、流れの位置と消える時刻が決まる */
  addedAt: number;
  /** 通し番号。seq % COMMENT_LANES でレーンが決まる(同じコメントは同じレーンを保つ) */
  seq: number;
};

type Props = {
  comments: readonly FlowingComment[];
  /** 今の時刻(epoch ミリ秒)。呼び出し側が時計を進める(部品は時計を持たない) */
  now: number;
  /** 動きを減らす。省略すると、端末の prefers-reduced-motion に従う */
  reducedMotion?: boolean;
};

/** 流れている最中のコメントだけを、新しい側から最大 COMMENT_MAX_VISIBLE 件、古い順で返す */
export function visibleComments(
  comments: readonly FlowingComment[],
  now: number,
): FlowingComment[] {
  return comments.filter((c) => now - c.addedAt < COMMENT_FLOW_MS).slice(-COMMENT_MAX_VISIBLE);
}

const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';

/** 端末の prefers-reduced-motion を読む(matchMedia がない環境では false) */
function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () => typeof window !== 'undefined' && window.matchMedia?.(REDUCED_QUERY).matches === true,
  );
  useEffect(() => {
    if (typeof window === 'undefined' || window.matchMedia === undefined) return undefined;
    const query = window.matchMedia(REDUCED_QUERY);
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

/**
 * 共有ボードの上を流れるコメント。props だけで動く。
 * 約 6 秒で右から左へ流れ、レーンは 4 つ、同時に最大 6 件。タッチは受けない(pointer-events: none)。
 * prefers-reduced-motion では、流さずに、止まった一覧にする(消える時刻は同じ)
 */
export function CommentOverlay({ comments, now, reducedMotion }: Props) {
  const preferred = usePrefersReducedMotion();
  const reduced = reducedMotion ?? preferred;
  const visible = visibleComments(comments, now);

  if (reduced) {
    return (
      <ul
        className="comment-overlay comment-overlay--static"
        aria-label={COMMENT_OVERLAY_LABEL}
        data-motion="reduced"
      >
        {visible.map((c) => (
          <li key={c.commentId} className="comment-overlay__item comment-overlay__item--static">
            <NameTag identity={c.sender} size={20} />
            <span className="comment-overlay__text">{c.text}</span>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <ul
      className="comment-overlay comment-overlay--flow"
      aria-label={COMMENT_OVERLAY_LABEL}
      data-motion="flow"
    >
      {visible.map((c) => {
        const lane = ((c.seq % COMMENT_LANES) + COMMENT_LANES) % COMMENT_LANES;
        const elapsed = Math.max(0, now - c.addedAt);
        return (
          <li
            key={c.commentId}
            className={`comment-overlay__item comment-overlay__item--lane${lane}`}
            data-lane={lane}
            style={{
              top: `${lane * (100 / COMMENT_LANES)}%`,
              animationDuration: `${COMMENT_FLOW_MS}ms`,
              // 途中から描画しても、位置が合うように、経過した分だけ進めておく
              animationDelay: `-${elapsed}ms`,
            }}
          >
            <NameTag identity={c.sender} size={20} />
            <span className="comment-overlay__text">{c.text}</span>
          </li>
        );
      })}
    </ul>
  );
}
