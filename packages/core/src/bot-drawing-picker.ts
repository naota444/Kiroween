import type { AiHostSubject } from './ai-host.js';

export type BotDrawingAsset = { imageData: string; subject: AiHostSubject };

/**
 * 主題が一致する絵があればその中から、なければ(subject が null の場合を含む)全体から選ぶ。
 * prepared が空なら例外(ファクトリが起動時に検査する想定。要件 2.8)。
 */
export function pickBotDrawing(
  subject: AiHostSubject | null,
  prepared: readonly BotDrawingAsset[],
  random: () => number,
): BotDrawingAsset {
  if (prepared.length === 0) throw new Error('pickBotDrawing requires at least one drawing');
  const matching = subject !== null ? prepared.filter((d) => d.subject === subject) : [];
  const pool = matching.length > 0 ? matching : prepared;
  const index = Math.min(pool.length - 1, Math.max(0, Math.floor(random() * pool.length)));
  return pool[index] as BotDrawingAsset;
}
