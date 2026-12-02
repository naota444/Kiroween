import { MAX_AI_TEXT_LENGTH } from './messages.js';

/** 審査にかける絵1枚。id は drawingId(モデルには番号で見せる) */
export type AiJudgeImage = { id: string; imageData: string }; // imageData は base64 の PNG

export type AiJudgeInput = {
  roomId: string; // ログ用。モデルには渡さない
  prompt: string; // 投票のお題または条件
  images: AiJudgeImage[]; // 同点の絵(最大 8 枚)
};

export type AiJudgeResult =
  | { ok: true; winnerId: string; reason: string } // winnerId は images の id のどれか。reason は英語の1行
  | { ok: false }; // 失敗・時間切れ・不適切・形が違う答え(例外を投げない)

export interface AiJudge {
  /** 同点の絵から1つを選ぶ。例外を投げない */
  judge(input: AiJudgeInput): Promise<AiJudgeResult>;
}

/** 審査員の答えの reason を、1行にして長さを切る(ai_comment と同じ整形)。空になるなら null */
export function cleanJudgeReason(raw: string): string | null {
  const reason = [...raw.replace(/\s+/g, ' ').trim()].slice(0, MAX_AI_TEXT_LENGTH).join('');
  return reason === '' ? null : reason;
}

export const DEFAULT_MOCK_JUDGE_REASONS: readonly string[] = [
  'Great use of colors!',
  'This one made me smile!',
  'Fun and easy to see!',
  'I like the shapes here!',
  'This fits the theme best!',
];

function sumCharCodes(text: string): number {
  let sum = 0;
  for (let i = 0; i < text.length; i += 1) sum += text.charCodeAt(i);
  return sum;
}

/**
 * 固定の理由を返すモック。乱数も時計も使わず、お題と各 id の文字コードの和だけで決まる(決定的)。
 * ネットワークは使わない
 */
export class MockAiJudge implements AiJudge {
  private readonly reasons: readonly string[];
  constructor(reasons: readonly string[] = DEFAULT_MOCK_JUDGE_REASONS) {
    if (reasons.length === 0) throw new Error('MockAiJudge requires at least one reason');
    for (const r of reasons) {
      if ([...r].length > MAX_AI_TEXT_LENGTH) {
        throw new Error(`MockAiJudge reason exceeds ${MAX_AI_TEXT_LENGTH} characters`);
      }
    }
    this.reasons = reasons;
  }
  async judge(input: AiJudgeInput): Promise<AiJudgeResult> {
    if (input.images.length === 0) return { ok: false };
    const sum =
      sumCharCodes(input.prompt) + input.images.reduce((n, i) => n + sumCharCodes(i.id), 0);
    const winner = input.images[sum % input.images.length] as AiJudgeImage;
    return {
      ok: true,
      winnerId: winner.id,
      reason: this.reasons[sum % this.reasons.length] as string,
    };
  }
}
