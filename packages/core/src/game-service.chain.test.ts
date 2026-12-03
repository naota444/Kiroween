import { describe, expect, it } from 'vitest';
import type { AiWordReadInput, AiWordReadResult, AiWordReader } from './ai-word-reader.js';
import { MockAiWordReader } from './ai-word-reader.js';
import { createManualClock } from './clock.js';
import { GameService } from './game-service.js';
import { LOBBY, keys } from './game/test-support.js';
import { identityFromKey } from './game/types.js';
import type { GameData } from './game/types.js';
import { MemoryRoomStore } from './memory-room-store.js';
import { COMMENT_INTERVAL_MS, SKIP_AFTER_MS } from './room-modes.js';
import type { ConnectionState, DrawingImage, Room } from './room-types.js';
import { createFakePorts, createSequentialIds } from './testing/room-service-fixture.js';

const START = 1_700_000_000_000;
const ROOM_ID = 'room1';
// 参加者のアイコン(cat など)と重ならない単語。つながる列にしてある
const WORDS = ['apple', 'eagle', 'emu', 'umbrella', 'ant', 'tent'];
const IMAGE: DrawingImage = { imageData: 'AAAA', imageKey: null };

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

type Chain = Extract<GameData, { phase: 'playing'; mode: 'picture_chain' }>;

async function setup(options: {
  humans?: number;
  reader?: AiWordReader | undefined;
  dailyCap?: number;
  stored?: GameData;
}) {
  const humans = options.humans ?? 2;
  const store = new MemoryRoomStore();
  const ports = createFakePorts();
  const clock = createManualClock(START);
  const logs: string[] = [];
  const service = new GameService({
    store,
    ports,
    clock,
    random: () => 0,
    newId: createSequentialIds('id'),
    enabledModes: ['picture_chain'],
    ...(options.reader === undefined ? {} : { aiWordReader: options.reader }),
    ...(options.dailyCap === undefined
      ? {}
      : { aiLimits: { dailyCap: options.dailyCap } as never }),
    log: (line) => logs.push(line),
  });
  await store.createRoom(makeRoom(humans), START);
  const clients: ConnectionState[] = Array.from({ length: humans }, (_, i) => ({
    connectionId: `c${i + 1}`,
    geohash: null,
    roomId: ROOM_ID,
  }));
  await service.handle(clients[0]!, { type: 'game_start', roomId: ROOM_ID });
  const game = async () => (await store.getRoomById(ROOM_ID))?.game as GameData;
  const chain = async () => (await game()) as Chain;
  const clientOf = (key: string) =>
    clients.find((c, i) => keys(humans)[i] === key) as ConnectionState;
  /** 番の人が絵を送る(reading の間は、読み取りが終わるまで待つ) */
  const draw = async (image: DrawingImage = IMAGE) => {
    const g = await chain();
    const c = clientOf(g.order[g.cursor % g.order.length] as string);
    const gate = await service.gateDrawing(c, ROOM_ID);
    if (!gate.ok) throw new Error(`gate refused: ${gate.error}`);
    await gate.publish(image);
  };
  /** 1人目が文字を送る(しりとりは文字を求めないので、断られることを確かめる) */
  const say = async (text: string) => {
    const i = 0;
    clock.advance(COMMENT_INTERVAL_MS);
    clients[i] = await service.handle(clients[i]!, {
      type: 'comment_submit',
      roomId: ROOM_ID,
      text,
    });
  };
  return { store, ports, clock, service, clients, logs, game, chain, draw, say };
}

/** 呼ばれるたびに入力を記録して、答えを返す読み手 */
function recording(answers: (string[] | null)[]) {
  const inputs: AiWordReadInput[] = [];
  const reader: AiWordReader = {
    async read(input): Promise<AiWordReadResult> {
      inputs.push(input);
      const a = answers[Math.min(inputs.length - 1, answers.length - 1)] ?? null;
      return a === null ? { ok: false } : { ok: true, words: a };
    },
  };
  return { reader, inputs };
}

describe('GameService: picture_chain の読み取り', () => {
  it('2人で上限(6 Turn)まで進み、そのまま finished。結果に Reading が出て、Intent はない(Property 28、32)', async () => {
    const env = await setup({ reader: new MockAiWordReader(WORDS) });
    for (let i = 0; i < 5; i += 1) await env.draw();
    // playing の間(finished の前)のメッセージに、Reading はない(Property 28)
    const before = JSON.stringify(env.ports.sent.map((s) => s.message));
    for (const word of WORDS) {
      expect(before).not.toContain(`"${word}"`);
    }
    await env.draw();
    const done = await env.game();
    expect(done).toMatchObject({
      phase: 'finished',
      result: {
        chain: {
          unread: 0,
          end: { reason: 'limit', turn: 5 },
          turns: [
            { reading: 'apple', intent: null, linked: null },
            { reading: 'eagle', intent: null, linkedFrom: 'apple', linked: true },
            { reading: 'emu', intent: null },
            { reading: 'umbrella', intent: null },
            { reading: 'ant', intent: null },
            { reading: 'tent', intent: null },
          ],
        },
      },
    });
    const last = env.ports.sent.filter((s) => s.message.type === 'game_state').at(-1)!;
    expect(JSON.stringify(last.message)).toContain('eagle');
  });

  it('picture_chain の comment_submit は、ゲーム中も終わったあとも wrong_phase(文字を求めない)', async () => {
    const env = await setup({ reader: new MockAiWordReader(WORDS) });
    await env.say('hello');
    for (let i = 0; i < 6; i += 1) await env.draw();
    expect((await env.game()).phase).toBe('finished');
    await env.say('a cat');
    const errors = env.ports.sent.flatMap((s) =>
      s.message.type === 'error' ? [s.message.code] : [],
    );
    expect(errors).toEqual(['wrong_phase', 'wrong_phase']);
    expect(env.ports.sent.some((s) => s.message.type === 'comment_added')).toBe(false);
  });
  it('読み手には、絵1枚だけを渡す。ai_comment は送らない', async () => {
    const { reader, inputs } = recording([['cat']]);
    const env = await setup({ reader });
    await env.draw();
    expect(inputs).toEqual([{ roomId: ROOM_ID, imageData: 'AAAA' }]);
    expect(env.ports.sent.some((s) => s.message.type === 'ai_comment')).toBe(false);
  });

  it('つながらない読みで broken になり、すぐ finished(naming はない)', async () => {
    const { reader } = recording([['cat'], ['dog']]);
    const env = await setup({ reader });
    await env.draw();
    await env.draw();
    expect(await env.game()).toMatchObject({
      phase: 'finished',
      result: { chain: { end: { reason: 'broken', turn: 1 } } },
    });
  });
  it('読み手がない、失敗、絵の中身がない(imageKey)ときは、読めなかったことにして進む', async () => {
    const none = await setup({});
    await none.draw();
    expect(await none.chain()).toMatchObject({ step: 'drawing', cursor: 1, candidates: [null] });

    const failing = await setup({ reader: recording([null]).reader });
    for (let i = 0; i < 6; i += 1) await failing.draw();
    expect(await failing.game()).toMatchObject({
      phase: 'finished',
      result: { chain: { end: { reason: 'limit' }, unread: 6 } },
    });

    const { reader, inputs } = recording([['cat']]);
    const keyed = await setup({ reader });
    await keyed.draw({ imageData: null, imageKey: 'k' });
    expect(inputs).toHaveLength(0);
    expect(await keyed.chain()).toMatchObject({ cursor: 1, candidates: [null] });
  });

  it('1日の上限に達したら、読まずに進み、1行ログを出す', async () => {
    const { reader, inputs } = recording([['cat'], ['tiger'], ['rabbit']]);
    const env = await setup({ reader, dailyCap: 1 });
    await env.draw();
    await env.draw();
    expect(inputs).toHaveLength(1);
    expect(await env.chain()).toMatchObject({
      step: 'drawing',
      cursor: 2,
      candidates: [['cat'], null],
    });
    expect(env.logs.some((l) => l.includes('ai_daily_cap_reached'))).toBe(true);
  });

  it('遅れて届いた答えは捨てる(先に 60 秒の skip で進んでいる)', async () => {
    let release: (r: AiWordReadResult) => void = () => undefined;
    const slow: AiWordReader = {
      read: () => new Promise<AiWordReadResult>((resolve) => (release = resolve)),
    };
    const env = await setup({ reader: slow });
    const drawing = env.draw();
    await new Promise((r) => setTimeout(r, 0));
    expect(await env.chain()).toMatchObject({ step: 'reading', cursor: 0 });
    // reading の間は、次の人は描けない
    const g = await env.chain();
    const other = env.clients[1 - (g.cursor % 2)]!;
    const gate = await env.service.gateDrawing(other, ROOM_ID);
    expect(gate).toMatchObject({ ok: false, error: 'wrong_phase' });
    env.clock.advance(SKIP_AFTER_MS);
    await env.service.handle(env.clients[0]!, { type: 'game_skip', roomId: ROOM_ID });
    expect(await env.chain()).toMatchObject({ step: 'drawing', cursor: 1, candidates: [null] });
    release({ ok: true, words: ['tree'] });
    await drawing;
    expect(await env.chain()).toMatchObject({ cursor: 1, candidates: [null], readings: [null] });
  });
});
