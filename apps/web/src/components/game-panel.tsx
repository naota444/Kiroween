import type { ClientMessage, GameView, ParticipantIdentity } from '@doodle-nearby/core';
import type { Role } from '../game/role.js';
import { useNow } from '../game/use-now.js';
import { LABELS, panelShort, panelTitle } from '../labels.js';
import type { AppAction } from '../state/app-state.js';
import { ANSWER_BAR_LABELS, AnswerBar } from './answer-bar.js';
import { CanvasPad } from './canvas-pad.js';
import { NameTag } from './name-tag.js';

type Props = {
  game: GameView | null;
  role: Role;
  roomId: string;
  you: ParticipantIdentity | null;
  sendStatus: 'idle' | 'sending' | 'failed';
  onAction: (action: AppAction) => void;
  onSendMessage: (msg: ClientMessage) => void;
  /** テスト用: 現在時刻(ミリ秒)を固定する。省略すると、1秒ごとに Date.now() を読む */
  now?: number;
  /** 出題者だけが受け取る秘密の言葉(game_secret)。今のラウンドのものだけを渡す */
  secretWord?: string | null;
  /** 答えの送信で返ったエラーの文言 */
  answerError?: string | null;
  /** picture_chain: 自分が送った言葉(手元に覚えておいたもの)。draw の場面で「You are drawing: …」と出す */
  sentWord?: string | null;
  /** picture_chain: 言葉を送ったときに呼ぶ(画面が手元に覚える) */
  onWordSent?: (text: string) => void;
};

/** 下の画面: 役割ごとに、描く・Start・待つ、を切り替える */
export function GamePanel({
  game,
  role,
  roomId,
  sendStatus,
  onAction,
  onSendMessage,
  now,
  secretWord = null,
  answerError = null,
  sentWord = null,
  onWordSent,
}: Props) {
  const current = useNow(now);
  const pad = (
    <CanvasPad
      roomId={roomId}
      sendStatus={sendStatus}
      onAction={onAction}
      onSendMessage={onSendMessage}
    />
  );
  const canSkip =
    game !== null &&
    game.phase === 'playing' &&
    role !== 'spectator' &&
    game.skipAvailableAt !== null &&
    current >= game.skipAvailableAt;
  const skip = canSkip ? (
    <button
      className="btn btn--secondary game-panel__skip"
      onClick={() => onSendMessage({ type: 'game_skip', roomId })}
    >
      {LABELS.skip}
    </button>
  ) : null;

  if (game === null || role === 'none' || role === 'finished') return pad;

  if (role === 'lobby') {
    const enough = game.humans >= 2;
    return (
      <>
        <div className="start-bar">
          <button
            className="btn btn--primary start-bar__button"
            disabled={!enough}
            onClick={() => onSendMessage({ type: 'game_start', roomId })}
          >
            {LABELS.start}
          </button>
          {enough ? null : <p className="start-bar__hint">{LABELS.needPlayers}</p>}
        </div>
        {pad}
      </>
    );
  }

  // story: お題と、今のコマ(例: Panel 3 of 4: Twist)を出す。前のコマの絵の拡大は、上の画面(RoomScreen)
  const storyLabel =
    game.mode === 'story' && game.phase === 'playing'
      ? (game.panels[game.round - 1]?.label ?? null)
      : null;
  if (role === 'drawer' && game.mode === 'story') {
    return (
      <>
        <div className="turn-bar turn-bar--story">
          <span className="turn-bar__title">{LABELS.yourTurn}</span>
          <span className="turn-bar__prompt">{`${LABELS.storyPrompt} ${game.prompt ?? ''}`}</span>
          <span className="turn-bar__panel">{panelTitle(game.round, game.rounds, storyLabel)}</span>
          {skip}
        </div>
        {pad}
      </>
    );
  }
  if (role === 'drawer') {
    // 描いて投票のモードでは、全員に見せるお題があり、story では段階の名前が付く
    const panel = game.mode === 'story' ? game.panels[game.round - 1] : undefined;
    const detail =
      secretWord !== null && game.mode === 'whats_this'
        ? `${LABELS.drawPrompt} ${secretWord}`
        : game.mode === 'picture_chain'
          ? sentWord !== null
            ? `${LABELS.youAreDrawing} ${sentWord}`
            : `${game.round}/${game.rounds}`
          : game.prompt !== null
            ? `${LABELS.drawPrompt} ${game.prompt}`
            : `${game.round}/${game.rounds}${panel?.label ? ` ${panel.label}` : ''}`;
    return (
      <>
        <div className="turn-bar">
          <span className="turn-bar__title">{LABELS.yourTurn}</span>
          <span>{detail}</span>
          {skip}
        </div>
        {pad}
      </>
    );
  }

  if (role === 'answerer') {
    // 答える人の下の画面は、キャンバスの代わりに入力欄だけにする(キーボードで画面が縮むため)
    const isChain = game.mode === 'picture_chain';
    return (
      <div className="answer-panel">
        <AnswerBar
          caption={isChain ? ANSWER_BAR_LABELS.chainCaption : null}
          placeholder={isChain ? ANSWER_BAR_LABELS.chainPlaceholder : ANSWER_BAR_LABELS.placeholder}
          error={answerError}
          onSubmit={(text) => {
            // しりとりの言葉は、ほかの人に見せない。送った言葉を手元に覚えて、draw の場面で出す
            if (isChain) onWordSent?.(text);
            onSendMessage({ type: 'comment_submit', roomId, text });
          }}
        />
        {skip}
      </div>
    );
  }
  // しりとりでほかの人の番: 「<名札> is drawing…」だけを出す(言葉は、誰にも見せない)
  if (game.mode === 'picture_chain' && (role === 'waiting' || role === 'spectator')) {
    return (
      <div className="status-panel">
        <p className="status-panel__text status-panel__text--turn">
          {game.actors.map((p) => (
            <NameTag key={`${p.color}:${p.icon}`} identity={p} size={36} />
          ))}
          <span>{LABELS.isDrawing}</span>
        </p>
        {skip}
      </div>
    );
  }
  // story を待つ人と見ている人: だれがどのコマを描いているかと、お題
  if ((role === 'waiting' || role === 'spectator') && game.mode === 'story') {
    return (
      <div className="status-panel status-panel--story">
        {role === 'spectator' ? <p className="status-panel__text">{LABELS.watching}</p> : null}
        <p className="status-panel__text">{`${LABELS.storyPrompt} ${game.prompt ?? ''}`}</p>
        <p className="status-panel__drawing">
          {game.actors.map((p) => (
            <NameTag key={`${p.color}:${p.icon}`} identity={p} size={36} />
          ))}
          <span>{`${LABELS.isDrawingPanel} ${panelShort(game.round, storyLabel)}`}</span>
        </p>
        {skip}
      </div>
    );
  }
  // voter / waiting / spectator: 状況の表示
  const voting = game.step === 'voting' && game.votes !== null;
  return (
    <div className="status-panel">
      <p className="status-panel__text">
        {game.step === 'judging'
          ? LABELS.judging
          : role === 'voter'
            ? LABELS.tapToVote
            : role === 'spectator'
              ? LABELS.watching
              : LABELS.waitingFor}
      </p>
      {role === 'voter' ? null : (
        <div className="status-panel__tags">
          {game.actors.map((p) => (
            <NameTag key={`${p.color}:${p.icon}`} identity={p} size={36} />
          ))}
        </div>
      )}
      {voting && game.votes !== null ? (
        <p className="status-panel__votes">{`${LABELS.votes} ${game.votes.cast}/${game.votes.needed}`}</p>
      ) : null}
      {skip}
    </div>
  );
}
