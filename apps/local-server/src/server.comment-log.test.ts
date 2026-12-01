import type { ServerMessage } from '@doodle-nearby/core';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createLocalServer, type LocalServer } from './server.js';

let server: LocalServer | undefined;
const sockets: WebSocket[] = [];
afterEach(async () => {
  for (const s of sockets.splice(0)) s.terminate();
  await server?.close();
  server = undefined;
});

describe('createLocalServer: ログに答えの文章を出さない', () => {
  it('comment_submit の本文は、受け付けても断られても、ログに残らない', async () => {
    const lines: string[] = [];
    server = await createLocalServer({
      port: 0,
      host: '127.0.0.1',
      logger: { info: (l) => lines.push(l), error: (l) => lines.push(l) },
    });
    const socket = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
    sockets.push(socket);
    const messages: ServerMessage[] = [];
    socket.on('message', (d) => messages.push(JSON.parse(String(d)) as ServerMessage));
    await new Promise<void>((resolve, reject) => {
      socket.once('open', () => resolve());
      socket.once('error', reject);
    });
    socket.send(JSON.stringify({ type: 'create_room', geohash: null }));
    for (let i = 0; i < 80 && !messages.some((m) => m.type === 'room_created'); i++) {
      await new Promise((r) => setTimeout(r, 25));
    }
    const created = messages.find((m) => m.type === 'room_created');
    if (created?.type !== 'room_created') throw new Error('no room');
    const secretText = 'zebra-secret-answer';
    socket.send(
      JSON.stringify({ type: 'comment_submit', roomId: created.roomId, text: secretText }),
    );
    for (let i = 0; i < 80 && !messages.some((m) => m.type === 'error'); i++) {
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(messages.some((m) => m.type === 'error')).toBe(true);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('\n')).not.toContain(secretText);
  });
});
