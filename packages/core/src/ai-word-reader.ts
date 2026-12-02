/** AI に読ませる絵1枚(チェーン v3 の1 Turn。単語を読むだけで、前の単語は渡さない。判断 31) */
export type AiWordReadInput = {
  roomId: string; // ログ用。モデルには渡さない
  imageData: string; // base64 の PNG
};

export type AiWordReadResult =
  | { ok: true; words: string[] } // 英単語の候補(整える前。最大 3 つ、AI の順)
  | { ok: false }; // 失敗・時間切れ・不適切・形が違う答え(例外を投げない)

export interface AiWordReader {
  /** 絵を英単語として読む。例外を投げない */
  read(input: AiWordReadInput): Promise<AiWordReadResult>;
}

/** 固定の名詞の列。つながって、同じ単語にならない(cat → tiger → rabbit → ...) */
export const DEFAULT_MOCK_READINGS: readonly string[] = [
  'cat',
  'tiger',
  'rabbit',
  'tree',
  'elephant',
  'tent',
  'turtle',
  'egg',
];

/** モックが返す1回分。候補の配列、1つの単語、null(失敗) */
export type MockReading = readonly string[] | string | null;

/**
 * 決まった順に答えるモック。呼ばれた順に sequence を返し、尽きたら最後を繰り返す。
 * 引数なしは、つながる名詞の列(DEFAULT_MOCK_READINGS)。乱数も時計もネットワークも使わない
 */
export class MockAiWordReader implements AiWordReader {
  private readonly sequence: readonly MockReading[];
  private calls = 0;
  constructor(sequence: readonly MockReading[] = DEFAULT_MOCK_READINGS) {
    if (sequence.length === 0) throw new Error('MockAiWordReader requires at least one answer');
    this.sequence = sequence;
  }
  /** 呼ばれた回数(テスト用) */
  get callCount(): number {
    return this.calls;
  }
  async read(input: AiWordReadInput): Promise<AiWordReadResult> {
    void input; // 入力は見ない(答えは列だけで決まる)
    const answer = this.sequence[Math.min(this.calls, this.sequence.length - 1)] as MockReading;
    this.calls += 1;
    if (answer === null) return { ok: false };
    return { ok: true, words: typeof answer === 'string' ? [answer] : [...answer] };
  }
}
