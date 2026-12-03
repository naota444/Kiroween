import { buildChainResult, type ChainRecords } from './picture-chain.js';
import type {
  ChainEnd,
  ChainResult,
  ChainTurnResult,
  GameData,
  GameResult,
  PlayerKey,
} from './types.js';

/** チェーン v3 より前の picture_chain の playing(word / draw の場面。判断 35) */
type LegacyChainPlaying = {
  phase: 'playing';
  mode: 'picture_chain';
  version: number;
  involved: PlayerKey[];
  order: PlayerKey[];
  stepStartedAt: number;
  step: 'word' | 'draw';
  drawings: (string | null)[];
  words: (string | null)[];
};

/** チェーン v3 で、プレイテスト 4 より前に naming の場面で保存された playing(判断 42) */
type LegacyChainNaming = ChainRecords & {
  phase: 'playing';
  mode: 'picture_chain';
  version: number;
  involved: PlayerKey[];
  step: 'naming';
  end?: ChainEnd | null;
};

function isLegacyChainPlaying(game: GameData): boolean {
  const g = game as unknown as { phase?: unknown; mode?: unknown; step?: unknown };
  return (
    g.phase === 'playing' && g.mode === 'picture_chain' && (g.step === 'word' || g.step === 'draw')
  );
}

function isLegacyChainNaming(game: GameData): boolean {
  const g = game as unknown as { phase?: unknown; mode?: unknown; step?: unknown };
  return g.phase === 'playing' && g.mode === 'picture_chain' && g.step === 'naming';
}

/** 古い絵(と、links)から、結果の chain を作る。古い言葉は出さない(プレイテスト 4)。Reading と候補はなし、終わった理由は limit */
function legacyChain(
  drawings: readonly (string | null)[],
  words: readonly (string | null)[],
  links: readonly boolean[] | null,
  drawerOf: (index: number) => PlayerKey | null,
): ChainResult {
  const count = Math.max(drawings.length, words.length);
  const turns: ChainTurnResult[] = [];
  for (let i = 0; i < count; i += 1) {
    turns.push({
      drawingId: drawings[i] ?? null,
      drawer: drawings[i] == null ? null : drawerOf(i),
      intent: null,
      reading: null,
      linkedFrom: null,
      candidates: [],
      linked: i === 0 || links === null ? null : (links[i - 1] ?? null),
    });
  }
  return { turns, end: { reason: 'limit', turn: Math.max(0, count - 1) }, unread: 0 };
}

/**
 * 保存された古い picture_chain を、チェーン v3 の形に読み替える(部屋は約3時間で消えるので、簡単にする)。
 * - playing(word / draw)は、その時点の絵で finished(limit)にする。v3 として続ける仕組みは作らない
 * - finished で、words と links を持ち、chain がないものは、chain に変換する
 * - naming(チェーン v3 のプレイテスト 4 より前)の playing は、そこまでの記録で finished にする(Intent は出さない)
 * ほかの状態は、同じ参照のまま返す。version は変えない(保存された version で CAS できるように)
 */
export function migrateGame(game: GameData): GameData {
  if (isLegacyChainNaming(game)) {
    const legacy = game as unknown as LegacyChainNaming;
    const count = legacy.drawings.length;
    const end: ChainEnd = legacy.end ?? { reason: 'limit', turn: Math.max(0, count - 1) };
    const chain = buildChainResult(legacy, count, end);
    return {
      phase: 'finished',
      mode: 'picture_chain',
      version: legacy.version,
      involved: legacy.involved,
      result: {
        winners: [],
        scores: null,
        tally: null,
        panels: chain.turns.map((t) => t.drawingId),
        words: null,
        links: null,
        chain,
      },
    };
  }
  if (isLegacyChainPlaying(game)) {
    const legacy = game as unknown as LegacyChainPlaying;
    const n = legacy.order.length;
    const chain = legacyChain(legacy.drawings, legacy.words ?? [], null, (i) =>
      n === 0 ? null : (legacy.order[i % n] ?? null),
    );
    return {
      phase: 'finished',
      mode: 'picture_chain',
      version: legacy.version,
      involved: legacy.involved,
      result: {
        winners: [],
        scores: null,
        tally: null,
        panels: chain.turns.map((t) => t.drawingId),
        words: null,
        links: null,
        chain,
      },
    };
  }
  if (game.phase === 'finished' && game.mode === 'picture_chain') {
    const result: GameResult = game.result;
    if (result.chain === undefined || result.chain === null) {
      if (result.words != null) {
        const chain = legacyChain(
          result.panels ?? [],
          result.words,
          result.links ?? null,
          () => null,
        );
        return {
          ...game,
          result: {
            ...result,
            panels: chain.turns.map((t) => t.drawingId),
            words: null,
            links: null,
            chain,
          },
        };
      }
    }
  }
  return game;
}
