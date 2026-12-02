import type { GameView } from '@doodle-nearby/core';
import type { AnswerEntry, AnswerRound } from '../state/app-state.js';
import '../styles/game.css';
import { NameTag } from './name-tag.js';

export const ANSWER_LIST_LABELS = {
  title: 'Answers',
  winner: 'Winner',
  empty: 'No answers yet',
  round: (n: number) => `Round ${n}`,
} as const;

const keyOf = (entry: AnswerEntry): string => entry.commentId;

type ListProps = {
  /** そのラウンドの答え(届いた順) */
  entries: readonly AnswerEntry[];
  /** 見出し。省略すると「Answers」 */
  title?: string;
};

/**
 * whats_this の答えの一覧。名札と答えを、届いた順に並べる。
 * 勝った答え(correct)には ✓ と「Winner」を付けて目立たせる。本文は、必ずテキストとして出す。props だけで動く
 */
export function AnswerList({ entries, title = ANSWER_LIST_LABELS.title }: ListProps) {
  return (
    <section className="answer-list" aria-label={title}>
      <h3 className="answer-list__title">{title}</h3>
      {entries.length === 0 ? (
        <p className="answer-list__empty">{ANSWER_LIST_LABELS.empty}</p>
      ) : (
        <ol className="answer-list__items">
          {entries.map((entry) => (
            <li
              key={keyOf(entry)}
              className={`answer-list__item${entry.correct ? ' answer-list__item--correct' : ''}`}
            >
              <NameTag identity={entry.sender} size={22} />
              <span className="answer-list__text">{entry.text}</span>
              {entry.correct ? (
                <span className="answer-list__winner">
                  <span aria-hidden="true">{'\u2713'}</span> {ANSWER_LIST_LABELS.winner}
                </span>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** 結果の画面: 全ラウンドの一覧を、ラウンドの順に「Round n」の見出し付きで並べる。答えのないラウンドは出さない */
export function AnswerRounds({ rounds }: { rounds: readonly AnswerRound[] }) {
  const sorted = [...rounds].filter((r) => r.entries.length > 0).sort((a, b) => a.round - b.round);
  if (sorted.length === 0) return null;
  return (
    <div className="answer-rounds">
      {sorted.map((r) => (
        <AnswerList
          key={r.drawingId}
          entries={r.entries}
          title={ANSWER_LIST_LABELS.round(r.round)}
        />
      ))}
    </div>
  );
}

/**
 * playing の whats_this で出す一覧(結果の画面は AnswerRounds)。
 * 推測の場面: 今のラウンド(出題の絵の drawingId のもの。まだ答えがなければ空)。
 * 描く場面: 前のラウンドの答えが公開されている間(reveal があるとき)だけ、前のラウンド(round - 1)。
 * 前のラウンドに答えがなかったときは空。それ以外は null(出さない)
 */
export function answersToShow(
  game: GameView | null,
  answers: readonly AnswerRound[],
): readonly AnswerEntry[] | null {
  if (game === null || game.mode !== 'whats_this' || game.phase !== 'playing') return null;
  if (game.step === 'guessing') {
    const drawingId = game.panels[0]?.drawingId ?? null;
    if (drawingId === null) return null;
    return answers.find((r) => r.drawingId === drawingId)?.entries ?? [];
  }
  if (game.reveal === null) return null;
  return answers.find((r) => r.round === game.round - 1)?.entries ?? [];
}
