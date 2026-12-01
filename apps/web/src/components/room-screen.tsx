import type { ClientMessage, GameView, ParticipantIdentity } from '@doodle-nearby/core';
import { MAX_PARTICIPANTS, identityFromKey } from '@doodle-nearby/core';
import { useState } from 'react';
import { roleOf } from '../game/role.js';
import { LABELS } from '../labels.js';
import type { AppAction, BoardDrawing } from '../state/app-state.js';
import { AiComment } from './ai-comment.js';
import { EnlargedDrawing } from './enlarged-drawing.js';
import { GamePanel } from './game-panel.js';
import { ModeBanner } from './mode-banner.js';
import { SharedBoard } from './shared-board.js';
import { StoryResult } from './story-result.js';
import { VoteResult, type VoteEntry } from './vote-result.js';

type Props = {
  roomId: string;
  roomCode: string;
  game: GameView | null; // null = game がない古い部屋(バナーなし、今までどおり)
  you: ParticipantIdentity | null;
  participants: ParticipantIdentity[];
  drawings: BoardDrawing[];
  comment: string | null;
  sendStatus: 'idle' | 'sending' | 'failed';
  onAction: (action: AppAction) => void;
  onSendMessage: (msg: ClientMessage) => void;
};

const same = (a: ParticipantIdentity, b: ParticipantIdentity): boolean =>
  a.color === b.color && a.icon === b.icon;

/** 描いて投票の結果の、絵ごとの並び(票数と、勝者の絵かどうか) */
function voteEntries(game: GameView, drawings: BoardDrawing[]): VoteEntry[] {
  const winners = game.result?.winners ?? [];
  return Object.entries(game.result?.tally ?? {}).map(([drawingId, votes]) => {
    const drawing = drawings.find((d) => d.drawingId === drawingId);
    const owner = drawing === undefined ? null : `${drawing.sender.color}:${drawing.sender.icon}`;
    return {
      drawingId,
      sender: drawing?.sender ?? null,
      imageData: drawing?.imageData ?? null,
      votes,
      winner: owner !== null && winners.includes(owner),
    };
  });
}

function winnersOf(game: GameView): ParticipantIdentity[] {
  return (game.result?.winners ?? []).flatMap((key) => {
    const identity = identityFromKey(key);
    return identity === null ? [] : [identity];
  });
}
export function RoomScreen({
  roomId,
  roomCode,
  game,
  you,
  participants,
  drawings,
  comment,
  sendStatus,
  onAction,
  onSendMessage,
}: Props) {
  const [enlargedId, setEnlargedId] = useState<string | null>(null);
  const role = roleOf(game, you);
  const enlarged =
    enlargedId === null ? undefined : drawings.find((d) => d.drawingId === enlargedId);
  // 投票できるのは、投票の場面で、まだ票を入れていない人が、ゲームの絵のうち、自分以外の絵を見ているとき
  const canVote =
    enlarged !== undefined &&
    game !== null &&
    role === 'voter' &&
    game.step === 'voting' &&
    game.panels.some((p) => p.drawingId === enlarged.drawingId) &&
    !(you !== null && same(enlarged.sender, you));
  // すでに票を入れた人が、ゲームの絵(自分以外)を見ているとき: 「Voted」と出す
  const voted =
    enlarged !== undefined &&
    game !== null &&
    role === 'waiting' &&
    game.step === 'voting' &&
    game.panels.some((p) => p.drawingId === enlarged.drawingId) &&
    !(you !== null && same(enlarged.sender, you));
  const showStory = game !== null && game.phase === 'finished' && game.mode === 'story';
  const showVotes =
    game !== null &&
    game.phase === 'finished' &&
    (game.mode === 'theme_contest' || game.mode === 'find_the_one');
  return (
    <div className="room-screen">
      {/* 上画面: ヘッダーと共有ボード */}
      <section className="screen screen--top">
        <header className="room-screen__header">
          <span className="room-screen__code">{roomCode}</span>
          <span className="room-screen__participants">
            {participants.length}/{MAX_PARTICIPANTS}
          </span>
          <button className="btn btn--secondary" onClick={() => onAction({ type: 'left_room' })}>
            {LABELS.leave}
          </button>
        </header>
        <ModeBanner game={game} />
        {game !== null && game.phase === 'playing' && game.prompt !== null ? (
          <p className="prompt-bar">{`${LABELS.drawPrompt} ${game.prompt}`}</p>
        ) : null}
        <div className="room-screen__board">
          <AiComment comment={comment} />
          {showStory ? (
            <StoryResult game={game} drawings={drawings} />
          ) : showVotes ? (
            <VoteResult
              prompt={null}
              entries={voteEntries(game, drawings)}
              winners={winnersOf(game)}
              onEnlarge={setEnlargedId}
            />
          ) : (
            <SharedBoard
              drawings={drawings}
              you={you}
              onSelect={(d) => setEnlargedId(d.drawingId)}
            />
          )}
        </div>
        {enlarged !== undefined ? (
          <EnlargedDrawing
            imageData={enlarged.imageData}
            sender={enlarged.sender}
            onClose={() => setEnlargedId(null)}
            {...(canVote || voted
              ? {
                  voted,
                  onVote: () => {
                    onSendMessage({ type: 'vote_submit', roomId, drawingId: enlarged.drawingId });
                    setEnlargedId(null);
                  },
                }
              : {})}
          />
        ) : null}{' '}
      </section>
      {/* 2画面の間の折りたたみ部分(飾り) */}
      <div className="hinge" aria-hidden="true" />
      {/* 下画面: 役割ごとの操作 */}
      <section className="screen screen--bottom">
        <GamePanel
          game={game}
          role={role}
          roomId={roomId}
          you={you}
          sendStatus={sendStatus}
          onAction={onAction}
          onSendMessage={onSendMessage}
        />
      </section>
    </div>
  );
}
