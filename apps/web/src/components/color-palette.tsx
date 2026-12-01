import type { Tool } from '../canvas/pad-engine.js';
import { PALETTE, PEN_COLORS } from '../canvas/palette.js';

type Props = {
  tool: Tool;
  colorIndex: number;
  onSelect: (colorIndex: number) => void;
};

/**
 * ペンの色の一覧。額縁の脇に縦に並べる。選んでいる色には白い輪を付ける。
 * 色を使うのはペンと塗りつぶし(消しゴムは白で消すので、色は強調しない)
 */
export function ColorPalette({ tool, colorIndex, onSelect }: Props) {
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
    </div>
  );
}
