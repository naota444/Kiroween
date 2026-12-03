import type { ClientMessage, GameView, ParticipantIdentity } from '@doodle-nearby/core';
import { MAX_PARTICIPANTS, identityFromKey } from '@doodle-nearby/core';
import { useEffect, useState } from 'react';
import { roleOf } from '../game/role.js';
import { screenLayout } from '../game/screen-layout.js';
import { useNow } from '../game/use-now.js';
import { LABELS } from '../labels.js';
import type { AnswerRound, AppAction, BoardDrawing } from '../state/app-state.js';
import { AnswerList, AnswerRounds, answersToShow } from './answer-list.js';
import { ChainResult } from './chain-result.js';
import { CommentOverlay, type FlowingComment } from './comment-overlay.js';
import { EnlargedDrawing } from './enlarged-drawing.js';
import { useAutoSkip } from '../game/auto-skip.js';
import { GamePanel } from './game-panel.js';
import { ModeBanner } from './mode-banner.js';
import { NameTag } from './name-tag.js';
import { SCORES_LABELS, ScoresResult } from './scores-result.js';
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
  sendStatus: 'idle' | 'sending' | 'failed';
  onAction: (action: AppAction) => void;
  onSendMessage: (msg: ClientMessage) => void;
  /** 流れる答え。省略すると、なし */
  comments?: readonly FlowingComment[];
  /** 出題者だけが受け取る秘密の言葉 */
  secret?: { round: number; word: string } | null;
  /** 答えの送信で返ったエラーの文言 */
  answerError?: string | null;
  /** whats_this の答えの一覧(ラウンドごと)。省略すると、なし */
  answers?: readonly AnswerRound[];
  /** テスト用: 現在時刻を固定する */
  now?: number;
};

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
/** AI 審査員の選び(GameResult.judge)。ないとき、名札にできないときは null */
function judgeOf(game: GameView): { winner: ParticipantIdentity; reason: string } | null {
  const judge = game.result?.judge ?? null;
  if (judge === null) return null;
  const winner = identityFromKey(judge.winner);
  return winner === null ? null : { winner, reason: judge.reason };
}

export function RoomScreen({
  roomId,
  roomCode,
  game,
  you,
  participants,
  drawings,
  sendStatus,
  onAction,
  onSendMessage,
  comments = [],
  secret = null,
  answerError = null,
  answers = [],
  now,
}: Props) {
  const [enlargedId, setEnlargedId] = useState<string | null>(null);
  const role = roleOf(game, you);
  // 60 秒たったら、画面が自動で game_skip を送る(あきらめたときだけ Skip ボタンを出す)
  const autoSkip = useAutoSkip({ game, you, roomId, send: onSendMessage });
  const clock = useNow(now, 500);
  // 自動で拡大する絵(閉じられる)
  // whats_this: 推測の場面の絵(ラウンドごとに1回)
  // picture_chain: 描く人には、前の絵(前が飛ばされたなら、その前の絵)。本人にだけ、Turn ごとに1回
  const chainPlaying = game !== null && game.mode === 'picture_chain' && game.phase === 'playing';
  const chainKey = chainPlaying && role === 'drawer' ? `c${game.round}` : null;
  const guessKey =
    role === 'answerer' && game !== null && game.mode === 'whats_this' && game.step === 'guessing'
      ? `w${game.round}`
      : chainKey;
  const guessDrawingId =
    game === null
      ? null
      : game.mode === 'picture_chain'
        ? ([...game.panels.slice(0, game.round - 1)].reverse().find((p) => p.drawingId !== null)
            ?.drawingId ?? null)
        : (game.panels[0]?.drawingId ?? null);
  useEffect(() => {
    if (guessKey !== null && guessDrawingId !== null) setEnlargedId(guessDrawingId);
  }, [guessKey, guessDrawingId]);
  // story: 描く人には、前のコマの絵を自動で拡大する(閉じられる。コマごとに1回)。前が飛ばされたなら、その前の絵
  const storyPreviousId =
    role === 'drawer' && game !== null && game.mode === 'story' && game.phase === 'playing'
      ? ([...game.panels.slice(0, game.round - 1)].reverse().find((p) => p.drawingId !== null)
          ?.drawingId ?? null)
      : null;
  const storyKey = storyPreviousId !== null && game !== null ? `s${game.round}` : null;
  useEffect(() => {
    if (storyKey !== null && storyPreviousId !== null) setEnlargedId(storyPreviousId);
  }, [storyKey, storyPreviousId]);
  const secretWord =
    secret !== null && game !== null && game.phase === 'playing' && secret.round === game.round
      ? secret.word
      : null;
  const enlarged =
    enlargedId === null ? undefined : drawings.find((d) => d.drawingId === enlargedId);
  // 投票できるのは、投票の場面で、まだ票を入れていない人が、ゲームの絵を見ているとき。
  // 自分の絵にも入れられる(プレイテスト 2)
  const canVote =
    enlarged !== undefined &&
    game !== null &&
    role === 'voter' &&
    game.step === 'voting' &&
    game.panels.some((p) => p.drawingId === enlarged.drawingId);
  // すでに票を入れた人が、ゲームの絵を見ているとき: 「Voted」と出す
  const voted =
    enlarged !== undefined &&
    game !== null &&
    role === 'waiting' &&
    game.step === 'voting' &&
    game.panels.some((p) => p.drawingId === enlarged.drawingId);
  // 上下の高さの配分(判断 48)。投票と審査の場面では、下の画面を縮めて、上の画面を広げる(プレイテスト 2)
  const layout = screenLayout(game, role);
  const votingLayout = layout === 'voting';
  // 結果の画面: ヘッダーの下は、バナーと結果をまとめた1つのスクロール。下の画面は帯だけ(プレイテスト 4、判断 40)
  const finishedLayout = layout === 'finished';
  // 待つ人と Spectator: 下の画面は帯の高さだけ。上の画面のヘッダーの下は、結果の画面と同じ1つのスクロール(判断 48)
  const waitingLayout = layout === 'waiting';
  const showStory = game !== null && game.phase === 'finished' && game.mode === 'story';
  const showVotes =
    game !== null &&
    game.phase === 'finished' &&
    (game.mode === 'theme_contest' || game.mode === 'find_the_one');
  const chainResult =
    game !== null && game.phase === 'finished' && game.mode === 'picture_chain'
      ? (game.result?.chain ?? null)
      : null;
  const showScores = game !== null && game.phase === 'finished' && game.mode === 'whats_this';
  // 前のラウンドの答え(次のラウンドの描く場面の間、出しておく)
  const reveal = game !== null && game.phase === 'playing' ? game.reveal : null;
  // whats_this の答えの一覧。推測の場面は今のラウンド、描く場面は前のラウンド(結果の画面は全ラウンド)
  const answerEntries = answersToShow(game, answers);
  const roundDrawingId =
    game !== null && game.mode === 'whats_this' && game.phase === 'playing'
      ? (game.panels[0]?.drawingId ?? null)
      : null;
  // 出題の絵を拡大している間は、一覧を拡大表示の中(絵の下)に出す。それ以外は、上の画面の帯の下
  const answersInEnlarged =
    answerEntries !== null && enlarged !== undefined && enlarged.drawingId === roundDrawingId;
  // 上の画面のヘッダーより下(バナー、お題、答え、盤面か結果)
  const upper = (
    <>
      <ModeBanner game={game} />
      {game !== null && game.phase === 'playing' && game.prompt !== null ? (
        <p className="prompt-bar">{`${game.mode === 'story' ? LABELS.storyPrompt : LABELS.drawPrompt} ${game.prompt}`}</p>
      ) : null}
      {reveal !== null ? (
        <p className="prompt-bar prompt-bar--reveal">
          {SCORES_LABELS.answerWas} <strong>{reveal.word}</strong>
          {' \u2013 '}
          {reveal.winner === null ? (
            SCORES_LABELS.nobodyGuessed
          ) : (
            <>
              {SCORES_LABELS.guessedBy} <NameTag identity={reveal.winner} size={20} />
            </>
          )}
        </p>
      ) : null}
      {answerEntries !== null && !answersInEnlarged ? (
        <div className="room-screen__answers">
          <AnswerList entries={answerEntries} />
        </div>
      ) : null}
      <div className="room-screen__board">
        {showStory ? (
          <StoryResult game={game} drawings={drawings} />
        ) : chainResult !== null ? (
          <ChainResult
            chain={chainResult}
            images={Object.fromEntries(drawings.map((d) => [d.drawingId, d.imageData]))}
          />
        ) : showScores ? (
          <ScoresResult
            scores={game.scores}
            winners={winnersOf(game)}
            reveal={null}
            details={<AnswerRounds rounds={answers} />}
          />
        ) : showVotes ? (
          <VoteResult
            prompt={null}
            entries={voteEntries(game, drawings)}
            winners={winnersOf(game)}
            onEnlarge={setEnlargedId}
            judge={judgeOf(game)}
          />
        ) : (
          <SharedBoard drawings={drawings} you={you} onSelect={(d) => setEnlargedId(d.drawingId)} />
        )}
      </div>
    </>
  );
  return (
    <div
      className={`room-screen${votingLayout ? ' room-screen--voting' : ''}${waitingLayout ? ' room-screen--waiting' : ''}${finishedLayout ? ' room-screen--finished' : ''}`}
    >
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
        {finishedLayout || waitingLayout ? (
          <div className="room-screen__scroll">{upper}</div>
        ) : (
          upper
        )}
        {enlarged !== undefined ? (
          <EnlargedDrawing
            imageData={enlarged.imageData}
            sender={enlarged.sender}
            caption={
              storyKey !== null && enlarged.drawingId === storyPreviousId
                ? LABELS.previousPanel
                : null
            }
            onClose={() => setEnlargedId(null)}
            footer={answersInEnlarged ? <AnswerList entries={answerEntries} /> : null}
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
        ) : null}
        {comments.length > 0 && game !== null && game.phase === 'playing' ? (
          <CommentOverlay comments={comments} now={clock} />
        ) : null}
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
          secretWord={secretWord}
          skipVisible={autoSkip.gaveUp}
          {...(now === undefined ? {} : { now })}
          answerError={answerError}
        />
      </section>
    </div>
  );
}
