import type { GamePanelView, ParticipantIdentity } from '@doodle-nearby/core';
import { Fragment } from 'react';
import '../styles/game.css';
import { NameTag } from './name-tag.js';
import { ResultLayout } from './result-layout.js';

export const CHAIN_LABELS = {
  title: 'Picture Chain',
  skippedDrawing: 'Skipped',
  skippedWord: 'skipped',
  cantShow: "Can't show this drawing",
  linked: 'Linked',
  broken: 'Not linked',
  links: 'Links:',
} as const;

/** 飛ばした Turn の言葉(core の SKIPPED_WORD と同じ) */
const SKIPPED_WORD = '-';

type Props = {
  /** 絵と言葉(GameView.panels。i 番目の言葉は、i 番目の Turn の言葉) */
  panels: GamePanelView[];
  /** drawingId から、絵の PNG(base64)を引く表。なければ(または null なら)表示できない */
  images: Readonly<Record<string, string | null>>;
  /** 順番(GameView.order)。i 番目の絵を描いた人を、order[i % order.length] として名札に出す */
  order?: ParticipantIdentity[];
  /**
   * 隣どうしの言葉がつながったか(GameResult.links。サーバーが決める)。
   * links[i] は、i 番目と i + 1 番目の間。画面では計算しない
   */
  links?: readonly boolean[];
};

/** しりとりの結果。絵と言葉を順に並べ、間に ✓ / ✗、最後に「Links: n / m」を出す。props だけで動く */
export function ChainResult({ panels, images, order = [], links = [] }: Props) {
  const linked = links.filter(Boolean).length;
  return (
    <ResultLayout
      className="chain-result"
      label={CHAIN_LABELS.title}
      summary={
        <>
          <h2 className="chain-result__title">{CHAIN_LABELS.title}</h2>
          <p className="chain-result__summary">{`${CHAIN_LABELS.links} ${linked} / ${links.length}`}</p>
        </>
      }
    >
      <ol className="chain-result__list">
        {panels.map((panel, i) => {
          const drawer = order.length === 0 ? null : (order[i % order.length] ?? null);
          const imageData = panel.drawingId === null ? null : (images[panel.drawingId] ?? null);
          const link = i < panels.length - 1 ? links[i] : undefined;
          return (
            // 絵と言葉は、同じ番号で並ぶ(順番が変わらないので、番号を key にしてよい)
            <Fragment key={i}>
              <li className="chain-result__step">
                <div className="chain-result__picture">
                  {imageData !== null ? (
                    <img
                      className="chain-result__img"
                      src={`data:image/png;base64,${imageData}`}
                      alt=""
                    />
                  ) : (
                    <span className="chain-result__missing">
                      {panel.drawingId === null
                        ? CHAIN_LABELS.skippedDrawing
                        : CHAIN_LABELS.cantShow}
                    </span>
                  )}
                  {drawer !== null && <NameTag identity={drawer} size={24} />}
                </div>
                {panel.word !== null && (
                  <p
                    className={`chain-result__word${panel.word === SKIPPED_WORD ? ' chain-result__word--skipped' : ''}`}
                  >
                    {panel.word === SKIPPED_WORD ? CHAIN_LABELS.skippedWord : panel.word}
                  </p>
                )}
              </li>
              {link !== undefined && (
                <li
                  className={`chain-result__link chain-result__link--${link ? 'yes' : 'no'}`}
                  aria-label={link ? CHAIN_LABELS.linked : CHAIN_LABELS.broken}
                >
                  {link ? '\u2713' : '\u2717'}
                </li>
              )}
            </Fragment>
          );
        })}
      </ol>
    </ResultLayout>
  );
}
