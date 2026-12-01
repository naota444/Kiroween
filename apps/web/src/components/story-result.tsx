import type { GameView } from '@doodle-nearby/core';
import { LABELS } from '../labels.js';
import type { BoardDrawing } from '../state/app-state.js';

type Props = {
  game: GameView; // story の finished
  drawings: BoardDrawing[];
};

/** story の結果: コマを順番に並べ、段階の名前を付ける。飛ばしたコマは空き */
export function StoryResult({ game, drawings }: Props) {
  return (
    <section className="story-result" aria-label={LABELS.storyResultTitle}>
      <h2 className="story-result__title">{LABELS.storyResultTitle}</h2>
      <ol className="story-result__panels">
        {game.panels.map((panel, i) => {
          const drawing =
            panel.drawingId === null
              ? undefined
              : drawings.find((d) => d.drawingId === panel.drawingId);
          return (
            <li key={`${i}-${panel.drawingId ?? 'blank'}`} className="story-result__panel">
              <span className="story-result__label">{`${i + 1}. ${panel.label ?? ''}`}</span>
              {drawing?.imageData ? (
                <img
                  className="story-result__img"
                  src={`data:image/png;base64,${drawing.imageData}`}
                  alt=""
                />
              ) : (
                <span className="story-result__blank">{LABELS.skippedPanel}</span>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
