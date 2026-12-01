import { WIDTHS } from '../canvas/palette.js';
import type { Tool } from '../canvas/pad-engine.js';
import { LABELS } from '../labels.js';

type ToolSettings = {
  tool: Tool;
  colorIndex: number;
  widthIndex: number;
};

type Props = {
  tool: Tool;
  widthIndex: number;
  hasContent: boolean;
  sendStatus: 'idle' | 'sending' | 'failed';
  sendError: string | null;
  onSet: (s: Partial<ToolSettings>) => void;
  onClearAll: () => void;
  onSend: () => void;
};

const activeClass = (active: boolean) => (active ? ' toolbar__tool--active' : '');

/** 太さ、消しゴム、全消し、送信を1行に並べる。色は ColorPalette が額縁の脇に出す */
export function Toolbar({
  tool,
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
      {/* エラー文言。ツールバーの上に重ねて出すので、出ても額縁の大きさは変わらない */}
      <span className="toolbar__error" role="status">
        {sendError}
      </span>

      <div className="toolbar__tools">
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

        {/* 塗りつぶし。選んでから、パレットで色を選び、キャンバスをタップする */}
        <button
          className={`toolbar__tool toolbar__fill${activeClass(tool === 'fill')}`}
          onClick={() => onSet({ tool: 'fill' })}
          aria-pressed={tool === 'fill'}
        >
          {LABELS.fill}
        </button>

        {/* 全消し */}
        <button className="toolbar__tool toolbar__clear" onClick={onClearAll}>
          {LABELS.clear}
        </button>
      </div>

      <button className="btn btn--primary toolbar__send" disabled={sendDisabled} onClick={onSend}>
        {LABELS.send}
      </button>
    </div>
  );
}
