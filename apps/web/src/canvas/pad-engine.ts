import { PEN_COLOR_CSS, PALETTE, PEN_COLORS, WIDTHS } from './palette.js';
import type { PenColor, PenWidth } from './palette.js';

// ---------------------------------------------------------------------------
// Renderer interface
// ---------------------------------------------------------------------------

/**
 * Renderer — 描画命令を受け取るインターフェース。
 * PadEngine はこれを通じて描画を指示するだけで canvas API を直接呼ばない。
 * テストでは偽物を差し込み、本番では canvas の CanvasRenderingContext2D ラッパーを渡す。
 */
export interface Renderer {
  /** 塗りつぶし。(x, y) とつながった同じ色の範囲を、ペンの色 colorIndex(PEN_COLORS の番号)で塗る */
  fill(x: number, y: number, colorIndex: number): void;
  drawDot(x: number, y: number, color: string, width: number): void;
  drawLine(x1: number, y1: number, x2: number, y2: number, color: string, width: number): void;
  clear(): void;
  /** 1つ戻る(undo)のために、いまの画素を写して返す(本番は ImageData)。PadEngine は中身を見ない */
  snapshot(): unknown;
  /** snapshot() で写した画素に書き戻す */
  restore(snapshot: unknown): void;
}
/** 1つ戻る(undo)で戻せる操作の数の上限(要件 2.15) */
export const UNDO_LIMIT = 10;
/** 戻せる1操作ぶんの記録: 操作の直前の画素と hasContent */
type UndoEntry = { snapshot: unknown; hasContent: boolean };

// ---------------------------------------------------------------------------
// Tool type
// ---------------------------------------------------------------------------

/** ツールの種類。pen = ペン、eraser = 消しゴム（白で塗る）、fill = 塗りつぶし */
export type Tool = 'pen' | 'eraser' | 'fill';

/**
 * 色のパレットで色を選んだあとのツール。
 * 塗りつぶしの最中は塗りつぶしのまま(色を選んでから塗る)。ペンと消しゴムは、色を選ぶとペンになる
 */
export function toolAfterColorPick(tool: Tool): Tool {
  return tool === 'fill' ? 'fill' : 'pen';
}

// ---------------------------------------------------------------------------
// PadEngine
// ---------------------------------------------------------------------------

/**
 * PadEngine — DOM・canvas に依存しない描画ロジック層。
 * ポインターイベントを受け取り、Renderer に描画命令を発行する。
 * hasContent でペンで描いた内容があるかを追跡する。
 */
export class PadEngine {
  private tool: Tool = 'pen';
  private colorIndex: number = 0;
  private widthIndex: number = 0;

  /** ポインターが現在押下中かどうか */
  private pressing: boolean = false;
  /** 境界外に出てポインターアップまで無視するフラグ */
  private outOfBounds: boolean = false;
  /** 直前のポインター座標 */
  private prevX: number = 0;
  private prevY: number = 0;

  private _hasContent: boolean = false;
  /** 戻せる操作の履歴(古い順。最大 UNDO_LIMIT 件) */
  private history: UndoEntry[] = [];
  constructor(
    private readonly renderer: Renderer,
    private readonly width: number,
    private readonly height: number,
  ) {}

  // ---- Public state ----

  get hasContent(): boolean {
    return this._hasContent;
  }
  /** 戻せる操作があるか(undo ボタンの有効/無効。要件 2.15) */
  get canUndo(): boolean {
    return this.history.length > 0;
  }

  // ---- Tool settings ----

  set(tool: Tool, colorIndex: number, widthIndex: number): void {
    this.tool = tool;
    this.colorIndex = colorIndex;
    this.widthIndex = widthIndex;
  }

  // ---- Pointer events ----

  pointerDown(x: number, y: number): void {
    this.pressing = true;
    this.outOfBounds = false;

    if (!this.isInBounds(x, y)) {
      this.outOfBounds = true;
      return;
    }
    // 範囲の中で始まった操作(ペンと消しゴムの1ストローク、塗りつぶし1回)は、始める前の状態を積む
    this.remember();
    // 塗りつぶしは、タップした点から1回だけ塗る。太さは使わず、ドラッグしても線は引かない
    if (this.tool === 'fill') {
      this.renderer.fill(x, y, this.colorIndex);
      this._hasContent = true;
      return;
    }

    this.prevX = x;
    this.prevY = y;
    this.renderer.drawDot(x, y, this.currentColor(), this.currentWidth());
    if (this.tool === 'pen') this._hasContent = true;
  }

  pointerMove(x: number, y: number): void {
    if (!this.pressing || this.outOfBounds || this.tool === 'fill') return;

    if (!this.isInBounds(x, y)) {
      // クランプした境界点まで線を引いてから以降を無視する
      const { x: cx, y: cy } = this.clamp(x, y);
      this.renderer.drawLine(
        this.prevX,
        this.prevY,
        cx,
        cy,
        this.currentColor(),
        this.currentWidth(),
      );
      if (this.tool === 'pen') this._hasContent = true;
      this.outOfBounds = true;
      return;
    }

    this.renderer.drawLine(this.prevX, this.prevY, x, y, this.currentColor(), this.currentWidth());
    if (this.tool === 'pen') this._hasContent = true;
    this.prevX = x;
    this.prevY = y;
  }

  pointerUp(): void {
    this.pressing = false;
    this.outOfBounds = false;
  }

  // ---- Clear ----

  clearAll(): void {
    this.remember(); // 全消しも1つ戻れる操作(押し間違いを戻すため)
    this.renderer.clear();
    this._hasContent = false;
    // ツール・色・太さは変えない
  }

  // ---- Undo(要件 2.14〜2.18) ----
  /** 直前の1操作の前の画素と hasContent に戻す。ツール・色・太さは変えない。戻せる操作がなければ何もしない */
  undo(): void {
    const entry = this.history.pop();
    if (entry === undefined) return;
    this.renderer.restore(entry.snapshot);
    this._hasContent = entry.hasContent;
    // 描いている途中で戻したら、そのストロークはそこで終える
    this.pressing = false;
    this.outOfBounds = false;
  }
  /** 戻せる履歴を空にする(送った絵が受理されて、キャンバスを消したとき。要件 2.17) */
  resetHistory(): void {
    this.history = [];
  }
  // ---- Private helpers ----
  /** いまの状態を履歴に積む。上限を超えたら、最も古いものを捨てる。redo は作らない */
  private remember(): void {
    this.history.push({ snapshot: this.renderer.snapshot(), hasContent: this._hasContent });
    if (this.history.length > UNDO_LIMIT) this.history.shift();
  }

  private isInBounds(x: number, y: number): boolean {
    return x >= 0 && x <= this.width && y >= 0 && y <= this.height;
  }

  private clamp(x: number, y: number): { x: number; y: number } {
    return {
      x: Math.max(0, Math.min(this.width, x)),
      y: Math.max(0, Math.min(this.height, y)),
    };
  }

  private currentColor(): string {
    // 消しゴムは白（パレットの index 0）
    if (this.tool === 'eraser') {
      return `rgb(${PALETTE[0]![0]},${PALETTE[0]![1]},${PALETTE[0]![2]})`;
    }
    const name = PEN_COLORS[this.colorIndex] as PenColor;
    return PEN_COLOR_CSS[name];
  }

  private currentWidth(): number {
    return WIDTHS[this.widthIndex] as PenWidth;
  }
}
