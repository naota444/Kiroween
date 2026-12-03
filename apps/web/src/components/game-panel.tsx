import type { ClientMessage, GameView, ParticipantIdentity } from '@doodle-nearby/core';
import type { Role } from '../game/role.js';
import { LABELS, panelShort, panelTitle } from '../labels.js';
import type { AppAction } from '../state/app-state.js';
import { ANSWER_BAR_LABELS, AnswerBar } from './answer-bar.js';
import { CanvasPad } from './canvas-pad.js';
import { Countdown } from './countdown.js';
import { NameTag } from './name-tag.js';

type Props = {
  game: GameView | null;
  role: Role;
  roomId: string;
  you: ParticipantIdentity | null;
  sendStatus: 'idle' | 'sending' | 'failed';
  onAction: (action: AppAction) => void;
  onSendMessage: (msg: ClientMessage) => void;
  /** Skip ボタンを出す。自動スキップがあきらめたときだけ真(判断 36) */
  skipVisible?: boolean;
  /** 出題者だけが受け取る秘密の言葉(game_secret)。今のラウンドのものだけを渡す */
  secretWord?: string | null;
  /** 答えの送信で返ったエラーの文言 */
  answerError?: string | null;
  /** テスト用: 現在時刻を固定する(残り時間の表示)。省略すると、500 ms ごとに読む */
  now?: number;
};

/** 下の画面: 役割ごとに、描く・Start・待つ、を切り替える */
export function GamePanel({
  game,
  role,
  roomId,
  you,
  sendStatus,
  onAction,
  onSendMessage,
  skipVisible = false,
  secretWord = null,
  answerError = null,
  now,
}: Props) {
  // 描く番の人だけ、時間切れの少し前に描きかけの絵を送る(プレイテスト 4、判断 44)
  const draftAt =
    role === 'drawer' && game !== null && game.phase === 'playing' ? game.skipAvailableAt : null;
  const pad = (
    <CanvasPad
      roomId={roomId}
      sendStatus={sendStatus}
      onAction={onAction}
      onSendMessage={onSendMessage}
      draftAt={draftAt}
      draftKey={game?.version ?? 0}
    />
  );
  // 残り時間(playing で締め切りがあるとき。全員に同じもの。判断 45)
  const countdown = <Countdown game={game} {...(now === undefined ? {} : { now })} />;
  // Skip ボタンは、自動スキップがあきらめたときだけ(判断 36)
  const canSkip = skipVisible && game !== null && game.phase === 'playing' && role !== 'spectator';
  const skip = canSkip ? (
    <button
      className="btn btn--secondary game-panel__skip"
      onClick={() => onSendMessage({ type: 'game_skip', roomId })}
    >
      {LABELS.skip}
    </button>
  ) : null;

  if (game !== null && role === 'finished') {
    // 結果の画面: もう1回遊ぶ(Stay)か、部屋を出る(Leave)か。キャンバスは出さない(プレイテスト 4)
    const stayed =
      you !== null && game.stay.some((p) => p.color === you.color && p.icon === you.icon);
    return (
      <>
        <div className="finished-bar">
          <button
            className="btn btn--primary finished-bar__button"
            disabled={stayed}
            onClick={() => onSendMessage({ type: 'game_stay', roomId })}
          >
            {LABELS.stay}
          </button>
          <button
            className="btn btn--secondary finished-bar__button"
            onClick={() => onAction({ type: 'left_room' })}
          >
            {LABELS.leave}
          </button>
          {stayed ? (
            <p className="finished-bar__wait">
              <span>{LABELS.waitingForOthers}</span>
              {game.stay.map((p) => (
                <NameTag key={`${p.color}:${p.icon}`} identity={p} size={24} />
              ))}
            </p>
          ) : null}
        </div>
      </>
    );
  }
  if (game === null || role === 'none') return pad;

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
          <span className="turn-bar__countdown">{countdown}</span>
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
          ? `${LABELS.turnOf} ${game.round}/${game.rounds}`
          : game.prompt !== null
            ? `${LABELS.drawPrompt} ${game.prompt}`
            : `${game.round}/${game.rounds}${panel?.label ? ` ${panel.label}` : ''}`;
    return (
      <>
        <div className="turn-bar">
          <span className="turn-bar__title">{LABELS.yourTurn}</span>
          <span>{detail}</span>
          {skip}
          <span className="turn-bar__countdown">{countdown}</span>
        </div>
        {pad}
      </>
    );
  }

  if (role === 'answerer') {
    // 答える人(whats_this の推測)の下の画面は、キャンバスの代わりに入力欄だけにする(キーボードで画面が縮むため)
    return (
      <div className="answer-panel">
        <div className="answer-panel__countdown">{countdown}</div>
        <AnswerBar
          placeholder={ANSWER_BAR_LABELS.placeholder}
          error={answerError}
          onSubmit={(text) => onSendMessage({ type: 'comment_submit', roomId, text })}
        />
        {skip}
      </div>
    );
  }
  // しりとりでほかの人の番。reading は AI が読んでいる間(だれの番でもない)。
  // drawing は「<名札> is drawing…」だけ(読みは、終わるまで誰にも見せない)
  if (game.mode === 'picture_chain' && (role === 'waiting' || role === 'spectator')) {
    return (
      <div className="status-panel">
        <span className="status-panel__countdown">{countdown}</span>
        {game.step === 'reading' ? (
          <p className="status-panel__text">{LABELS.aiReading}</p>
        ) : (
          <p className="status-panel__text status-panel__text--turn">
            {game.actors.map((p) => (
              <NameTag key={`${p.color}:${p.icon}`} identity={p} size={36} />
            ))}
            <span>{LABELS.isDrawing}</span>
          </p>
        )}
        {skip}
      </div>
    );
  }
  // story を待つ人と見ている人: だれがどのコマを描いているかと、お題
  if ((role === 'waiting' || role === 'spectator') && game.mode === 'story') {
    return (
      <div className="status-panel status-panel--story">
        <span className="status-panel__countdown">{countdown}</span>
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
      <span className="status-panel__countdown">{countdown}</span>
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
