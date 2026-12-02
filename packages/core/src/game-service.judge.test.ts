import { describe, expect, it, vi } from 'vitest';
import type { AiJudge, AiJudgeInput, AiJudgeResult } from './ai-judge.js';
import { createManualClock } from './clock.js';
import { GameService } from './game-service.js';
import { identityFromKey } from './game/types.js';
import { LOBBY, keys } from './game/test-support.js';
import { MemoryRoomStore } from './memory-room-store.js';
import type { ServerMessage } from './messages.js';
import { MAX_AI_TEXT_LENGTH } from './messages.js';
import { SKIP_AFTER_MS, type RoomMode } from './room-modes.js';
import type { ConnectionState, Room } from './room-types.js';
import { createFakePorts, createSequentialIds } from './testing/room-service-fixture.js';

const START = 1_700_000_000_000;
const ROOM_ID = 'room1';

function makeRoom(humans: number): Room {
  return {
    roomId: ROOM_ID,
    roomCode: '1234',
    geohash: null,
    createdAt: START,
    expiresAt: START + 10_800_000,
    participants: keys(humans).map((k, i) => ({
      connectionId: `c${i + 1}`,
      identity: identityFromKey(k)!,
      joinedAt: START,
    })),
    game: LOBBY,
  };
}
const conn = (n: number): ConnectionState => ({
  connectionId: `c${n}`,
  geohash: null,
  roomId: ROOM_ID,
});
const vote = (drawingId: string) => ({ type: 'vote_submit' as const, roomId: ROOM_ID, drawingId });
const png = (i: number) => Buffer.from(`png ${i}`).toString('base64');

class FakeJudge implements AiJudge {
  readonly calls: AiJudgeInput[] = [];
  constructor(public answer: (input: AiJudgeInput) => Promise<AiJudgeResult>) {}
  async judge(input: AiJudgeInput): Promise<AiJudgeResult> {
    this.calls.push(input);
    return this.answer(input);
  }
}
const pickLast = (input: AiJudgeInput): Promise<AiJudgeResult> =>
  Promise.resolve({ ok: true, winnerId: input.images.at(-1)!.id, reason: 'Great colors!' });

type Options = {
  humans?: number;
  mode?: RoomMode;
  judge?: AiJudge | null; // null = AiJudge を渡さない
  dailyCap?: number;
  withImages?: boolean;
};

/** 描いて投票を始め、全員が絵(PNG つき)を出し、投票の場面にする */
async function playedUntilVoting(options: Options = {}) {
  const humans = options.humans ?? 2;
  const store = new MemoryRoomStore();
  const ports = createFakePorts();
  const clock = createManualClock(START);
  const logs: string[] = [];
  const judge = options.judge === undefined ? new FakeJudge(pickLast) : options.judge;
  const service = new GameService({
    store,
    ports,
    clock,
    random: () => 0,
    newId: createSequentialIds('drawing'),
    enabledModes: [options.mode ?? 'theme_contest'],
    ...(judge === null ? {} : { aiJudge: judge }),
    ...(options.dailyCap === undefined
      ? {}
      : { aiLimits: { windowMs: 0, dailyCap: options.dailyCap } }),
    log: (line) => logs.push(line),
  });
  await store.createRoom(makeRoom(humans), START);
  await service.handle(conn(1), { type: 'game_start', roomId: ROOM_ID });
  const ids: string[] = [];
  for (let n = 1; n <= humans; n += 1) {
    const gate = await service.gateDrawing(conn(n), ROOM_ID);
    if (!gate.ok || gate.drawingId === null) throw new Error('gate refused');
    ids.push(gate.drawingId);
    await store.appendDrawing(
      ROOM_ID,
      {
        drawingId: gate.drawingId,
        sender: identityFromKey(keys(humans)[n - 1]!)!,
        image:
          options.withImages === false
            ? { imageData: null, imageKey: `key-${n}` }
            : { imageData: png(n), imageKey: null },
        createdAt: START,
      },
      100,
    );
    await gate.publish();
  }
  ports.clear();
  return { store, ports, clock, service, ids, judge, logs };
}

const gameOf = async (store: MemoryRoomStore) => (await store.getRoomById(ROOM_ID))?.game;
const views = (messages: ServerMessage[]) =>
  messages.flatMap((m) => (m.type === 'game_state' ? [m.view] : []));

describe('GameService: AI 審査員(同点)', () => {
  it('2人が互いに投票すると、審査員を1回だけ呼び、選ばれた1人が勝者になる。全員に judging、続けて finished が届く', async () => {
    const { store, service, ids, ports, judge } = await playedUntilVoting();
    await service.handle(conn(1), vote(ids[1]!));
    await service.handle(conn(2), vote(ids[0]!));
    const fake = judge as FakeJudge;
    expect(fake.calls).toHaveLength(1);
    const game = await gameOf(store);
    expect(game).toMatchObject({ phase: 'finished', mode: 'theme_contest' });
    if (game?.phase !== 'finished') return;
    const owner = keys(2)[1]!; // pickLast は、最後の絵(ids の並びの最後)
    expect(game.result.winners).toEqual([owner]);
    expect(game.result.judge).toEqual({ winner: owner, reason: 'Great colors!' });
    for (const to of ['c1', 'c2']) {
      const seen = views(ports.messagesTo(to));
      expect(seen.map((v) => `${v.phase}:${v.step}`)).toEqual([
        'playing:voting',
        'playing:judging',
        'finished:null',
      ]);
      expect(seen.at(-1)?.result?.judge).toEqual({ winner: owner, reason: 'Great colors!' });
    }
    expect(ports.sent.some((s) => s.message.type === 'ai_comment')).toBe(false);
  });
  it('審査員が受け取るのは、お題と同点の絵(id と画像)だけ。名前・票・部屋の番号は渡さない', async () => {
    const { service, ids, judge } = await playedUntilVoting({ humans: 4 });
    // 4人: 0→1, 1→2, 2→1, 3→2 で、絵1と絵2が2票ずつの同点(絵0と絵3は0票なので審査にかけない)
    await service.handle(conn(1), vote(ids[1]!));
    await service.handle(conn(2), vote(ids[2]!));
    await service.handle(conn(3), vote(ids[1]!));
    await service.handle(conn(4), vote(ids[2]!));
    const fake = judge as FakeJudge;
    expect(fake.calls).toHaveLength(1);
    const call = fake.calls[0]!;
    expect(call.images.map((i) => i.id).sort()).toEqual([ids[1], ids[2]].sort());
    expect(call.images.map((i) => i.imageData).sort()).toEqual([png(2), png(3)].sort());
    expect(call.prompt.length).toBeGreaterThan(0);
    expect(Object.keys(call).sort()).toEqual(['images', 'prompt', 'roomId']);
    expect(JSON.stringify(call)).not.toMatch(/red:|blue:|green:|yellow:|"votes"|"tally"/);
  });
  it('最多票が1人のとき、票がないとき、審査員は呼ばれず、今までどおり finished', async () => {
    const a = await playedUntilVoting({ humans: 3 });
    await a.service.handle(conn(1), vote(a.ids[2]!));
    await a.service.handle(conn(2), vote(a.ids[2]!));
    await a.service.handle(conn(3), vote(a.ids[0]!));
    expect((a.judge as FakeJudge).calls).toHaveLength(0);
    const done = await gameOf(a.store);
    expect(done).toMatchObject({ phase: 'finished' });
    if (done?.phase === 'finished') expect(done.result.judge ?? null).toBeNull();
    const b = await playedUntilVoting({ humans: 3 });
    b.clock.advance(SKIP_AFTER_MS);
    await b.service.handle(conn(1), { type: 'game_skip', roomId: ROOM_ID });
    expect((b.judge as FakeJudge).calls).toHaveLength(0);
    expect(await gameOf(b.store)).toMatchObject({ phase: 'finished' });
  });
  it('描いて投票以外のモードでは、審査員を呼ばない', async () => {
    const judge = new FakeJudge(pickLast);
    const store = new MemoryRoomStore();
    const service = new GameService({
      store,
      ports: createFakePorts(),
      clock: createManualClock(START),
      random: () => 0,
      enabledModes: ['story'],
      aiJudge: judge,
    });
    await store.createRoom(makeRoom(2), START);
    await service.handle(conn(1), { type: 'game_start', roomId: ROOM_ID });
    expect(judge.calls).toHaveLength(0);
  });
  it('1日の上限は claimAiSlot で数える(windowMs は 0)。上限に達していれば、審査員は呼ばれず、同点のまま finished', async () => {
    const { store, service, ids, judge, logs } = await playedUntilVoting({ dailyCap: 0 });
    const spy = vi.spyOn(store, 'claimAiSlot');
    await service.handle(conn(1), vote(ids[1]!));
    await service.handle(conn(2), vote(ids[0]!));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]?.[2]).toEqual({ windowMs: 0, dailyCap: 0 });
    expect((judge as FakeJudge).calls).toHaveLength(0);
    const game = await gameOf(store);
    expect(game).toMatchObject({ phase: 'finished' });
    if (game?.phase === 'finished') {
      expect(game.result.winners).toHaveLength(2);
      expect(game.result.judge ?? null).toBeNull();
    }
    expect(logs.map((l) => JSON.parse(l))).toEqual([{ type: 'ai_daily_cap_reached', cap: 0 }]);
  });
  it('審査は、ai_comment と同じ1日のカウンターを1つ使い、部屋の窓は見ない(直前に ai_comment 用の枠を取っていても呼べる)', async () => {
    const { store, service, ids, judge } = await playedUntilVoting({ dailyCap: 2 });
    expect(await store.claimAiSlot(ROOM_ID, START, { windowMs: 20_000, dailyCap: 2 })).toEqual({
      ok: true,
    });
    await service.handle(conn(1), vote(ids[1]!));
    await service.handle(conn(2), vote(ids[0]!));
    expect((judge as FakeJudge).calls).toHaveLength(1);
    expect(await gameOf(store)).toMatchObject({ phase: 'finished' });
    // 1日の2回分(ai_comment 用の1回と審査の1回)を使い切った
    expect(await store.claimAiSlot(ROOM_ID, START, { windowMs: 0, dailyCap: 2 })).toEqual({
      ok: false,
      reason: 'daily_cap',
    });
  });
  it.each([
    ['失敗(ok: false)', async () => ({ ok: false }) as const],
    [
      '例外',
      async () => {
        throw new Error('boom');
      },
    ],
    ['同点でない絵の id', async () => ({ ok: true, winnerId: 'nope', reason: 'Nice!' }) as const],
    [
      '空の reason',
      async (i: AiJudgeInput) => ({ ok: true, winnerId: i.images[0]!.id, reason: ' \n ' }) as const,
    ],
  ])('審査員が使えない: %s は、同点のまま finished(judge は null)', async (_name, answer) => {
    const { store, service, ids, ports } = await playedUntilVoting({
      judge: new FakeJudge(answer as FakeJudge['answer']),
    });
    await service.handle(conn(1), vote(ids[1]!));
    await service.handle(conn(2), vote(ids[0]!));
    const game = await gameOf(store);
    expect(game).toMatchObject({ phase: 'finished' });
    if (game?.phase !== 'finished') return;
    expect([...game.result.winners].sort()).toEqual(keys(2).sort());
    expect(game.result.judge ?? null).toBeNull();
    expect(views(ports.messagesTo('c1')).at(-1)?.result?.judge).toBeNull();
  });
  it('長い reason は MAX_AI_TEXT_LENGTH で切り、改行は1つの空白にする', async () => {
    const { store, service, ids } = await playedUntilVoting({
      judge: new FakeJudge(async (i) => ({
        ok: true,
        winnerId: i.images[0]!.id,
        reason: `${'x'.repeat(30)}\n${'y'.repeat(30)}`,
      })),
    });
    await service.handle(conn(1), vote(ids[1]!));
    await service.handle(conn(2), vote(ids[0]!));
    const game = await gameOf(store);
    if (game?.phase !== 'finished') throw new Error('not finished');
    const reason = game.result.judge?.reason ?? '';
    expect([...reason]).toHaveLength(MAX_AI_TEXT_LENGTH);
    expect(reason).not.toContain('\n');
  });
  it('AiJudge を渡さないときと、画像が2枚そろわないとき(S3 の絵)は、審査員を呼ばず、同点のまま finished', async () => {
    const none = await playedUntilVoting({ judge: null });
    await none.service.handle(conn(1), vote(none.ids[1]!));
    await none.service.handle(conn(2), vote(none.ids[0]!));
    expect(await gameOf(none.store)).toMatchObject({ phase: 'finished' });
    const keyed = await playedUntilVoting({ withImages: false });
    await keyed.service.handle(conn(1), vote(keyed.ids[1]!));
    await keyed.service.handle(conn(2), vote(keyed.ids[0]!));
    expect((keyed.judge as FakeJudge).calls).toHaveLength(0);
    expect(await gameOf(keyed.store)).toMatchObject({ phase: 'finished' });
  });
  it('待ち時間のあとの game_skip で、審査の途中でも同点で finished にでき、遅れて届いた審査員の答えは捨てられる', async () => {
    let release: (r: AiJudgeResult) => void = () => undefined;
    const slow = new FakeJudge(() => new Promise<AiJudgeResult>((resolve) => (release = resolve)));
    const { store, service, clock, ids, ports } = await playedUntilVoting({ judge: slow });
    await service.handle(conn(1), vote(ids[1]!));
    const last = service.handle(conn(2), vote(ids[0]!)); // 審査員の答えを待っている
    await vi.waitFor(() => expect(slow.calls).toHaveLength(1));
    expect(await gameOf(store)).toMatchObject({ phase: 'playing', step: 'judging' });
    // 待ち時間の前の skip は、状態を変えず、エラーも返さない
    ports.clear();
    await service.handle(conn(1), { type: 'game_skip', roomId: ROOM_ID });
    expect(ports.messagesTo('c1').some((m) => m.type === 'error')).toBe(false);
    expect(await gameOf(store)).toMatchObject({ phase: 'playing', step: 'judging' });
    clock.advance(SKIP_AFTER_MS);
    await service.handle(conn(1), { type: 'game_skip', roomId: ROOM_ID });
    const skipped = await gameOf(store);
    expect(skipped).toMatchObject({ phase: 'finished' });
    const version = skipped?.version;
    ports.clear();
    release({ ok: true, winnerId: ids[0]!, reason: 'Too late' });
    await last;
    const after = await gameOf(store);
    expect(after?.version).toBe(version);
    if (after?.phase === 'finished') {
      expect(after.result.judge ?? null).toBeNull();
      expect(after.result.winners).toHaveLength(2);
    }
    expect(views(ports.messagesTo('c1'))).toEqual([]); // 何も送られない
    expect(slow.calls).toHaveLength(1);
  });
  it('審査の間の絵・票・答えは wrong_phase', async () => {
    let release: (r: AiJudgeResult) => void = () => undefined;
    const slow = new FakeJudge(() => new Promise<AiJudgeResult>((resolve) => (release = resolve)));
    const { service, ids, ports } = await playedUntilVoting({ judge: slow });
    await service.handle(conn(1), vote(ids[1]!));
    const pending = service.handle(conn(2), vote(ids[0]!));
    await vi.waitFor(() => expect(slow.calls).toHaveLength(1));
    ports.clear();
    await service.handle(conn(1), vote(ids[1]!));
    await service.handle(conn(1), { type: 'comment_submit', roomId: ROOM_ID, text: 'hi' });
    const gate = await service.gateDrawing(conn(1), ROOM_ID);
    expect(gate).toEqual({ ok: false, error: 'wrong_phase' });
    expect(ports.messagesTo('c1').flatMap((m) => (m.type === 'error' ? [m.code] : []))).toEqual([
      'wrong_phase',
      'wrong_phase',
    ]);
    release({ ok: false });
    await pending;
  });
  it('1人が抜けても、審査は続き、残った人に finished が届く', async () => {
    let release: (r: AiJudgeResult) => void = () => undefined;
    const slow = new FakeJudge(() => new Promise<AiJudgeResult>((resolve) => (release = resolve)));
    const { store, service, ids, ports } = await playedUntilVoting({ judge: slow });
    await service.handle(conn(1), vote(ids[1]!));
    const pending = service.handle(conn(2), vote(ids[0]!));
    await vi.waitFor(() => expect(slow.calls).toHaveLength(1));
    await store.removeParticipant(ROOM_ID, 'c2');
    await service.onLeft(ROOM_ID, identityFromKey(keys(2)[1]!)!);
    expect(await gameOf(store)).toMatchObject({ phase: 'playing', step: 'judging' });
    release({ ok: true, winnerId: ids[0]!, reason: 'ok' });
    await pending;
    expect(await gameOf(store)).toMatchObject({ phase: 'finished' });
    expect(views(ports.messagesTo('c1')).at(-1)?.phase).toBe('finished');
  });
});
