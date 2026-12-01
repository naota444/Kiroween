import { MAX_AI_TEXT_LENGTH } from './messages.js';

export type AiHostInput = {
  roomId: string; // ログ用。モデルには渡さない
  imageData: string; // base64 の PNG
};

export type AiHostSubject =
  | 'cat'
  | 'dog'
  | 'house'
  | 'tree'
  | 'sun'
  | 'flower'
  | 'fish'
  | 'car'
  | 'star'
  | 'heart'
  | 'face'
  | 'umbrella'
  | 'balloon'
  | 'apple'
  | 'bird'
  | 'rocket'
  | 'other';

export type AiHostResult =
  | { ok: true; unsafe: false; comment: string; subject: AiHostSubject }
  | { ok: true; unsafe: true; comment: string | null; subject: null }
  | { ok: false }; // 呼び出し失敗(例外を投げない)

export interface AiHost {
  /** 1 枚の絵についてコメントを作る。例外を投げない */
  comment(input: AiHostInput): Promise<AiHostResult>;
}

export const DEFAULT_MOCK_COMMENTS: readonly string[] = [
  'Nice drawing!',
  'Great colors!',
  'I like this one!',
  'Fun shapes!',
  'Lovely!',
];

function sumCharCodes(text: string): number {
  let sum = 0;
  for (let i = 0; i < text.length; i += 1) sum += text.charCodeAt(i);
  return sum;
}

/** 固定コメントを返すモック。roomId の文字コード合計で選ぶので決定的。ネットワークは使わない */
export class MockAiHost implements AiHost {
  private readonly comments: readonly string[];

  constructor(comments: readonly string[] = DEFAULT_MOCK_COMMENTS) {
    if (comments.length === 0) throw new Error('MockAiHost requires at least one comment');
    for (const c of comments) {
      if ([...c].length > MAX_AI_TEXT_LENGTH) {
        throw new Error(`MockAiHost comment exceeds ${MAX_AI_TEXT_LENGTH} characters`);
      }
    }
    this.comments = comments;
  }

  async comment(input: AiHostInput): Promise<AiHostResult> {
    const i = sumCharCodes(input.roomId) % this.comments.length;
    return { ok: true, unsafe: false, comment: this.comments[i] as string, subject: 'other' };
  }
}
