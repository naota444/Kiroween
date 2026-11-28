// 公開 URL に対するスモークテスト(手動)。CI でも `npm test` でも動かさない。
// 使い方: npm run smoke -- https://<PublicUrl のホスト>
import WebSocket from 'ws';

const STEP_TIMEOUT_MS = 10_000;
// 1×1 の PNG(base64)
const TINY_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';

type Msg = { type: string; [key: string]: unknown };

class Client {
  private readonly buffer: Msg[] = [];
  private waiter: (() => void) | null = null;
  private constructor(
    readonly name: string,
    private readonly socket: WebSocket,
  ) {
    socket.on('message', (data) => {
      try {
        this.buffer.push(JSON.parse(data.toString()) as Msg);
      } catch {
        // JSON でないメッセージは無視する
      }
      this.waiter?.();
    });
  }

  static connect(name: string, url: string): Promise<Client> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url);
      const timer = setTimeout(() => {
        socket.terminate();
        reject(new Error(`connection timed out after ${STEP_TIMEOUT_MS} ms`));
      }, STEP_TIMEOUT_MS);
      socket.once('open', () => {
        clearTimeout(timer);
        resolve(new Client(name, socket));
      });
      socket.once('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
  }

  send(message: Msg): void {
    this.socket.send(JSON.stringify(message));
  }

  /** 指定した型の最初のメッセージを待つ(ほかの型のメッセージは読み飛ばす) */
  async waitFor(type: string): Promise<Msg> {
    const deadline = Date.now() + STEP_TIMEOUT_MS;
    for (;;) {
      const index = this.buffer.findIndex((m) => m.type === type);
      if (index >= 0) return this.buffer.splice(index, 1)[0] as Msg;
      const errorIndex = this.buffer.findIndex((m) => m.type === 'error');
      if (errorIndex >= 0) {
        const error = this.buffer.splice(errorIndex, 1)[0] as Msg;
        throw new Error(`${this.name} received an error message: ${String(error['code'])}`);
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error(`${this.name} did not receive "${type}" in time`);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, remaining);
        this.waiter = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      this.waiter = null;
    }
  }

  close(): void {
    this.socket.close();
  }
}

function usage(): never {
  console.error('Usage: npm run smoke -- https://<public-url-host>');
  process.exit(1);
}

function wsUrlFrom(arg: string | undefined): string {
  if (arg === undefined || !arg.startsWith('https://')) usage();
  let url: URL;
  try {
    url = new URL(arg);
  } catch {
    return usage();
  }
  return `wss://${url.host}/ws`;
}

async function main(): Promise<void> {
  const wsUrl = wsUrlFrom(process.argv[2]);
  const clients: Client[] = [];
  let step = 'start';
  try {
    step = 'connect client A and client B';
    const a = await Client.connect('A', wsUrl);
    clients.push(a);
    const b = await Client.connect('B', wsUrl);
    clients.push(b);

    step = 'A: create_room -> room_created';
    a.send({ type: 'create_room', geohash: null });
    const created = await a.waitFor('room_created');
    const roomId = String(created['roomId']);
    const roomCode = String(created['roomCode']);
    await a.waitFor('room_joined');

    step = 'B: join_by_code -> room_joined (A receives participant_joined)';
    b.send({ type: 'join_by_code', roomCode });
    await b.waitFor('room_joined');
    await a.waitFor('participant_joined');

    step = 'A: drawing_submit -> both receive drawing_added';
    a.send({ type: 'drawing_submit', roomId, imageData: TINY_PNG, imageKey: null });
    await Promise.all([a.waitFor('drawing_added'), b.waitFor('drawing_added')]);

    step = 'both: leave -> room_left';
    a.send({ type: 'leave', roomId });
    b.send({ type: 'leave', roomId });
    await Promise.all([a.waitFor('room_left'), b.waitFor('room_left')]);

    console.log('Smoke test passed.');
  } catch (err) {
    console.error(`Smoke test FAILED at step: ${step}`);
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  } finally {
    for (const client of clients) client.close();
  }
}

await main();
