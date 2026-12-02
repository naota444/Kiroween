import { MockAiWordReader, createManualClock, type ServerMessage } from '@doodle-nearby/core';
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
    // 乱数 0: ボットの返信の待ちは最小の 1 秒。ボットがいる部屋でも、ゲームは人だけで遊ぶことを確かめる
    // (プレイテスト 1 のあと、既定ではボットは入らない。ここでは設定でボットを入れる)
    vi.spyOn(Math, 'random').mockReturnValue(0);
    server = await createLocalServer({
      port: 0,
      host: '127.0.0.1',
      botJoinsRooms: true,
      enabledModes: ['story'],
    });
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
  it('2人が picture_chain(チェーン v3)を最後まで遊べる。ゲーム中は AI の読みも Intent もどの接続にも届かず、最後に result.chain が届く', async () => {
    // 乱数 0 で、順番の並べ替えとボットの待ちを決める。モードは enabledModes で picture_chain に固定する
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const clock = createManualClock(Date.now());
    // つながる読みの列(つながり5つ)。ほかのメッセージに出ない綴りにして、漏れを探せるようにする
    const readings = ['zzapple', 'ezzgle', 'ezzmu', 'uzzmbrella', 'azzt', 'tzzent'];
    server = await createLocalServer({
      port: 0,
      host: '127.0.0.1',
      clock,
      enabledModes: ['picture_chain'],
      aiWordReader: new MockAiWordReader(readings),
    });
    const first = await connect(server.port);
    const a = collect(first);
    first.send(JSON.stringify({ type: 'create_room', geohash: null }));
    const created = await a.waitFor('room_created');
    const joinedA = await a.waitFor('room_joined');
    const second = await connect(server.port);
    const b = collect(second);
    second.send(JSON.stringify({ type: 'join_by_code', roomCode: created.roomCode }));
    const joinedB = await b.waitFor('room_joined');
    await a.waitFor('game_state', (m) => m.view.humans === 2);
    first.send(JSON.stringify({ type: 'game_start', roomId: created.roomId }));
    const playing = await a.waitFor('game_state', (m) => m.view.phase === 'playing');
    await b.waitFor('game_state', (m) => m.view.phase === 'playing');
    expect(playing.view).toMatchObject({ mode: 'picture_chain', step: 'drawing', rounds: 6 });
    expect(playing.view.order).toHaveLength(2);
    const players = [
      { socket: first, you: joinedA.you },
      { socket: second, you: joinedB.you },
    ];
    const moverAt = (i: number) =>
      players.find((p) => sameIdentity(p.you, playing.view.order[i % 2] as Identity));
    const intents = ['i0', 'i1', 'i2', 'i3', 'i4', 'i5'];
    const leaked = (): boolean => {
      const all = JSON.stringify([...a.messages, ...b.messages]);
      return [...readings, ...intents].some((w) => all.includes(`"${w}"`));
    };
    // 絵だけを描く。AI の読みが終わるまで、次の人は待つ
    for (let i = 0; i < readings.length; i += 1) {
      moverAt(i)?.socket.send(
        JSON.stringify({
          type: 'drawing_submit',
          roomId: created.roomId,
          imageData: TINY_PNG,
          imageKey: null,
        }),
      );
      await a.waitFor('drawing_added', (m) => m.seq === i + 1);
      const next = i < readings.length - 1 ? 'drawing' : 'naming';
      await a.waitFor('game_state', (m) => m.view.step === next && m.view.panels.length === i + 1);
      expect(leaked()).toBe(false);
    }
    // 描いた人が、Turn の順に Intent を送る
    for (const [i, intent] of intents.entries()) {
      clock.advance(2_100); // 同じ接続の連投制限(2 秒)をこえる
      moverAt(i)?.socket.send(
        JSON.stringify({ type: 'comment_submit', roomId: created.roomId, text: intent }),
      );
      if (i < intents.length - 1) {
        await a.waitFor('game_state', (m) => m.view.step === 'naming' && m.view.round === i + 2);
        expect(leaked()).toBe(false);
      }
    }
    for (const c of [a, b]) {
      const finished = await c.waitFor('game_state', (m) => m.view.phase === 'finished');
      expect(finished.view.mode).toBe('picture_chain');
      const chain = finished.view.result?.chain;
      expect(chain?.end).toEqual({ reason: 'limit', turn: 5 });
      expect(chain?.unread).toBe(0);
      expect(chain?.turns.map((t) => t.reading)).toEqual(readings);
      expect(chain?.turns.map((t) => t.intent)).toEqual(intents);
      expect(chain?.turns.map((t) => t.linked)).toEqual([null, true, true, true, true, true]);
    }
    expect(a.ofType('comment_added')).toEqual([]);
    expect(a.ofType('error')).toEqual([]);
  });

  it('部屋の流れ: 放置は自動スキップで進み(重複はエラーなし)、ゲーム中は入れず、Stay で lobby に戻って、もう1回遊べる', async () => {
    const clock = createManualClock(Date.now());
    server = await createLocalServer({
      port: 0,
      host: '127.0.0.1',
      clock,
      enabledModes: ['story'],
    });
    const first = await connect(server.port);
    const a = collect(first);
    first.send(JSON.stringify({ type: 'create_room', geohash: null }));
    const created = await a.waitFor('room_created');
    const second = await connect(server.port);
    const b = collect(second);
    second.send(JSON.stringify({ type: 'join_by_code', roomCode: created.roomCode }));
    await b.waitFor('room_joined');
    await a.waitFor('game_state', (m) => m.view.humans === 2);
    first.send(JSON.stringify({ type: 'game_start', roomId: created.roomId }));
    await a.waitFor('game_state', (m) => m.view.phase === 'playing');

    // ゲーム中は、新しい人は入れない(部屋番号でも)。断られた人にだけ、理由が届く
    const third = await connect(server.port);
    const c = collect(third);
    third.send(JSON.stringify({ type: 'join_by_code', roomCode: created.roomCode }));
    const refused = await c.waitFor('error');
    expect(refused.code).toBe('game_in_progress');
    expect(refused.message).toBe('A game is in progress. You can join when it ends.');
    expect(c.ofType('room_joined')).toEqual([]);

    // 45 秒たつ前の game_skip は、何も返さない。たったあと、2人が同時に送っても、1コマだけ進む
    const skipBoth = () => {
      for (const socket of [first, second]) {
        socket.send(JSON.stringify({ type: 'game_skip', roomId: created.roomId }));
      }
    };
    skipBoth();
    await sleep(150);
    expect(a.ofType('game_state').at(-1)?.view).toMatchObject({ phase: 'playing', round: 1 });
    clock.advance(45_000);
    skipBoth();
    await a.waitFor('game_state', (m) => m.view.round === 2);
    await sleep(150);
    expect(a.ofType('game_state').filter((m) => m.view.round === 2)).toHaveLength(1);
    for (let round = 3; round <= 4; round += 1) {
      clock.advance(45_000);
      skipBoth();
      await a.waitFor('game_state', (m) => m.view.round === round);
    }
    clock.advance(45_000);
    skipBoth();
    await a.waitFor('game_state', (m) => m.view.phase === 'finished');
    await sleep(150);
    expect(a.ofType('error')).toEqual([]);
    expect(b.ofType('error')).toEqual([]);

    // 結果の画面: 1人が Stay しても、まだ finished。もう1人が Stay すると、lobby に戻る
    first.send(JSON.stringify({ type: 'game_stay', roomId: created.roomId }));
    const waiting = await a.waitFor('game_state', (m) => m.view.stay.length === 1);
    expect(waiting.view.phase).toBe('finished');
    second.send(JSON.stringify({ type: 'game_stay', roomId: created.roomId }));
    const lobby = await b.waitFor(
      'game_state',
      (m) => m.view.phase === 'lobby' && m.view.version > waiting.view.version,
    );
    expect(lobby.view).toMatchObject({ mode: null, stay: [], humans: 2 });

    // lobby に戻ったので、新しい人も入れる。もう一度 Start して、遊べる
    third.send(JSON.stringify({ type: 'join_by_code', roomCode: created.roomCode }));
    await c.waitFor('room_joined');
    first.send(JSON.stringify({ type: 'game_start', roomId: created.roomId }));
    const again = await a.waitFor(
      'game_state',
      (m) => m.view.phase === 'playing' && m.view.version > lobby.view.version,
    );
    expect(again.view.order).toHaveLength(3);
  });
});
describe('createLocalServer: 同点の AI 審査(Mock)', () => {
  it('2人が theme_contest を最後まで遊ぶと、互いに1票で同点になり、審査員(Mock)が勝者を1人選ぶ', async () => {
    // モードは enabledModes で theme_contest に固定する
    server = await createLocalServer({
      port: 0,
      host: '127.0.0.1',
      enabledModes: ['theme_contest'],
    });
    const first = await connect(server.port);
    const a = collect(first);
    first.send(JSON.stringify({ type: 'create_room', geohash: null }));
    const created = await a.waitFor('room_created');
    const joinedA = await a.waitFor('room_joined');
    const second = await connect(server.port);
    const b = collect(second);
    second.send(JSON.stringify({ type: 'join_by_code', roomCode: created.roomCode }));
    const joinedB = await b.waitFor('room_joined');
    await a.waitFor('game_state', (m) => m.view.humans === 2);
    first.send(JSON.stringify({ type: 'game_start', roomId: created.roomId }));
    const playing = await a.waitFor('game_state', (m) => m.view.phase === 'playing');
    expect(playing.view.mode).toBe('theme_contest');
    // 2人とも絵を出す
    for (const socket of [first, second]) {
      socket.send(
        JSON.stringify({
          type: 'drawing_submit',
          roomId: created.roomId,
          imageData: TINY_PNG,
          imageKey: null,
        }),
      );
    }
    await a.waitFor('game_state', (m) => m.view.step === 'voting');
    const drawingOf = (who: Identity) =>
      a.ofType('drawing_added').find((m) => sameIdentity(m.sender, who))?.drawingId as string;
    // 互いに相手の絵へ投票する(1票ずつの同点)
    first.send(
      JSON.stringify({
        type: 'vote_submit',
        roomId: created.roomId,
        drawingId: drawingOf(joinedB.you),
      }),
    );
    second.send(
      JSON.stringify({
        type: 'vote_submit',
        roomId: created.roomId,
        drawingId: drawingOf(joinedA.you),
      }),
    );
    const finished = await a.waitFor('game_state', (m) => m.view.phase === 'finished');
    const result = finished.view.result;
    expect(result?.winners).toHaveLength(1);
    expect(result?.judge?.winner).toBe(result?.winners[0]);
    expect(result?.judge?.reason.length).toBeGreaterThan(0);
    expect(result?.tally && Object.values(result.tally)).toEqual([1, 1]);
    // 審査の場面が、全員に見えた。ゲーム中の ai_comment は届かない
    expect(a.ofType('game_state').some((m) => m.view.step === 'judging')).toBe(true);
    await b.waitFor('game_state', (m) => m.view.phase === 'finished');
    expect(b.ofType('game_state').some((m) => m.view.step === 'judging')).toBe(true);
    const beforeFinish = a.messages.slice(0, a.messages.indexOf(finished));
    expect(beforeFinish.some((m) => m.type === 'ai_comment')).toBe(false);
    expect(a.ofType('error')).toEqual([]);
  });
});
