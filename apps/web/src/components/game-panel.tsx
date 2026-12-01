import type { ClientMessage, GameView, ParticipantIdentity } from '@doodle-nearby/core';
import { useEffect, useState } from 'react';
import type { Role } from '../game/role.js';
import { LABELS } from '../labels.js';
import type { AppAction } from '../state/app-state.js';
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
};

/** スキップの待ちが明けたかを、1秒ごとに確かめるための現在時刻 */
function useNow(fixed: number | undefined): number {
  const [now, setNow] = useState(() => fixed ?? Date.now());
  useEffect(() => {
    if (fixed !== undefined) {
      setNow(fixed);
      return undefined;
    }
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [fixed]);
  return now;
}

/** 下の画面: 役割ごとに、描く・Start・待つ、を切り替える */
export function GamePanel({ game, role, roomId, sendStatus, onAction, onSendMessage, now }: Props) {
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

  if (role === 'drawer') {
    // 描いて投票のモードでは、全員に見せるお題があり、story では段階の名前が付く
    const panel = game.mode === 'story' ? game.panels[game.round - 1] : undefined;
    const detail =
      game.prompt !== null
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

  // voter / waiting / spectator / (answerer は段階4〜5で作る): 状況の表示
  const voting = game.step === 'voting' && game.votes !== null;
  return (
    <div className="status-panel">
      <p className="status-panel__text">
        {role === 'voter'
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
