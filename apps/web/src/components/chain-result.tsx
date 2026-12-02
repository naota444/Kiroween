import {
  identityFromKey,
  type ChainResult as ChainData,
  type ChainTurnResult,
} from '@doodle-nearby/core';
import '../styles/game.css';
import { NameTag } from './name-tag.js';
import { ResultLayout } from './result-layout.js';

export const CHAIN_LABELS = {
  title: 'Picture Chain',
  skippedDrawing: 'Skipped',
  cantShow: "Can't show this drawing",
  noAnswer: 'No answer',
  meant: 'Meant:',
  aiSaw: 'AI saw:',
  also: 'also:',
  cantRead: "AI couldn't read this",
  unreadSome: "AI couldn't read some drawings",
  sameWord: 'Same word',
  linked: 'Linked',
  broken: 'Not linked',
  leftEnd: 'Players left, so the chain ended.',
} as const;

type Props = {
  /** 結果(GameResult.chain。サーバーが決める。画面では、つながりも Reading も計算しない) */
  chain: ChainData;
  /** drawingId から、絵の PNG(base64)を引く表。なければ(または null なら)表示できない */
  images: Readonly<Record<string, string | null>>;
};

const turnsText = (n: number): string => `${n} ${n === 1 ? 'turn' : 'turns'}`;

/** 終わった理由の1行 */
export function endText(chain: ChainData): string {
  const { reason, turn } = chain.end;
  switch (reason) {
    case 'broken':
      return `Turn ${turn + 1} didn't link to the one before.`;
    case 'repeat': {
      const word = chain.turns[turn]?.reading ?? null;
      return word === null
        ? `Turn ${turn + 1} was the same word as an earlier one.`
        : `The AI saw \u201C${word}\u201D again.`;
    }
    case 'limit':
      return `All ${chain.turns.length} turns done.`;
    case 'left':
      return CHAIN_LABELS.leftEnd;
  }
}

/** AI の読み(Reading)と、ほかの候補。candidates をそのまま使う */
function AiLine({ turn }: { turn: ChainTurnResult }) {
  if (turn.drawingId === null) return null;
  const reading = turn.reading ?? turn.candidates[0] ?? null;
  if (reading === null) {
    return <p className="chain-result__ai chain-result__ai--none">{CHAIN_LABELS.cantRead}</p>;
  }
  const others = turn.candidates.filter((c) => c !== reading);
  return (
    <p className="chain-result__ai">
      {`${CHAIN_LABELS.aiSaw} ${reading}`}
      {others.length > 0 ? (
        <span className="chain-result__also">{` (${CHAIN_LABELS.also} ${others.join(', ')})`}</span>
      ) : null}
    </p>
  );
}

/** しりとりの結果。要約(Turn の数と終わった理由)を上に固定し、Turn ごとのカードをスクロールで見せる。props だけで動く */
export function ChainResult({ chain, images }: Props) {
  return (
    <ResultLayout
      className="chain-result"
      label={CHAIN_LABELS.title}
      summary={
        <>
          <h2 className="chain-result__title">{CHAIN_LABELS.title}</h2>
          <p className="chain-result__summary">{turnsText(chain.turns.length)}</p>
          <p className="chain-result__end">{endText(chain)}</p>
          {chain.unread > 0 ? (
            <p className="chain-result__unread">{CHAIN_LABELS.unreadSome}</p>
          ) : null}
        </>
      }
    >
      <ol className="chain-result__list">
        {chain.turns.map((turn, i) => {
          const drawer = turn.drawer === null ? null : identityFromKey(turn.drawer);
          const imageData = turn.drawingId === null ? null : (images[turn.drawingId] ?? null);
          const ended = chain.end.turn === i;
          const mark =
            ended && chain.end.reason === 'repeat'
              ? {
                  kind: 'no',
                  text: `\u2717 ${CHAIN_LABELS.sameWord}`,
                  label: CHAIN_LABELS.sameWord,
                }
              : turn.linked === false
                ? { kind: 'no', text: '\u2717', label: CHAIN_LABELS.broken }
                : turn.linked === true
                  ? { kind: 'yes', text: '\u2713', label: CHAIN_LABELS.linked }
                  : null;
          return (
            // 順番が変わらないので、番号を key にしてよい
            <li key={i} className="chain-result__step">
              <div className="chain-result__picture">
                {imageData !== null ? (
                  <img
                    className="chain-result__img"
                    src={`data:image/png;base64,${imageData}`}
                    alt=""
                  />
                ) : (
                  <span className="chain-result__missing">
                    {turn.drawingId === null ? CHAIN_LABELS.skippedDrawing : CHAIN_LABELS.cantShow}
                  </span>
                )}
                {drawer !== null && <NameTag identity={drawer} size={24} />}
              </div>
              {turn.drawingId !== null && (
                <p
                  className={`chain-result__intent${turn.intent === null ? ' chain-result__intent--none' : ''}`}
                >
                  {turn.intent === null
                    ? CHAIN_LABELS.noAnswer
                    : `${CHAIN_LABELS.meant} ${turn.intent}`}
                </p>
              )}
              <AiLine turn={turn} />
              {turn.linkedFrom !== null && turn.reading !== null && (
                <p className="chain-result__via">{`${turn.linkedFrom} \u2192 ${turn.reading}`}</p>
              )}
              {mark !== null && (
                <p
                  className={`chain-result__mark chain-result__mark--${mark.kind}`}
                  aria-label={mark.label}
                >
                  {mark.text}
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </ResultLayout>
  );
}
