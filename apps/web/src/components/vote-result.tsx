import { identityFromKey } from '@doodle-nearby/core';
import type { GameView } from '@doodle-nearby/core';
import { LABELS } from '../labels.js';
import type { BoardDrawing } from '../state/app-state.js';
import { NameTag } from './name-tag.js';

type Props = {
  game: GameView; // theme_contest か find_the_one の finished
  drawings: BoardDrawing[];
};

/** 描いて投票の結果: 勝者を名札で、絵ごとの票数を並べる */
export function VoteResult({ game, drawings }: Props) {
  const result = game.result;
  const winners = (result?.winners ?? []).flatMap((key) => {
    const identity = identityFromKey(key);
    return identity === null ? [] : [identity];
  });
  const tally = Object.entries(result?.tally ?? {});
  const title = winners.length === 0 ? null : winners.length === 1 ? LABELS.winner : LABELS.tie;
  return (
    <section className="vote-result" aria-label={LABELS.winner}>
      {title === null ? (
        <p className="vote-result__title">{LABELS.noWinner}</p>
      ) : (
        <p className="vote-result__title">
          {title}
          <span className="vote-result__winners">
            {winners.map((w) => (
              <NameTag key={`${w.color}:${w.icon}`} identity={w} size={28} />
            ))}
          </span>
        </p>
      )}
      <ul className="vote-result__list">
        {tally.map(([drawingId, count]) => {
          const drawing = drawings.find((d) => d.drawingId === drawingId);
          return (
            <li key={drawingId} className="vote-result__item">
              {drawing?.imageData ? (
                <img
                  className="vote-result__img"
                  src={`data:image/png;base64,${drawing.imageData}`}
                  alt=""
                />
              ) : (
                <span className="vote-result__img vote-result__img--missing">
                  {LABELS.cantShowDrawing}
                </span>
              )}
              <span className="vote-result__count">
                {drawing ? <NameTag identity={drawing.sender} size={22} /> : null}
                {`${LABELS.votes} ${count}`}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
