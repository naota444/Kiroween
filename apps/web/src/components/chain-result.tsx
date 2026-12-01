import type { GamePanelView, ParticipantIdentity } from '@doodle-nearby/core';
import '../styles/game.css';
import { NameTag } from './name-tag.js';

export const CHAIN_LABELS = {
  title: 'Picture Chain',
  skippedDrawing: 'Skipped',
  skippedWord: 'skipped',
  cantShow: "Can't show this drawing",
} as const;

/** 飛ばした場面の言葉(core の SKIPPED_WORD と同じ) */
const SKIPPED_WORD = '-';

type Props = {
  /** 絵と言葉(GameView.panels。i 番目の言葉は、i 番目の絵の言葉) */
  panels: GamePanelView[];
  /** drawingId から、絵の PNG(base64)を引く表。なければ(または null なら)表示できない */
  images: Readonly<Record<string, string | null>>;
  /** 順番(GameView.order)。i 番目の絵を描いた人を、order[i] として名札に出す */
  order?: ParticipantIdentity[];
};

/** しりとりの結果。絵と言葉を交互に並べる。props だけで動く */
export function ChainResult({ panels, images, order = [] }: Props) {
  return (
    <section className="chain-result" aria-label={CHAIN_LABELS.title}>
      <h2 className="chain-result__title">{CHAIN_LABELS.title}</h2>
      <ol className="chain-result__list">
        {panels.map((panel, i) => {
          const drawer = order[i] ?? null;
          const imageData = panel.drawingId === null ? null : (images[panel.drawingId] ?? null);
          return (
            // 絵と言葉は、同じ番号で並ぶ(順番が変わらないので、番号を key にしてよい)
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
                    {panel.drawingId === null ? CHAIN_LABELS.skippedDrawing : CHAIN_LABELS.cantShow}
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
          );
        })}
      </ol>
    </section>
  );
}
