import type { ClientMessage } from '@doodle-nearby/core';
import { useEffect, useRef, useState } from 'react';
import { floodFill } from '../canvas/fill.js';
import { PadEngine, toolAfterColorPick } from '../canvas/pad-engine.js';
import type { Renderer, Tool } from '../canvas/pad-engine.js';
import { PALETTE, penPaletteIndex } from '../canvas/palette.js';
import { exportDrawing } from '../canvas/png/export-drawing.js';
import { LABELS } from '../labels.js';
import type { AppAction } from '../state/app-state.js';
import { ColorPalette } from './color-palette.js';
import { Toolbar } from './toolbar.js';

type Props = {
  roomId: string;
  sendStatus: 'idle' | 'sending' | 'failed';
  onAction: (action: AppAction) => void;
  onSendMessage: (msg: ClientMessage) => void;
};

type ToolSettings = {
  tool: Tool;
  colorIndex: number;
  widthIndex: number;
};

export function CanvasPad({ roomId, sendStatus, onAction, onSendMessage }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<PadEngine | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [settings, setSettings] = useState<ToolSettings>({
    tool: 'pen',
    colorIndex: 0,
    widthIndex: 0,
  });
  const [hasContent, setHasContent] = useState(false);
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
    setSendError(null);
  }

  function handleSend() {
    const canvas = canvasRef.current;
    const engine = engineRef.current;
    if (!canvas || !engine) return;

    const ctx = canvas.getContext('2d')!;
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const src = {
      data: imageData.data,
      width: canvas.width,
      height: canvas.height,
    };

    const result = exportDrawing(src, PALETTE);

    if (!result.ok) {
      if (result.reason === 'blank') {
        setSendError(LABELS.drawSomethingFirst);
      } else {
        setSendError(LABELS.drawingNotSent);
      }
      return;
    }

    setSendError(null);
    onAction({ type: 'send_started' });
    onSendMessage({
      type: 'drawing_submit',
      roomId,
      imageData: result.imageData,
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
        setHasContent(false);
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
        onSend={handleSend}
      />
    </div>
  );
}
