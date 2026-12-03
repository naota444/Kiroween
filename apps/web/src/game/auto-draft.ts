import { useEffect, useRef } from 'react';
import type { ExportResult } from '../canvas/png/export-drawing.js';

/** 締め切り(skipAvailableAt)の、この時間だけ前に、描きかけの絵を送る(プレイテスト 4、判断 44) */
export const AUTO_DRAFT_LEAD_MS = 2_000;

/** 描きかけの絵を送るまでの待ち(ミリ秒。0 以上)。skipAvailableAt はサーバーの時計、nowMs は画面の時計 */
export function draftDelay(skipAvailableAt: number, nowMs: number): number {
  return Math.max(0, skipAvailableAt - AUTO_DRAFT_LEAD_MS - nowMs);
}

/** 絵を書き出した結果から、送るか、何を出すかを決める。自動(auto)の失敗は、何も出さない */
export type SendDecision =
  { send: true; imageData: string } | { send: false; error: 'blank' | 'too_large' | null };
export function sendDecision(result: ExportResult, auto: boolean): SendDecision {
  if (result.ok) return { send: true, imageData: result.imageData };
  return { send: false, error: auto ? null : result.reason };
}

type Options = {
  /** 締め切りの時刻(skipAvailableAt)。描く番でないとき、締め切りがないときは null */
  draftAt: number | null;
  /** 場面の印(GameView.version)。変わったら、前の予約を取り消して、予約し直す */
  draftKey: number;
  /** 描きかけの絵を送る(Send ボタンと同じ手順。自動の印つき) */
  send: () => void;
};

/**
 * 時間切れの少し前に、描きかけの絵を1回だけ送る(プレイテスト 4、判断 44)。
 * 場面が変わったら(draftKey が変わったら)取り消す。サーバーの規則は変えない
 */
export function useAutoDraft({ draftAt, draftKey, send }: Options): void {
  const sendRef = useRef(send);
  sendRef.current = send;
  useEffect(() => {
    if (draftAt === null) return undefined;
    const timer = setTimeout(() => sendRef.current(), draftDelay(draftAt, Date.now()));
    return () => clearTimeout(timer);
  }, [draftAt, draftKey]);
}
