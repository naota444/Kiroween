import type { ParticipantIdentity } from '@doodle-nearby/core';
import { LABELS } from '../labels.js';
import type { BoardDrawing } from '../state/app-state.js';
import { NameTag } from './name-tag.js';

type Props = {
  drawing: BoardDrawing;
  canVote: boolean; // 投票できるのは、投票の場面で、まだ票を入れていない人が、他の人の絵を見ているときだけ
  onVote: () => void;
  onClose: () => void;
};

/** 絵を大きく見せる。閉じられる。投票できるときは、ここから投票する */
export function EnlargedDrawing({ drawing, canVote, onVote, onClose }: Props) {
  const sender: ParticipantIdentity = drawing.sender;
  return (
    <div className="enlarged" role="dialog" aria-label={LABELS.enlargedDrawing}>
      {drawing.imageData !== null ? (
        <img className="enlarged__img" src={`data:image/png;base64,${drawing.imageData}`} alt="" />
      ) : (
        <div className="enlarged__img enlarged__img--missing">{LABELS.cantShowDrawing}</div>
      )}
      <div className="enlarged__bar">
        <NameTag identity={sender} size={28} />
        <button className="btn btn--secondary" onClick={onClose}>
          {LABELS.close}
        </button>
        {canVote ? (
          <button className="btn btn--primary" onClick={onVote}>
            {LABELS.vote}
          </button>
        ) : null}
      </div>
    </div>
  );
}
