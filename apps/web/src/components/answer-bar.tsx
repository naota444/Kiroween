import { COMMENT_INTERVAL_MS, COMMENT_MAX_CHARS } from '@doodle-nearby/core';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import '../styles/game.css';

export const ANSWER_BAR_LABELS = {
  placeholder: 'Type your answer',
  send: 'Send',
  inputLabel: 'Your answer',
  /** picture_chain の naming の場面: 自分の絵を、描いたつもりの言葉にする */
  chainCaption: 'What did you mean to draw?',
  chainPlaceholder: 'I meant to draw\u2026',
} as const;

type Props = {
  /** 送る。前後の空白を削った文字列を渡す(空のときは呼ばない)。サーバーへの送信は呼び出し側 */
  onSubmit: (text: string) => void;
  /** 全体を使えなくする(答える場面でないとき) */
  disabled?: boolean;
  /** 入力欄の上に出す説明(picture_chain の word の場面)。なければ出さない */
  caption?: string | null;
  /** サーバーのエラーの文言(invalid_word など)。あれば入力欄の下に出す */
  error?: string | null;
  /** 入力できる文字数(コードポイント)。既定は COMMENT_MAX_CHARS(20) */
  maxChars?: number;
  /** 送ったあと、送信ボタンを使えなくする時間(ミリ秒)。既定は COMMENT_INTERVAL_MS(2,000) */
  cooldownMs?: number;
  placeholder?: string;
};

/** 先頭から maxChars コードポイントまでに切る(絵文字を途中で割らない) */
function clip(text: string, maxChars: number): string {
  const chars = Array.from(text);
  return chars.length <= maxChars ? text : chars.slice(0, maxChars).join('');
}

/**
 * 答えの入力欄(whats_this の答えと picture_chain の言葉だけで使う)。props だけで動く。
 * 1行の `<input type="text">`(文字は 16px。iOS が拡大しないため)。textarea と contenteditable は使わない。
 * 送信のあと cooldownMs の間は、送信ボタンを押せない
 */
export function AnswerBar({
  onSubmit,
  disabled = false,
  caption = null,
  error = null,
  maxChars = COMMENT_MAX_CHARS,
  cooldownMs = COMMENT_INTERVAL_MS,
  placeholder = ANSWER_BAR_LABELS.placeholder,
}: Props) {
  const [text, setText] = useState('');
  const [cooling, setCooling] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  const trimmed = text.trim();
  const canSend = !disabled && !cooling && trimmed.length > 0;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSend) return;
    onSubmit(trimmed);
    setText('');
    setCooling(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setCooling(false);
    }, cooldownMs);
  };

  return (
    <form className="answer-bar" onSubmit={submit}>
      {caption !== null && <p className="answer-bar__caption">{caption}</p>}
      <div className="answer-bar__row">
        <input
          className="answer-bar__input"
          type="text"
          value={text}
          maxLength={maxChars}
          disabled={disabled}
          placeholder={placeholder}
          aria-label={ANSWER_BAR_LABELS.inputLabel}
          autoComplete="off"
          autoCorrect="off"
          enterKeyHint="send"
          style={{ fontSize: 16 }}
          onChange={(event) => setText(clip(event.target.value, maxChars))}
        />
        <button type="submit" className="btn btn--primary answer-bar__send" disabled={!canSend}>
          {ANSWER_BAR_LABELS.send}
        </button>
      </div>
      {error !== null && (
        <p className="answer-bar__error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
