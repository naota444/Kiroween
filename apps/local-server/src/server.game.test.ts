import type { ServerMessage } from '@doodle-nearby/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { createLocalServer, type LocalServer } from './server.js';

let server: LocalServer | undefined;
const sockets: WebSocket[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  for (const s of sockets.splice(0)) s.terminate();
  await server?.close();
  server = undefined;
});

// 1x1 の PNG。AI に送れる(PNG で 512px 以下)
const TINY_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';

type Identity = { color: string; icon: string };
const sameIdentity = (a: Identity, b: Identity): boolean =>
  a.color === b.color && a.icon === b.icon;

async function connect(port: number): Promise<WebSocket> {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  sockets.push(socket);
  await new Promise<void>((resolve, reject) => {
    socket.once('open', () => resolve());
    socket.once('error', reject);
  });
  return socket;
}

/** 届いたメッセージを全部ためて、条件に合うものが届くまで待つ */
function collect(socket: WebSocket) {
  const messages: ServerMessage[] = [];
  socket.on('message', (data) => messages.push(JSON.parse(String(data)) as ServerMessage));
  return {
    messages,
    async waitFor<T extends ServerMessage['type']>(
      type: T,
      match: (m: Extract<ServerMessage, { type: T }>) => boolean = () => true,
      timeoutMs = 6000,
    ): Promise<Extract<ServerMessage, { type: T }>> {
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const found = messages.find(
          (m): m is Extract<ServerMessage, { type: T }> =>
            m.type === type && match(m as Extract<ServerMessage, { type: T }>),
        );
        if (found) return found;
        if (Date.now() > deadline) throw new Error(`timed out waiting for ${type}`);
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
    },
    ofType<T extends ServerMessage['type']>(type: T): Extract<ServerMessage, { type: T }>[] {
      return messages.filter((m): m is Extract<ServerMessage, { type: T }> => m.type === type);
    },
  };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('createLocalServer: 人2人で遊ぶゲーム', () => {
  it('1人(ボットがいる)では始まらず、2人で story を最後まで遊べる。ゲーム中、ボットと AI は静か', async () => {
    // 乱数 0: ボットの返信の待ちは最小の 1 秒
    vi.spyOn(Math, 'random').mockReturnValue(0);
    server = await createLocalServer({ port: 0, host: '127.0.0.1' });
    const first = await connect(server.port);
    const a = collect(first);
    first.send(JSON.stringify({ type: 'create_room', geohash: null }));
    const created = await a.waitFor('room_created');
    const joinedA = await a.waitFor('room_joined');
    // ロビーの間は、モードが決まっていない
    expect(created.mode).toBeNull();
    expect(joinedA.mode).toBeNull();
    const lobbyA = await a.waitFor('game_state');
    expect(lobbyA.view).toMatchObject({ phase: 'lobby', mode: null, humans: 1 });
    await a.waitFor('participant_joined'); // ボット

    // 人1人 + ボットでは、Start できない
    first.send(JSON.stringify({ type: 'game_start', roomId: created.roomId }));
    const refused = await a.waitFor('error');
    expect(refused.code).toBe('not_enough_players');

    // 2人目(別のタブ)が部屋番号で入ると、1人目に humans が 2 の game_state が届く
    const second = await connect(server.port);
    const b = collect(second);
    second.send(JSON.stringify({ type: 'join_by_code', roomCode: created.roomCode }));
    const joinedB = await b.waitFor('room_joined');
    await a.waitFor('game_state', (m) => m.view.humans === 2);

    // Start: story が決まり、順番は人2人だけ
    first.send(JSON.stringify({ type: 'game_start', roomId: created.roomId }));
    const playingA = await a.waitFor('game_state', (m) => m.view.phase === 'playing');
    await b.waitFor('game_state', (m) => m.view.phase === 'playing');
    expect(playingA.view.mode).toBe('story');
    expect(playingA.view.order).toHaveLength(2);
    expect(playingA.view.prompt).toEqual(expect.any(String));
    const bot = a.ofType('participant_joined')[0]?.participant as Identity;
    expect(playingA.view.order.some((o) => sameIdentity(o, bot))).toBe(false);

    // 順番どおりに2人が描く。ゲーム中は ai_comment が届かず、ボットも描かない
    const sockets2 = [
      { socket: first, you: joinedA.you },
      { socket: second, you: joinedB.you },
    ];
    // 2人でも4コマ: A, B, A, B の順
    for (let i = 0; i < 4; i += 1) {
      const expected = playingA.view.order[i % 2] as Identity;
      const mover = sockets2.find((s) => sameIdentity(s.you, expected));
      mover?.socket.send(
        JSON.stringify({
          type: 'drawing_submit',
          roomId: created.roomId,
          imageData: TINY_PNG,
          imageKey: null,
        }),
      );
      await a.waitFor('drawing_added', (m) => m.seq === i + 1 && sameIdentity(m.sender, expected));
      if (i === 0) {
        // ゲーム中のあいだ(ボットの返信は 1 秒後)、コメントも、ボットの絵も、届かない
        await sleep(1400);
        expect(a.ofType('ai_comment')).toEqual([]);
        expect(b.ofType('ai_comment')).toEqual([]);
        expect(a.ofType('drawing_added')).toHaveLength(1);
      }
    }
    const finished = await a.waitFor('game_state', (m) => m.view.phase === 'finished');
    expect(finished.view.mode).toBe('story');
    expect(finished.view.panels).toHaveLength(4);
    expect(finished.view.panels.map((p) => p.label)).toEqual([
      'Beginning',
      'Middle',
      'Twist',
      'Ending',
    ]);
    // お題は、始まったときから終わったあとまで、同じものが全員に見える
    expect(playingA.view.prompt).toEqual(expect.any(String));
    expect(playingA.view.prompt).not.toBe('');
    expect(finished.view.prompt).toBe(playingA.view.prompt);
    expect(a.ofType('error').map((e) => e.code)).toEqual(['not_enough_players']);

    // 終わったあとは、今までどおり: AI のコメントが届く
    const comment = await a.waitFor('ai_comment');
    expect(comment.text.length).toBeGreaterThan(0);
  });
});
