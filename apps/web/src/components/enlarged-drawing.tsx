import type { ParticipantIdentity } from '@doodle-nearby/core';
import { useEffect, useState, type ReactNode } from 'react';
import '../styles/game.css';
import { NameTag } from './name-tag.js';

export const ENLARGED_LABELS = {
  close: 'Close',
  vote: 'Vote for this',
  voted: 'Voted',
  cantShow: "Can't show this drawing",
  dialog: 'Drawing',
} as const;

type Props = {
  /** 絵の PNG(base64。data: は付けない)。null なら、表示できないことを出す */
  imageData: string | null;
  /** 描いた人。null なら名札を出さない */
  sender?: ParticipantIdentity | null;
  /** 閉じる。閉じるボタンと Escape キーだけが呼ぶ(背景のタップでは閉じない) */
  onClose: () => void;
  /** 渡したときだけ、投票のボタンを出す(投票する人で、自分の絵でないとき) */
  onVote?: () => void;
  /** 投票済み。投票のボタンを押せなくして、「Voted」と出す */
  voted?: boolean;
  /** 絵の上に出す見出し(例: story の「Previous panel」)。なければ出さない */
  caption?: string | null;
  /** 絵の下、ボタンの上に出すもの(例: whats_this の答えの一覧)。なければ出さない */
  footer?: ReactNode;
};

/**
 * 共有ボードの絵を大きく見せる。props だけで動く。
 * 触れるのは「閉じる」と(渡されたときだけ)「投票」のボタンだけで、絵と背景はタッチを受けない
 */
export function EnlargedDrawing({
  imageData,
  sender = null,
  onClose,
  onVote,
  voted = false,
  caption = null,
  footer = null,
}: Props) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const showImage = imageData !== null && !imgError;

  return (
    <div className="enlarged" role="dialog" aria-modal="true" aria-label={ENLARGED_LABELS.dialog}>
      {caption !== null && <p className="enlarged__caption">{caption}</p>}
      <div className="enlarged__frame">
        {showImage ? (
          <img
            className="enlarged__img"
            src={`data:image/png;base64,${imageData}`}
            alt=""
            onError={() => setImgError(true)}
          />
        ) : (
          <p className="enlarged__missing">{ENLARGED_LABELS.cantShow}</p>
        )}
        {sender !== null && (
          <span className="enlarged__sender">
            <NameTag identity={sender} size={32} />
          </span>
        )}
      </div>
      {footer !== null && <div className="enlarged__footer">{footer}</div>}
      <div className="enlarged__actions">
        {onVote !== undefined && (
          <button
            type="button"
            className="btn btn--primary enlarged__vote"
            disabled={voted}
            onClick={onVote}
          >
            {voted ? ENLARGED_LABELS.voted : ENLARGED_LABELS.vote}
          </button>
        )}
        <button type="button" className="btn btn--secondary enlarged__close" onClick={onClose}>
          {ENLARGED_LABELS.close}
        </button>
      </div>
    </div>
  );
}
