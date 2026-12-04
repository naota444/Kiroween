import type { ClientMessage } from '@doodle-nearby/core';
import { useEffect, useRef, useState } from 'react';
import { floodFill } from '../canvas/fill.js';
import { PadEngine, toolAfterColorPick } from '../canvas/pad-engine.js';
import type { Renderer, Tool } from '../canvas/pad-engine.js';
import { PALETTE, penPaletteIndex } from '../canvas/palette.js';
import { exportDrawing } from '../canvas/png/export-drawing.js';
import { sendDecision, useAutoDraft } from '../game/auto-draft.js';
import { LABELS } from '../labels.js';
import type { AppAction } from '../state/app-state.js';
import { ColorPalette } from './color-palette.js';
import { Toolbar } from './toolbar.js';

type Props = {
  roomId: string;
  sendStatus: 'idle' | 'sending' | 'failed';
  onAction: (action: AppAction) => void;
  onSendMessage: (msg: ClientMessage) => void;
  /** 描く番のとき、締め切りの時刻(skipAvailableAt)。この少し前に描きかけの絵を送る。ほかは null */
  draftAt?: number | null;
  /** 場面の印(GameView.version)。変わったら、描きかけの絵の予約をし直す */
  draftKey?: number;
};

type ToolSettings = {
  tool: Tool;
  colorIndex: number;
  widthIndex: number;
};

export function CanvasPad({
  roomId,
  sendStatus,
  onAction,
  onSendMessage,
  draftAt = null,
  draftKey = 0,
}: Props) {
  const sendStatusRef = useRef(sendStatus);
  sendStatusRef.current = sendStatus;
  // 時間切れの少し前に、描きかけの絵を自動で送る(描く番の人だけ。判断 44)
  useAutoDraft({ draftAt, draftKey, send: () => handleSend(true) });
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<PadEngine | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [settings, setSettings] = useState<ToolSettings>({
    tool: 'pen',
    colorIndex: 0,
    widthIndex: 0,
  });
  const [hasContent, setHasContent] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  // マウント時に1度だけ内部解像度を決める
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio ?? 1, 2);
    const w = Math.round(rect.width * dpr);
    const h = Math.round(rect.height * dpr);
    canvas.width = w;
    canvas.height = h;

    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);

    const renderer: Renderer = {
      fill(x: number, y: number, colorIndex: number) {
        // 画素を読み出して塗り、変わったときだけ書き戻す。範囲は、送る絵の色の丸め方と同じ
        const image = ctx.getImageData(0, 0, w, h);
        const changed = floodFill(
          { data: image.data, width: w, height: h },
          x,
          y,
          penPaletteIndex(colorIndex),
          PALETTE,
        );
        if (changed > 0) ctx.putImageData(image, 0, 0);
      },
      drawDot(x: number, y: number, color: string, width: number) {
        ctx.beginPath();
        ctx.arc(x, y, width / 2, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
      },
      drawLine(x1: number, y1: number, x2: number, y2: number, color: string, width: number) {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.lineCap = 'round';
        ctx.stroke();
      },
      clear() {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
      },
      // 1つ戻る(undo): 操作の前の画素を丸ごと写し、戻すときに書き戻す(local-prototype 決定事項 8)
      snapshot() {
        return ctx.getImageData(0, 0, w, h);
      },
      restore(snapshot: unknown) {
        ctx.putImageData(snapshot as ImageData, 0, 0);
      },
    };

    engineRef.current = new PadEngine(renderer, w, h);
  }, []);

  function toCanvasCoords(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scale = canvas.width / rect.width;
    return {
      x: (e.clientX - rect.left) * scale,
      y: (e.clientY - rect.top) * scale,
    };
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    e.preventDefault();
    canvasRef.current?.setPointerCapture(e.pointerId);
    const { x, y } = toCanvasCoords(e);
    setSendError(null); // 描き始めたら、前のエラー文言は消す
    engineRef.current?.pointerDown(x, y);
    setHasContent(engineRef.current?.hasContent ?? false);
    setCanUndo(engineRef.current?.canUndo ?? false);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (e.buttons === 0) return;
    const { x, y } = toCanvasCoords(e);
    engineRef.current?.pointerMove(x, y);
    setHasContent(engineRef.current?.hasContent ?? false);
  }

  function handlePointerUp() {
    engineRef.current?.pointerUp();
  }

  function handleSet(s: Partial<ToolSettings>) {
    const next = { ...settings, ...s };
    setSettings(next);
    engineRef.current?.set(next.tool, next.colorIndex, next.widthIndex);
  }

  function handleClearAll() {
    engineRef.current?.clearAll();
    setHasContent(false);
    setCanUndo(engineRef.current?.canUndo ?? false);
    setSendError(null);
  }
  /** 1つ戻る。描いた内容があるか(Send の有効/無効)も、その時点に戻る(要件 2.16) */
  function handleUndo() {
    engineRef.current?.undo();
    setHasContent(engineRef.current?.hasContent ?? false);
    setCanUndo(engineRef.current?.canUndo ?? false);
    setSendError(null);
  }

  /** 絵を送る。auto は、時間切れの前の自動の送信(空なら何もしない。失敗しても文言を出さない) */
  function handleSend(auto = false) {
    const canvas = canvasRef.current;
    const engine = engineRef.current;
    if (!canvas || !engine) return;
    // 手で送った絵の返事を待っている間は、自動では送らない
    if (auto && sendStatusRef.current === 'sending') return;

    const ctx = canvas.getContext('2d')!;
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const src = {
      data: imageData.data,
      width: canvas.width,
      height: canvas.height,
    };

    const decision = sendDecision(exportDrawing(src, PALETTE), auto);

    if (!decision.send) {
      if (decision.error === 'blank') setSendError(LABELS.drawSomethingFirst);
      else if (decision.error !== null) setSendError(LABELS.drawingNotSent);
      return;
    }

    setSendError(null);
    onAction(auto ? { type: 'send_started', auto: true } : { type: 'send_started' });
    onSendMessage({
      type: 'drawing_submit',
      roomId,
      imageData: decision.imageData,
      imageKey: null,
    });

    // 10秒タイムアウト
    timerRef.current = setTimeout(() => {
      onAction({ type: 'send_timeout' });
    }, 10_000);
  }

  // 受理（sendStatus が sending → idle に変わった）→ キャンバスを消去
  const prevSendStatus = useRef(sendStatus);
  useEffect(() => {
    if (prevSendStatus.current === 'sending' && sendStatus === 'idle') {
      setTimeout(() => {
        engineRef.current?.clearAll();
        // 受理のあとの消去は、戻せる操作にしない(要件 2.17)
        engineRef.current?.resetHistory();
        setHasContent(false);
        setCanUndo(false);
        setSendError(null);
      }, 500);
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    }
    prevSendStatus.current = sendStatus;
  }, [sendStatus]);

  // 送信失敗時もタイマーをクリア
  useEffect(() => {
    if (sendStatus === 'failed' && timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
      setSendError(LABELS.drawingNotSent);
    }
  }, [sendStatus]);

  // アンマウント時にタイマーをクリア
  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    };
  }, []);

  return (
    <div className="room-screen__canvas-area">
      {/* 台紙(暗い背景)の中に、描ける範囲だけを額縁で囲んで置く */}
      <div className="canvas-stage">
        <div className="canvas-frame">
          <canvas
            ref={canvasRef}
            className="canvas-pad"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          />
        </div>
        {/* ペンの色。額縁の右脇に縦に並べる */}
        <ColorPalette
          tool={settings.tool}
          colorIndex={settings.colorIndex}
          onSelect={(colorIndex) =>
            handleSet({ tool: toolAfterColorPick(settings.tool), colorIndex })
          }
          canUndo={canUndo}
          onUndo={handleUndo}
        />
      </div>
      <Toolbar
        tool={settings.tool}
        widthIndex={settings.widthIndex}
        hasContent={hasContent}
        sendStatus={sendStatus}
        sendError={sendError}
        onSet={handleSet}
        onClearAll={handleClearAll}
        onSend={() => handleSend()}
      />
    </div>
  );
}
