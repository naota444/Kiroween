import type { GameView } from '@doodle-nearby/core';
import { LABELS } from '../labels.js';
import type { BoardDrawing } from '../state/app-state.js';
import { NameTag } from './name-tag.js';
import { ResultLayout } from './result-layout.js';

type Props = {
  game: GameView; // story の finished
  drawings: BoardDrawing[];
};

/**
 * story の結果: お題を見出しにして、コマを順番に並べる。
 * 各コマに、段階の名前と、描いた人の名札を付ける。飛ばしたコマは空き
 */
export function StoryResult({ game, drawings }: Props) {
  const title = game.prompt !== null && game.prompt !== '' ? game.prompt : LABELS.storyResultTitle;
  return (
    <ResultLayout
      className="story-result"
      label={LABELS.storyResultTitle}
      summary={<h2 className="story-result__title">{title}</h2>}
    >
      <ol className="story-result__panels">
        {game.panels.map((panel, i) => {
          const drawing =
            panel.drawingId === null
              ? undefined
              : drawings.find((d) => d.drawingId === panel.drawingId);
          return (
            <li key={`${i}-${panel.drawingId ?? 'blank'}`} className="story-result__panel">
              <span className="story-result__label">
                {`${i + 1}. ${panel.label ?? ''}`}
                {drawing !== undefined ? <NameTag identity={drawing.sender} size={22} /> : null}
              </span>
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
    </ResultLayout>
  );
}
