import type { ClientMessage, GameView, ParticipantIdentity } from '@doodle-nearby/core';
import { MAX_PARTICIPANTS, identityFromKey } from '@doodle-nearby/core';
import { useEffect, useState } from 'react';
import { roleOf } from '../game/role.js';
import { useNow } from '../game/use-now.js';
import { LABELS } from '../labels.js';
import type { AnswerRound, AppAction, BoardDrawing } from '../state/app-state.js';
import { AnswerList, AnswerRounds, answersToShow } from './answer-list.js';
import { AiComment } from './ai-comment.js';
import { ChainResult } from './chain-result.js';
import { CommentOverlay, type FlowingComment } from './comment-overlay.js';
import { EnlargedDrawing } from './enlarged-drawing.js';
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
  comment: string | null;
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
  comment,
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
  const clock = useNow(now, 500);
  // 自動で拡大する絵(閉じられる)
  // whats_this: 推測の場面の絵(ラウンドごとに1回)
  // picture_chain: 前の Turn の絵。番の人だけが、Turn ごとに1回(word の場面と draw の場面で同じ絵)
  const inChainTurn =
    game !== null &&
    game.mode === 'picture_chain' &&
    game.phase === 'playing' &&
    (role === 'answerer' || role === 'drawer');
  const guessKey =
    role === 'answerer' && game !== null && game.mode === 'whats_this' && game.step === 'guessing'
      ? `w${game.round}`
      : inChainTurn
        ? `c${game.round}`
        : null;
  const guessDrawingId =
    game === null
      ? null
      : game.mode === 'picture_chain'
        ? (game.panels[game.round - 2]?.drawingId ?? null)
        : (game.panels[0]?.drawingId ?? null);
  useEffect(() => {
    if (guessKey !== null && guessDrawingId !== null) setEnlargedId(guessDrawingId);
  }, [guessKey, guessDrawingId]);
  // picture_chain: 自分が送った言葉を手元に覚える(ほかの人には送られない)。
  // 断られたら捨てる。次の Turn の word の場面、ゲームの終わりでも捨てる
  const [sentWord, setSentWord] = useState<string | null>(null);
  const chainPlaying = game !== null && game.mode === 'picture_chain' && game.phase === 'playing';
  const chainStep = chainPlaying ? game.step : null;
  const chainRound = chainPlaying ? game.round : null;
  useEffect(() => {
    if (answerError !== null) setSentWord(null);
  }, [answerError]);
  useEffect(() => {
    if (!chainPlaying || chainStep === 'word') setSentWord(null);
  }, [chainPlaying, chainStep, chainRound]);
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
  const showChain = game !== null && game.phase === 'finished' && game.mode === 'picture_chain';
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
          <AiComment comment={comment} />
          {showStory ? (
            <StoryResult game={game} drawings={drawings} />
          ) : showChain ? (
            <ChainResult
              panels={game.panels}
              images={Object.fromEntries(drawings.map((d) => [d.drawingId, d.imageData]))}
              order={game.order}
              links={game.result?.links ?? []}
            />
          ) : showScores ? (
            <div className="room-screen__result-scroll">
              <AnswerRounds rounds={answers} />
              <ScoresResult scores={game.scores} winners={winnersOf(game)} reveal={null} />
            </div>
          ) : showVotes ? (
            <VoteResult
              prompt={null}
              entries={voteEntries(game, drawings)}
              winners={winnersOf(game)}
              onEnlarge={setEnlargedId}
              judge={judgeOf(game)}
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
          {...(now === undefined ? {} : { now })}
          answerError={answerError}
          sentWord={sentWord}
          onWordSent={setSentWord}
        />
      </section>
    </div>
  );
}
