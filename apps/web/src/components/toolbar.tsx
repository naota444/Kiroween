import type { CSSProperties } from 'react';
import { PALETTE, PEN_COLORS, WIDTHS } from '../canvas/palette.js';
import type { Tool } from '../canvas/pad-engine.js';
import { LABELS } from '../labels.js';

type ToolSettings = {
  tool: Tool;
  colorIndex: number;
  widthIndex: number;
};

type Props = {
  tool: Tool;
  colorIndex: number;
  widthIndex: number;
  hasContent: boolean;
  sendStatus: 'idle' | 'sending' | 'failed';
  sendError: string | null;
  onSet: (s: Partial<ToolSettings>) => void;
  onClearAll: () => void;
  onSend: () => void;
};

const activeClass = (active: boolean) => (active ? ' toolbar__tool--active' : '');

export function Toolbar({
  tool,
  colorIndex,
  widthIndex,
  hasContent,
  sendStatus,
  sendError,
  onSet,
  onClearAll,
  onSend,
}: Props) {
  const sendDisabled = !hasContent || sendStatus === 'sending';

  return (
    <div className="toolbar">
      <div className="toolbar__tools">
        {/* ペン3色 */}
        {PEN_COLORS.map((name, i) => {
          const [r, g, b] = PALETTE[i + 1]!;
          const active = tool === 'pen' && colorIndex === i;
          return (
            <button
              key={name}
              className={`toolbar__tool toolbar__color${activeClass(active)}`}
              style={{ '--face': `rgb(${r},${g},${b})` } as CSSProperties}
              onClick={() => onSet({ tool: 'pen', colorIndex: i })}
              aria-label={name}
              aria-pressed={active}
            />
          );
        })}

        {/* 太さ2種類。見本は実際の線の太さに合わせた四角 */}
        {WIDTHS.map((w, i) => {
          const active = tool === 'pen' && widthIndex === i;
          return (
            <button
              key={w}
              className={`toolbar__tool toolbar__width${activeClass(active)}`}
              onClick={() => onSet({ tool: 'pen', widthIndex: i })}
              aria-label={`width ${w}`}
              aria-pressed={active}
            >
              <span className="toolbar__width-sample" style={{ width: w + 2, height: w + 2 }} />
            </button>
          );
        })}

        {/* 消しゴム */}
        <button
          className={`toolbar__tool toolbar__eraser${activeClass(tool === 'eraser')}`}
          onClick={() => onSet({ tool: 'eraser' })}
          aria-pressed={tool === 'eraser'}
        >
          {LABELS.erase}
        </button>

        {/* 全消し */}
        <button className="toolbar__tool toolbar__clear" onClick={onClearAll}>
          {LABELS.clear}
        </button>
      </div>

      <div className="toolbar__action">
        {/* エラー文言。常に場所を確保して、出たときに額縁の大きさが変わらないようにする */}
        <span className="toolbar__error" role="status">
          {sendError}
        </span>
        <button className="btn btn--primary toolbar__send" disabled={sendDisabled} onClick={onSend}>
          {LABELS.send}
        </button>
      </div>
    </div>
  );
}
