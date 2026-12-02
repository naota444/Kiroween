import type { ParticipantIdentity } from '@doodle-nearby/core';
import '../styles/game.css';
import { NameTag } from './name-tag.js';
import { ResultLayout } from './result-layout.js';

export const VOTE_RESULT_LABELS = {
  title: 'Result',
  winner: 'Winner',
  winners: 'Winners',
  noWinner: 'No winner this time',
  cantShow: "Can't show this drawing",
  enlarge: 'Enlarge drawing',
  judgePick: "AI judge's pick",
} as const;

/** 結果に並べる絵1枚(theme_contest と find_the_one) */
export type VoteEntry = {
  drawingId: string;
  /** 描いた人。分からなければ null */
  sender: ParticipantIdentity | null;
  /** 絵の PNG(base64)。null なら表示できない */
  imageData: string | null;
  /** もらった票の数(GameResult.tally[drawingId]) */
  votes: number;
  /** 票が最大の絵の持ち主か(GameResult.winners に入っている) */
  winner: boolean;
};

type Props = {
  /** お題または条件(GameView.prompt)。なければ出さない */
  prompt: string | null;
  entries: VoteEntry[];
  /** 勝者(同点は全員)。空なら勝者なし */
  winners: ParticipantIdentity[];
  /** 渡すと、絵をタップして拡大できる */
  onEnlarge?: (drawingId: string) => void;
  /** AI 審査員が同点を決めたとき(GameResult.judge)。null や省略は、審査なし(今までの表示) */
  judge?: { winner: ParticipantIdentity; reason: string } | null;
};

const votesText = (votes: number): string => `${votes} ${votes === 1 ? 'vote' : 'votes'}`;

/** 描いて投票のゲームの結果。props だけで動く。票の多い順に並べる */
export function VoteResult({ prompt, entries, winners, onEnlarge, judge = null }: Props) {
  const sorted = [...entries].sort((a, b) => b.votes - a.votes);
  return (
    <ResultLayout
      className="vote-result"
      label={VOTE_RESULT_LABELS.title}
      summary={
        <>
          <h2 className="vote-result__title">{VOTE_RESULT_LABELS.title}</h2>
          {prompt !== null && <p className="vote-result__prompt">{prompt}</p>}
          <p className="vote-result__winners">
            {winners.length === 0 ? (
              VOTE_RESULT_LABELS.noWinner
            ) : (
              <>
                <span className="vote-result__crown" aria-hidden="true">
                  {'\u{1F451}'}
                </span>
                <span>
                  {winners.length === 1 ? VOTE_RESULT_LABELS.winner : VOTE_RESULT_LABELS.winners}
                </span>
                {winners.map((identity) => (
                  <NameTag
                    key={`${identity.color}:${identity.icon}`}
                    identity={identity}
                    size={28}
                  />
                ))}
              </>
            )}
          </p>
          {judge !== null && (
            <p className="vote-result__judge">
              <NameTag identity={judge.winner} size={24} />
              <span className="vote-result__badge">{VOTE_RESULT_LABELS.judgePick}</span>
              <span className="vote-result__reason">{judge.reason}</span>
            </p>
          )}
        </>
      }
    >
      <ul className="vote-result__list">
        {sorted.map((entry) => (
          <li
            key={entry.drawingId}
            className={`vote-result__item${entry.winner ? ' vote-result__item--winner' : ''}`}
          >
            {entry.imageData === null ? (
              <span className="vote-result__missing">{VOTE_RESULT_LABELS.cantShow}</span>
            ) : onEnlarge === undefined ? (
              <img
                className="vote-result__img"
                src={`data:image/png;base64,${entry.imageData}`}
                alt=""
              />
            ) : (
              <button
                type="button"
                className="vote-result__thumb"
                aria-label={VOTE_RESULT_LABELS.enlarge}
                onClick={() => onEnlarge(entry.drawingId)}
              >
                <img
                  className="vote-result__img"
                  src={`data:image/png;base64,${entry.imageData}`}
                  alt=""
                />
              </button>
            )}
            <span className="vote-result__meta">
              {entry.sender !== null && <NameTag identity={entry.sender} size={24} />}
              <span className="vote-result__votes">{votesText(entry.votes)}</span>
            </span>
          </li>
        ))}
      </ul>
    </ResultLayout>
  );
}
