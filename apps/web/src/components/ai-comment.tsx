import { LABELS } from '../labels.js';

type Props = {
  comment: string | null;
};

/** AI host's latest comment: one line with a small "AI" mark. Text only (never HTML). */
export function AiComment({ comment }: Props) {
  if (comment === null) return null;
  return (
    <p className="ai-comment" role="status">
      <span className="ai-comment__mark" aria-label={LABELS.aiHost}>
        AI
      </span>
      <span className="ai-comment__text">{comment}</span>
    </p>
  );
}
