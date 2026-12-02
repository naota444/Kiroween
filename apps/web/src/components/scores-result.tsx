import type { GameView, ParticipantIdentity } from '@doodle-nearby/core';
import '../styles/game.css';
import type { ReactNode } from 'react';
import { NameTag } from './name-tag.js';
import { ResultLayout } from './result-layout.js';

export const SCORES_LABELS = {
  title: 'Scores',
  winner: 'Winner',
  winners: 'Winners',
  noWinner: 'No winner this time',
  answerWas: 'The answer was',
  guessedBy: 'Guessed by',
  nobodyGuessed: 'Nobody guessed it',
} as const;

type Props = {
  /** 点数(GameView.scores)。null なら表を出さない */
  scores: GameView['scores'];
  /** 勝者(同点は全員。GameResult.winners を名札にしたもの)。空なら勝者なし */
  winners: ParticipantIdentity[];
  /** ラウンドの終わりの答え(GameView.reveal)。渡したときだけ、答えと正解者を出す */
  reveal?: GameView['reveal'];
  /** 要約(勝者と点数)の下に出す中身(全ラウンドの答えの一覧など)。スクロールする */
  details?: ReactNode;
};

const pointsText = (points: number): string => `${points} ${points === 1 ? 'pt' : 'pts'}`;
const keyOf = (identity: ParticipantIdentity): string => `${identity.color}:${identity.icon}`;

/** whats_this の点数と勝者(ラウンドの終わりの答えも出せる)。props だけで動く。点の多い順に並べる */
export function ScoresResult({ scores, winners, reveal = null, details = null }: Props) {
  const rows = [...(scores ?? [])].sort((a, b) => b.points - a.points);
  const winnerKeys = new Set(winners.map(keyOf));
  return (
    <ResultLayout
      className="scores-result"
      label={SCORES_LABELS.title}
      summary={
        <>
          {reveal !== null && (
            <p className="scores-result__reveal">
              {SCORES_LABELS.answerWas}{' '}
              <strong className="scores-result__word">{reveal.word}</strong>
              {' \u2013 '}
              {reveal.winner === null ? (
                SCORES_LABELS.nobodyGuessed
              ) : (
                <>
                  {SCORES_LABELS.guessedBy} <NameTag identity={reveal.winner} size={24} />
                </>
              )}
            </p>
          )}
          <h2 className="scores-result__title">{SCORES_LABELS.title}</h2>
          <p className="scores-result__winners">
            {winners.length === 0 ? (
              SCORES_LABELS.noWinner
            ) : (
              <>
                <span aria-hidden="true">{'\u{1F451}'}</span>
                <span>{winners.length === 1 ? SCORES_LABELS.winner : SCORES_LABELS.winners}</span>
                {winners.map((identity) => (
                  <NameTag key={keyOf(identity)} identity={identity} size={28} />
                ))}
              </>
            )}
          </p>
          <ol className="scores-result__list">
            {rows.map((row) => (
              <li
                key={keyOf(row.identity)}
                className={`scores-result__row${winnerKeys.has(keyOf(row.identity)) ? ' scores-result__row--winner' : ''}`}
              >
                <NameTag identity={row.identity} size={28} />
                <span className="scores-result__points">{pointsText(row.points)}</span>
              </li>
            ))}
          </ol>
        </>
      }
    >
      {details}
    </ResultLayout>
  );
}
