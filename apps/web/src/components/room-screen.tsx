import type { ClientMessage, ParticipantIdentity, RoomMode } from '@doodle-nearby/core';
import { MAX_PARTICIPANTS } from '@doodle-nearby/core';
import { LABELS } from '../labels.js';
import type { AppAction, BoardDrawing } from '../state/app-state.js';
import { AiComment } from './ai-comment.js';
import { CanvasPad } from './canvas-pad.js';
import { ModeBanner } from './mode-banner.js';
import { SharedBoard } from './shared-board.js';

type Props = {
  roomId: string;
  roomCode: string;
  mode: RoomMode | null;
  you: ParticipantIdentity | null;
  participants: ParticipantIdentity[];
  drawings: BoardDrawing[];
  comment: string | null;
  sendStatus: 'idle' | 'sending' | 'failed';
  onAction: (action: AppAction) => void;
  onSendMessage: (msg: ClientMessage) => void;
};

export function RoomScreen({
  roomId,
  roomCode,
  mode,
  you,
  participants,
  drawings,
  comment,
  sendStatus,
  onAction,
  onSendMessage,
}: Props) {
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
        <ModeBanner mode={mode} />
        <div className="room-screen__board">
          <AiComment comment={comment} />
          <SharedBoard drawings={drawings} you={you} />
        </div>
      </section>

      {/* 2画面の間の折りたたみ部分(飾り) */}
      <div className="hinge" aria-hidden="true" />

      {/* 下画面: 額縁つきのキャンバスとツールバー */}
      <section className="screen screen--bottom">
        <CanvasPad
          roomId={roomId}
          sendStatus={sendStatus}
          onAction={onAction}
          onSendMessage={onSendMessage}
        />
      </section>
    </div>
  );
}
