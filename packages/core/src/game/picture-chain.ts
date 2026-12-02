import { MIN_HUMANS } from '../room-modes.js';
import { hintChar, normalizeCandidates, startsWithHint } from './text.js';
import type {
  ChainEnd,
  ChainResult,
  GameContext,
  GameData,
  ModeState,
  PlayerKey,
  Reduced,
} from './types.js';

/** picture_chain(チェーン v3)の playing の状態 */
export type PictureChainPlaying = Extract<GameData, { phase: 'playing'; mode: 'picture_chain' }>;

/** Turn の数の上限(人が8人の2周) */
export const MAX_CHAIN_TURNS = 16;

/**
 * Turn の上限(判断 30)。人が2人なら 6、3人なら 9、4人以上なら 人数×2(2周。最大 16)
 */
export function chainTurnLimit(players: number): number {
  if (players <= 2) return 6;
  if (players === 3) return 9;
  return Math.min(MAX_CHAIN_TURNS, players * 2);
}

/** 最初の状態。番の人は絵だけを描く(言葉は送らない)。players は人の参加者の数 */
export function pictureChainStart(players: number): ModeState {
  return {
    mode: 'picture_chain',
    cursor: 0,
    step: 'drawing',
    limit: chainTurnLimit(players),
    left: [],
    drawings: [],
    drawers: [],
    candidates: [],
    readings: [],
    linkedFrom: [],
    intents: [],
    end: null,
  };
}

/** 今、絵を描く人(drawing と reading の Turn の番の人)。order を繰り返して使う */
export function chainActor(state: PictureChainPlaying): PlayerKey | null {
  const n = state.order.length;
  if (n === 0) return null;
  return state.order[state.cursor % n] ?? null;
}

/** naming で、今 Intent を送る人(今の Turn の絵を描いた人)。いなければ null */
export function chainNamer(state: PictureChainPlaying): PlayerKey | null {
  return state.drawers[state.cursor] ?? null;
}

// ---- つながりの判定(純関数) ----

export type ChainLinkResult =
  | { kind: 'broken' }
  | { kind: 'repeat' }
  | {
      kind: 'ok';
      /** この Turn の Reading。候補がなければ null */
      reading: string | null;
      /** つながった組み合わせの前の側の単語。つながりを使わなかったときは null */
      linkedFrom: string | null;
    };

/**
 * 前の Turn の候補と今の Turn の候補から、つながるか、同じ単語かを決める(判断 30、要件 7.4)。
 * - 今の候補がない(読めなかった)なら、つながったものとして、Reading なし
 * - 前の候補も今の候補もあれば、つながる組み合わせ(前の単語の hintChar で、今の単語が始まる)だけを残す。1つもなければ broken
 * - 前の候補がない(最初の Turn、飛ばした Turn、読めなかった Turn)なら、今の候補すべてが対象
 * - 対象のうち、AI の順で最初の、これまでの Reading に入っていない単語が Reading。すべて入っていれば repeat
 */
export function chainLink(
  previous: readonly string[] | null,
  current: readonly string[] | null,
  readings: readonly (string | null)[],
): ChainLinkResult {
  if (current === null || current.length === 0) {
    return { kind: 'ok', reading: null, linkedFrom: null };
  }
  const seen = new Set(readings.filter((r): r is string => r !== null));
  const comparable = previous !== null && previous.length > 0;
  let anyLinking = false;
  for (const word of current) {
    let from: string | null = null;
    if (comparable) {
      for (const before of previous) {
        const hint = hintChar(before);
        if (hint !== null && startsWithHint(word, hint)) {
          from = before;
          break;
        }
      }
      if (from === null) continue; // この候補は、前のどの候補ともつながらない
    }
    anyLinking = true;
    if (!seen.has(word)) return { kind: 'ok', reading: word, linkedFrom: from };
  }
  return anyLinking ? { kind: 'repeat' } : { kind: 'broken' };
}

// ---- 配列の部品 ----

/** index 番目に値を入れる。足りない分は fill で埋める。元の配列は変えない */
function setAt<T>(items: readonly T[], index: number, value: T, fill: T): T[] {
  const out = [...items];
  while (out.length < index) out.push(fill);
  out[index] = value;
  return out;
}

/** n 個になるまで fill で埋める(長ければそのまま) */
function padTo<T>(items: readonly T[], n: number, fill: T): T[] {
  const out = [...items];
  while (out.length < n) out.push(fill);
  return out;
}

/** 結果と naming に使う配列の長さ。描いた Turn の最後まで(今の Turn を含むかは、呼び出し側が決める) */
function turnCount(state: PictureChainPlaying, includeCurrent: boolean): number {
  return Math.min(state.limit, includeCurrent ? state.cursor + 1 : state.cursor);
}

// ---- 結果 ----

/** 今の状態から、結果の chain を作る。画面は計算しない。count 個の Turn を出す */
function buildChainResult(
  state: PictureChainPlaying,
  count: number,
  end: ChainEnd,
  intents: readonly (string | null)[],
): ChainResult {
  const turns: ChainResult['turns'] = [];
  let unread = 0;
  for (let i = 0; i < count; i += 1) {
    const drawingId = state.drawings[i] ?? null;
    const candidates = state.candidates[i] ?? null;
    if (drawingId !== null && candidates === null) unread += 1;
    const linkedFrom = state.linkedFrom[i] ?? null;
    // つながりは、組み合わせがあれば ✓、broken で終わった Turn は ✗、比べられなかった Turn は null
    const linked =
      end.reason === 'broken' && end.turn === i ? false : linkedFrom !== null ? true : null;
    turns.push({
      drawingId,
      drawer: state.drawers[i] ?? null,
      intent: intents[i] ?? null,
      reading: state.readings[i] ?? null,
      linkedFrom,
      candidates: candidates ?? [],
      linked,
    });
  }
  return { turns, end, unread };
}

/** 終わらせる。chain を結果に入れる(勝者はいない) */
function finish(state: PictureChainPlaying, end: ChainEnd, count: number): Reduced {
  const chain = buildChainResult(state, count, end, state.intents);
  return {
    ok: true,
    effects: [],
    state: {
      phase: 'finished',
      mode: 'picture_chain',
      version: state.version + 1,
      involved: state.involved,
      result: {
        winners: [],
        scores: null,
        tally: null,
        panels: chain.turns.map((t) => t.drawingId),
        words: null,
        links: null,
        chain,
      },
    },
  };
}

// ---- 描く部分の進み方 ----

/** index より後で、Intent を求める最初の Turn(絵があり、描いた人がまだいる)。なければ -1 */
function nextNamingTurn(state: PictureChainPlaying, after: number, count: number): number {
  for (let i = after + 1; i < count; i += 1) {
    const drawer = state.drawers[i] ?? null;
    if ((state.drawings[i] ?? null) !== null && drawer !== null && !state.left.includes(drawer)) {
      return i;
    }
  }
  return -1;
}

/**
 * 描く部分を終えて、naming へ進む。Intent を求める Turn がなければ、そのまま finished。
 * count は、結果に出す Turn の数(描いた Turn と、飛ばした Turn)
 */
function toNaming(
  state: PictureChainPlaying,
  end: ChainEnd,
  count: number,
  ctx: GameContext,
): Reduced {
  const padded: PictureChainPlaying = {
    ...state,
    end,
    drawings: padTo(state.drawings, count, null),
    drawers: padTo(state.drawers, count, null),
    candidates: padTo(state.candidates, count, null),
    readings: padTo(state.readings, count, null),
    linkedFrom: padTo(state.linkedFrom, count, null),
    intents: padTo(state.intents, count, null),
  };
  const first = nextNamingTurn(padded, -1, count);
  if (first < 0) return finish(padded, end, count);
  return {
    ok: true,
    effects: [],
    state: {
      ...padded,
      version: state.version + 1,
      stepStartedAt: ctx.now,
      step: 'naming',
      cursor: first,
    },
  };
}

/**
 * Turn の記録(絵、描いた人、候補、Reading、つながり)を入れて、次の Turn へ進む。
 * 次の番の人が抜けていれば、その Turn は飛ばす。上限に達したら limit で終わる
 */
function advance(
  state: PictureChainPlaying,
  record: {
    drawing: string | null;
    drawer: PlayerKey | null;
    candidates: string[] | null;
    reading: string | null;
    linkedFrom: string | null;
  },
  ctx: GameContext,
): Reduced {
  const i = state.cursor;
  let current: PictureChainPlaying = {
    ...state,
    drawings: setAt(state.drawings, i, record.drawing, null),
    drawers: setAt(state.drawers, i, record.drawer, null),
    candidates: setAt(state.candidates, i, record.candidates, null),
    readings: setAt(state.readings, i, record.reading, null),
    linkedFrom: setAt(state.linkedFrom, i, record.linkedFrom, null),
  };
  let next = i + 1;
  // 番の人が、もう部屋にいない Turn は飛ばす
  while (
    next < state.limit &&
    current.left.includes(current.order[next % current.order.length] as PlayerKey)
  ) {
    current = {
      ...current,
      drawings: setAt(current.drawings, next, null, null),
      drawers: setAt(current.drawers, next, null, null),
      candidates: setAt(current.candidates, next, null, null),
      readings: setAt(current.readings, next, null, null),
      linkedFrom: setAt(current.linkedFrom, next, null, null),
    };
    next += 1;
  }
  if (next >= state.limit) {
    return toNaming(current, { reason: 'limit', turn: state.limit - 1 }, state.limit, ctx);
  }
  return {
    ok: true,
    effects: [],
    state: {
      ...current,
      version: state.version + 1,
      stepStartedAt: ctx.now,
      cursor: next,
      step: 'drawing',
    },
  };
}

/** 番の人が、絵を送る。reading の場面へ進む(AI が読む) */
export function pictureChainDrawing(
  state: PictureChainPlaying,
  by: PlayerKey,
  drawingId: string,
  ctx: GameContext,
): Reduced {
  if (state.step !== 'drawing' || chainActor(state) !== by)
    return { ok: false, error: 'wrong_phase' };
  return {
    ok: true,
    effects: [],
    state: {
      ...state,
      version: state.version + 1,
      stepStartedAt: ctx.now,
      step: 'reading',
      drawings: setAt(state.drawings, state.cursor, drawingId, null),
      drawers: setAt(state.drawers, state.cursor, by, null),
    },
  };
}

/**
 * AI の読みを反映する。reading の場面で、今の Turn の読みだけ(遅れて届いたものは wrong_phase で捨てる)。
 * words が null、または整えて候補が残らなければ、読めなかったことにして、つながったものとして進む
 */
export function pictureChainRead(
  state: PictureChainPlaying,
  turn: number,
  words: readonly string[] | null,
  ctx: GameContext,
): Reduced {
  if (state.step !== 'reading' || turn !== state.cursor) return { ok: false, error: 'wrong_phase' };
  const candidates = words === null ? null : normalizeCandidates(words);
  const previous = state.candidates[state.cursor - 1] ?? null;
  const earlier = state.readings.slice(0, state.cursor);
  const link = chainLink(previous, candidates, earlier);
  const record = {
    drawing: state.drawings[state.cursor] ?? null,
    drawer: state.drawers[state.cursor] ?? null,
    candidates,
  };
  if (link.kind === 'broken' || link.kind === 'repeat') {
    // 終わった Turn にも、候補と、あれば読みを残す(結果に出す)
    const broken = link.kind === 'broken';
    const first = candidates?.[0];
    const shown = broken
      ? first === undefined
        ? null
        : { word: first, from: null }
      : firstLinking(previous, candidates);
    const marked: PictureChainPlaying = {
      ...state,
      candidates: setAt(state.candidates, state.cursor, candidates, null),
      readings: setAt(state.readings, state.cursor, shown?.word ?? null, null),
      linkedFrom: setAt(
        state.linkedFrom,
        state.cursor,
        broken ? null : (shown?.from ?? null),
        null,
      ),
    };
    return toNaming(marked, { reason: link.kind, turn: state.cursor }, state.cursor + 1, ctx);
  }
  return advance(state, { ...record, reading: link.reading, linkedFrom: link.linkedFrom }, ctx);
}

/** repeat のとき、結果に出す単語(つながる候補のうち、AI の順で最初のもの)と、その前の側の単語 */
function firstLinking(
  previous: readonly string[] | null,
  current: readonly string[] | null,
): { word: string; from: string | null } | null {
  if (current === null) return null;
  for (const word of current) {
    if (previous === null || previous.length === 0) return { word, from: null };
    for (const before of previous) {
      const hint = hintChar(before);
      if (hint !== null && startsWithHint(word, hint)) return { word, from: before };
    }
  }
  return null;
}

/** 描く部分が終わったあと、描いた人が、自分の絵の Intent を送る(text は整形済み) */
export function pictureChainComment(
  state: PictureChainPlaying,
  by: PlayerKey,
  text: string,
  ctx: GameContext,
): Reduced {
  if (state.step !== 'naming' || chainNamer(state) !== by)
    return { ok: false, error: 'wrong_phase' };
  return nextNaming({ ...state, intents: setAt(state.intents, state.cursor, text, null) }, ctx);
}

/** 今の Intent を済ませて、次の Intent へ。なければ finished */
function nextNaming(state: PictureChainPlaying, ctx: GameContext): Reduced {
  const count = state.drawings.length;
  const next = nextNamingTurn(state, state.cursor, count);
  if (next < 0) return finish(state, state.end ?? { reason: 'limit', turn: count - 1 }, count);
  return {
    ok: true,
    effects: [],
    state: {
      ...state,
      version: state.version + 1,
      stepStartedAt: ctx.now,
      cursor: next,
    },
  };
}

/**
 * 待ち時間のあとのスキップ(待ち時間の判定は、呼び出し側が行う)。
 * drawing: 今の Turn を飛ばす(絵なし。つながったものとして進む)。
 * reading: 読めなかったことにして進む。naming: 今の Intent を飛ばす
 */
export function pictureChainSkip(state: PictureChainPlaying, ctx: GameContext): Reduced {
  if (state.step === 'reading') return pictureChainRead(state, state.cursor, null, ctx);
  if (state.step === 'naming') return nextNaming(state, ctx);
  return advance(
    state,
    { drawing: null, drawer: null, candidates: null, reading: null, linkedFrom: null },
    ctx,
  );
}

/**
 * 人が抜けたとき。
 * - 人が0人なら、そこまでで finished(勝者なし)
 * - 人が MIN_HUMANS 未満になったら、drawing と reading の間なら left で描く部分を終えて、naming へ
 * - 今の番の人(drawing)、今 Intent を送る人(naming)が抜けたら、skip と同じ(45 秒を待たない)
 * - ほかの人なら、left に足すだけ(その人の Turn と Intent は、来たときに飛ばす)
 */
export function pictureChainLeft(
  state: PictureChainPlaying,
  who: PlayerKey,
  humansLeft: number,
  ctx: GameContext,
): Reduced {
  if (!state.order.includes(who) || state.left.includes(who))
    return { ok: true, effects: [], state };
  const marked: PictureChainPlaying = { ...state, left: [...state.left, who] };
  if (humansLeft <= 0) {
    const count =
      state.step === 'naming' ? state.drawings.length : turnCount(state, state.step === 'reading');
    return finish(marked, state.end ?? { reason: 'left', turn: Math.max(0, count - 1) }, count);
  }
  if (state.step !== 'naming' && humansLeft < MIN_HUMANS) {
    const count = turnCount(state, state.step === 'reading');
    return toNaming(marked, { reason: 'left', turn: state.cursor }, count, ctx);
  }
  if (state.step === 'drawing' && chainActor(state) === who) return pictureChainSkip(marked, ctx);
  if (state.step === 'naming' && chainNamer(state) === who) return nextNaming(marked, ctx);
  return { ok: true, effects: [], state: { ...marked, version: state.version + 1 } };
}
