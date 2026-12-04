import type { Tool } from '../canvas/pad-engine.js';
import { PALETTE, PEN_COLORS } from '../canvas/palette.js';
import { LABELS } from '../labels.js';

type Props = {
  tool: Tool;
  colorIndex: number;
  onSelect: (colorIndex: number) => void;
  /** 戻せる操作があるか。ないときは undo ボタンを押せない(要件 2.15) */
  canUndo: boolean;
  /** 1つ戻る(要件 2.14) */
  onUndo: () => void;
};

/**
 * ペンの色の一覧。額縁の脇に縦に並べる。選んでいる色には白い輪を付ける。
 * 色を使うのはペンと塗りつぶし(消しゴムは白で消すので、色は強調しない)。
 * いちばん下(色のあと)に、1つ戻る(undo)のボタンを置く
 */
export function ColorPalette({ tool, colorIndex, onSelect, canUndo, onUndo }: Props) {
  return (
    <div className="color-palette" role="group" aria-label="pen colors">
      {PEN_COLORS.map((name, i) => {
        const [r, g, b] = PALETTE[i + 1]!;
        const active = tool !== 'eraser' && colorIndex === i;
        return (
          <button
            key={name}
            className={`color-palette__swatch${active ? ' color-palette__swatch--active' : ''}`}
            style={{ backgroundColor: `rgb(${r},${g},${b})` }}
            onClick={() => onSelect(i)}
            aria-label={name}
            aria-pressed={active}
          />
        );
      })}
      <button
        className="color-palette__undo"
        onClick={onUndo}
        disabled={!canUndo}
        aria-label={LABELS.undo}
        title={LABELS.undo}
      >
        {LABELS.undoIcon}
      </button>
    </div>
  );
}
