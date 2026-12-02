import { readFileSync } from 'node:fs';
import { DEFAULT_MOCK_COMMENTS, MAX_MESSAGE_BYTES, type ServerMessage } from '@doodle-nearby/core';
import { BOT_DRAWINGS } from '@doodle-nearby/core/bot-drawings';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { createLocalServer, type LocalServer } from './server.js';

let server: LocalServer | undefined;
const sockets: WebSocket[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const s of sockets.splice(0)) s.terminate();
  await server?.close();
  server = undefined;
});

async function connect(port: number): Promise<WebSocket> {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  sockets.push(socket);
  await new Promise<void>((resolve, reject) => {
    socket.once('open', () => resolve());
    socket.once('error', reject);
  });
  return socket;
}

function nextMessage(socket: WebSocket): Promise<ServerMessage> {
  return new Promise((resolve) => {
    socket.once('message', (data) => resolve(JSON.parse(String(data)) as ServerMessage));
  });
}

describe('createLocalServer', () => {
  it('broken JSON returns invalid_json and keeps the connection open', async () => {
    server = await createLocalServer({ port: 0, host: '127.0.0.1' });
    const socket = await connect(server.port);

    const reply = nextMessage(socket);
    socket.send('{not json');
    expect(await reply).toMatchObject({ type: 'error', code: 'invalid_json' });
    expect(socket.readyState).toBe(WebSocket.OPEN);

    // 接続は生きていて、次の正しいメッセージも処理される
    const second = nextMessage(socket);
    socket.send(JSON.stringify({ type: 'create_room', geohash: null }));
    expect(await second).toMatchObject({ type: 'room_created' });
  });

  it('resends room_list to lobby clients with a nearby geohash when a room is created', async () => {
    server = await createLocalServer({ port: 0, host: '127.0.0.1' });
    const watcher = await connect(server.port);
    const first = nextMessage(watcher);
    watcher.send(JSON.stringify({ type: 'join', roomId: null, geohash: 'xn76ur', roomCode: null }));
    expect(await first).toMatchObject({ type: 'room_list', rooms: [] });

    const update = nextMessage(watcher);
    const creator = await connect(server.port);
    creator.send(JSON.stringify({ type: 'create_room', geohash: 'xn76ur' }));
    const list = await update;
    expect(list).toMatchObject({ type: 'room_list' });
    expect((list as { rooms: unknown[] }).rooms).toHaveLength(1);
  });

  it('binary frames return invalid_json', async () => {
    server = await createLocalServer({ port: 0, host: '127.0.0.1' });
    const socket = await connect(server.port);
    const reply = nextMessage(socket);
    socket.send(Buffer.from([1, 2, 3]));
    expect(await reply).toMatchObject({ type: 'error', code: 'invalid_json' });
  });

  it('messages over MAX_MESSAGE_BYTES return message_too_large and keep the connection', async () => {
    server = await createLocalServer({ port: 0, host: '127.0.0.1' });
    const socket = await connect(server.port);
    const reply = nextMessage(socket);
    socket.send('x'.repeat(MAX_MESSAGE_BYTES + 1));
    expect(await reply).toMatchObject({ type: 'error', code: 'message_too_large' });
    expect(socket.readyState).toBe(WebSocket.OPEN);
  });

  it('a message of exactly MAX_MESSAGE_BYTES is not rejected as too large', async () => {
    server = await createLocalServer({ port: 0, host: '127.0.0.1' });
    const socket = await connect(server.port);
    const reply = nextMessage(socket);
    socket.send('x'.repeat(MAX_MESSAGE_BYTES));
    const message = await reply;
    expect(message).toMatchObject({ type: 'error', code: 'invalid_json' });
  });
});

// ---- ボット(1台で試せる)----

// 1x1 の PNG。AI に送れる(PNG で 512px 以下)
const TINY_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';

type Identity = { color: string; icon: string };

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
  };
}

/** ボットの返信までの待ちを 1 秒にする(乱数 0 のとき、待ちは最小の 1 秒)。サーバーを作る前に呼ぶ */
function botReplyInOneSecond(): void {
  vi.spyOn(Math, 'random').mockReturnValue(0);
}

const sameIdentity = (a: Identity, b: Identity): boolean =>
  a.color === b.color && a.icon === b.icon;

describe('createLocalServer without the bot (default, playtest 1)', () => {
  it('adds no bot to a new room, and still sends ai_comment after a drawing', async () => {
    server = await createLocalServer({ port: 0, host: '127.0.0.1' });
    const socket = await connect(server.port);
    const inbox = collect(socket);
    socket.send(JSON.stringify({ type: 'create_room', geohash: null }));
    const created = await inbox.waitFor('room_created');
    const joined = await inbox.waitFor('room_joined');
    expect(joined.participants).toHaveLength(1);
    socket.send(
      JSON.stringify({
        type: 'drawing_submit',
        roomId: created.roomId,
        imageData: TINY_PNG,
        imageKey: null,
      }),
    );
    await inbox.waitFor('drawing_added', (m) => sameIdentity(m.sender, joined.you));
    const comment = await inbox.waitFor('ai_comment');
    expect(DEFAULT_MOCK_COMMENTS).toContain(comment.text);
    // ボットの返信(1〜5 秒後)を待たない代わりに、少し待って、ボットの参加も絵もないことを確かめる
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(inbox.messages.filter((m) => m.type === 'participant_joined')).toEqual([]);
    expect(inbox.messages.filter((m) => m.type === 'drawing_added')).toHaveLength(1);
  });
});

describe('createLocalServer with the bot', () => {
  it('adds a bot when the first person creates a room, and tells them with participant_joined', async () => {
    botReplyInOneSecond();
    server = await createLocalServer({ port: 0, host: '127.0.0.1', botJoinsRooms: true });
    const socket = await connect(server.port);
    const inbox = collect(socket);
    socket.send(JSON.stringify({ type: 'create_room', geohash: null }));
    const joined = await inbox.waitFor('room_joined');
    expect(joined.participants).toHaveLength(1);
    const botJoined = await inbox.waitFor('participant_joined');
    expect(sameIdentity(botJoined.participant, joined.you)).toBe(false);
    // ワイヤー上で、人と区別できる印がない
    expect(Object.keys(botJoined.participant).sort()).toEqual(['color', 'icon']);
    // 同じ部屋に、ボットは1体だけ
    expect(inbox.messages.filter((m) => m.type === 'participant_joined')).toHaveLength(1);
  });

  it('after a drawing, sends ai_comment and then a drawing from the bot', async () => {
    botReplyInOneSecond();
    server = await createLocalServer({ port: 0, host: '127.0.0.1', botJoinsRooms: true });
    const socket = await connect(server.port);
    const inbox = collect(socket);
    socket.send(JSON.stringify({ type: 'create_room', geohash: null }));
    const created = await inbox.waitFor('room_created');
    const joined = await inbox.waitFor('room_joined');
    const bot = (await inbox.waitFor('participant_joined')).participant;
    socket.send(
      JSON.stringify({
        type: 'drawing_submit',
        roomId: created.roomId,
        imageData: TINY_PNG,
        imageKey: null,
      }),
    );
    // 自分の絵が先に配られ、そのあとにコメントが届く
    const mine = await inbox.waitFor('drawing_added', (m) => sameIdentity(m.sender, joined.you));
    expect(mine.imageData).toBe(TINY_PNG);
    const comment = await inbox.waitFor('ai_comment');
    expect(DEFAULT_MOCK_COMMENTS).toContain(comment.text);
    expect(inbox.messages.indexOf(comment)).toBeGreaterThan(inbox.messages.indexOf(mine));
    // 1〜5 秒あとに、ボットが事前の絵を1枚返す
    const reply = await inbox.waitFor('drawing_added', (m) => sameIdentity(m.sender, bot));
    expect(BOT_DRAWINGS.map((d) => d.imageData)).toContain(reply.imageData);
    expect(reply.seq).toBe(2);
    // コメントは1回だけ(20 秒の間隔があるので、ボットの絵の分は出ない)
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(inbox.messages.filter((m) => m.type === 'ai_comment')).toHaveLength(1);
    expect(inbox.messages.filter((m) => m.type === 'error')).toEqual([]);
  });

  it('uses the mock host whatever AI_MODE says, and does not read it', async () => {
    vi.stubEnv('AI_MODE', 'bedrock');
    vi.stubEnv('AI_DAILY_CAP', '0');
    botReplyInOneSecond();
    server = await createLocalServer({ port: 0, host: '127.0.0.1', botJoinsRooms: true });
    const socket = await connect(server.port);
    const inbox = collect(socket);
    socket.send(JSON.stringify({ type: 'create_room', geohash: null }));
    const created = await inbox.waitFor('room_created');
    await inbox.waitFor('participant_joined');
    socket.send(
      JSON.stringify({
        type: 'drawing_submit',
        roomId: created.roomId,
        imageData: TINY_PNG,
        imageKey: null,
      }),
    );
    // 日次の上限が 0 の設定は読まれないので、コメントは固定の仮コメントのまま
    const comment = await inbox.waitFor('ai_comment');
    expect(DEFAULT_MOCK_COMMENTS).toContain(comment.text);
    const source = readFileSync(new URL('./server.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/process\.env|@aws-sdk|bedrock-ai-host/);
  });

  it('does not let a second person get a second bot', async () => {
    botReplyInOneSecond();
    server = await createLocalServer({ port: 0, host: '127.0.0.1', botJoinsRooms: true });
    const first = await connect(server.port);
    const firstInbox = collect(first);
    first.send(JSON.stringify({ type: 'create_room', geohash: null }));
    const created = await firstInbox.waitFor('room_created');
    await firstInbox.waitFor('participant_joined'); // ボット
    const second = await connect(server.port);
    const secondInbox = collect(second);
    second.send(JSON.stringify({ type: 'join_by_code', roomCode: created.roomCode }));
    const joined = await secondInbox.waitFor('room_joined');
    expect(joined.participants).toHaveLength(3); // 1人目、ボット、2人目
    await firstInbox.waitFor('participant_joined', (m) => sameIdentity(m.participant, joined.you));
    expect(firstInbox.messages.filter((m) => m.type === 'participant_joined')).toHaveLength(2);
  });

  it('can be closed while a bot reply is waiting', async () => {
    botReplyInOneSecond();
    server = await createLocalServer({ port: 0, host: '127.0.0.1', botJoinsRooms: true });
    const socket = await connect(server.port);
    const inbox = collect(socket);
    socket.send(JSON.stringify({ type: 'create_room', geohash: null }));
    const created = await inbox.waitFor('room_created');
    await inbox.waitFor('participant_joined');
    socket.send(
      JSON.stringify({
        type: 'drawing_submit',
        roomId: created.roomId,
        imageData: TINY_PNG,
        imageKey: null,
      }),
    );
    await inbox.waitFor('ai_comment');
    await expect(server.close()).resolves.toBeUndefined(); // 保留中のタイマーが、終了を邪魔しない
    server = undefined;
  });
});
