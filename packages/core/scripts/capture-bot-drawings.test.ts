import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makePngBase64, makePngBytes } from '../src/bot-test-support.js';
import {
  DEFAULT_OUT_DIR,
  DEFAULT_URL,
  capture,
  captureFileName,
  createCaptureState,
  handleCaptureMessage,
  parseCaptureArgs,
  scanOutDir,
  type Identity,
  type SocketLike,
} from './capture-bot-drawings.js';

const ME: Identity = { color: 'red', icon: 'cat' };
const FRIEND: Identity = { color: 'blue', icon: 'dog' };
const OTHER: Identity = { color: 'green', icon: 'fox' };

const joined = (roomId = 'room-1', you: Identity = ME) => ({
  type: 'room_joined',
  roomId,
  roomCode: '1234',
  you,
  participants: [FRIEND, you],
});

const drawingAdded = (imageData: string | null, sender: Identity, seq = 1, roomId = 'room-1') => ({
  type: 'drawing_added',
  roomId,
  drawingId: `d${seq}`,
  seq,
  sender,
  imageData,
  imageKey: imageData === null ? 'some-key' : null,
});

function readyState(options: Parameters<typeof createCaptureState>[0] = {}) {
  const state = createCaptureState(options);
  handleCaptureMessage(state, joined());
  return state;
}

describe('handleCaptureMessage', () => {
  it('saves a drawing from another person, numbering the files in order', () => {
    const state = readyState();
    const a = makePngBase64(8, 8);
    const b = makePngBase64(9, 8);
    expect(handleCaptureMessage(state, drawingAdded(a, FRIEND, 1))).toEqual({
      kind: 'save',
      fileName: '001.png',
      imageData: a,
    });
    expect(handleCaptureMessage(state, drawingAdded(b, FRIEND, 2))).toEqual({
      kind: 'save',
      fileName: '002.png',
      imageData: b,
    });
  });

  it('continues the numbers after the files that already exist', () => {
    const state = readyState({ maxNumber: 7 });
    const action = handleCaptureMessage(state, drawingAdded(makePngBase64(), FRIEND));
    expect(action).toMatchObject({ kind: 'save', fileName: '008.png' });
  });

  it('does not save a drawing that has only an image key', () => {
    const state = readyState();
    expect(handleCaptureMessage(state, drawingAdded(null, FRIEND))).toMatchObject({
      kind: 'skip',
      reason: 'image_key',
    });
    // 番号は進まない
    expect(handleCaptureMessage(state, drawingAdded(makePngBase64(), FRIEND))).toMatchObject({
      fileName: '001.png',
    });
  });

  it("does not save the script's own drawings", () => {
    const state = readyState();
    expect(handleCaptureMessage(state, drawingAdded(makePngBase64(), ME))).toMatchObject({
      kind: 'skip',
      reason: 'own',
    });
  });

  it('does not save drawings from an identity given with --skip', () => {
    const state = readyState({ skip: [OTHER] });
    expect(handleCaptureMessage(state, drawingAdded(makePngBase64(), OTHER))).toMatchObject({
      kind: 'skip',
      reason: 'skipped_identity',
    });
    expect(handleCaptureMessage(state, drawingAdded(makePngBase64(), FRIEND))).toMatchObject({
      kind: 'save',
    });
  });

  it('does not save a drawing that is the same as a picture already in the folder (a bot copy)', () => {
    const botCopy = makePngBase64(20, 20);
    const state = readyState({ known: new Set([botCopy]) });
    expect(handleCaptureMessage(state, drawingAdded(botCopy, OTHER))).toMatchObject({
      kind: 'skip',
      reason: 'known',
    });
  });

  it('does not save the same picture twice in one run', () => {
    const state = readyState();
    const picture = makePngBase64(12, 12);
    expect(handleCaptureMessage(state, drawingAdded(picture, FRIEND, 1))).toMatchObject({
      kind: 'save',
    });
    expect(handleCaptureMessage(state, drawingAdded(picture, FRIEND, 2))).toMatchObject({
      kind: 'skip',
      reason: 'known',
    });
  });

  it('does not save data that is not a PNG', () => {
    const state = readyState();
    const text = Buffer.from('hello, this is not a picture').toString('base64');
    expect(handleCaptureMessage(state, drawingAdded(text, FRIEND))).toMatchObject({
      kind: 'skip',
      reason: 'not_png',
    });
  });

  it('ignores drawings before room_joined and drawings of another room', () => {
    const state = createCaptureState({});
    expect(handleCaptureMessage(state, drawingAdded(makePngBase64(), FRIEND))).toEqual({
      kind: 'ignore',
    });
    handleCaptureMessage(state, joined('room-1'));
    expect(handleCaptureMessage(state, drawingAdded(makePngBase64(), FRIEND, 1, 'room-2'))).toEqual(
      { kind: 'ignore' },
    );
  });

  it('reports an error message from the server as a failure', () => {
    const state = createCaptureState({});
    expect(
      handleCaptureMessage(state, {
        type: 'error',
        code: 'room_not_found',
        message: 'Room not found.',
      }),
    ).toEqual({
      kind: 'fail',
      reason: 'the server returned an error (room_not_found): Room not found.',
    });
  });

  it.each([
    { type: 'participant_joined' },
    { type: 'ai_comment', roomId: 'room-1', text: 'Nice!' },
    { type: 'room_list', rooms: [] },
    { type: 5 },
    'text',
    null,
    42,
  ])('ignores other messages: %j', (message) => {
    expect(handleCaptureMessage(readyState(), message)).toEqual({ kind: 'ignore' });
  });
});

describe('captureFileName and scanOutDir', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'capture-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('names files with three digits', () => {
    expect(captureFileName(1)).toBe('001.png');
    expect(captureFileName(42)).toBe('042.png');
    expect(captureFileName(1000)).toBe('1000.png');
  });

  it('starts at 1 in an empty or missing folder', () => {
    expect(scanOutDir(dir)).toEqual({ known: new Set(), maxNumber: 0 });
    expect(scanOutDir(path.join(dir, 'missing')).maxNumber).toBe(0);
  });

  it('uses the largest numeric name and ignores other names for the number', () => {
    const picture = makePngBytes(8, 8);
    writeFileSync(path.join(dir, '003.png'), picture);
    writeFileSync(path.join(dir, 'cat.png'), makePngBytes(9, 9));
    writeFileSync(path.join(dir, 'manifest.json'), '{}');
    const { known, maxNumber } = scanOutDir(dir);
    expect(maxNumber).toBe(3);
    expect(known.has(picture.toString('base64'))).toBe(true);
    expect(known.has(makePngBytes(9, 9).toString('base64'))).toBe(true);
    expect(known.size).toBe(2);
  });
});

describe('parseCaptureArgs', () => {
  it('reads a room code with the defaults', () => {
    expect(parseCaptureArgs(['1234'])).toEqual({
      ok: true,
      args: { roomCode: '1234', url: DEFAULT_URL, skip: [], outDir: DEFAULT_OUT_DIR },
    });
  });

  it('reads --url, --skip (more than once) and --out', () => {
    const result = parseCaptureArgs([
      '0007',
      '--url',
      'wss://example.test/ws',
      '--skip',
      'red:cat',
      '--skip',
      'blue:owl',
      '--out',
      'somewhere',
    ]);
    expect(result).toEqual({
      ok: true,
      args: {
        roomCode: '0007',
        url: 'wss://example.test/ws',
        skip: [
          { color: 'red', icon: 'cat' },
          { color: 'blue', icon: 'owl' },
        ],
        outDir: path.resolve('somewhere'),
      },
    });
  });

  it.each([
    [[], /room code/],
    [['12'], /room code/],
    [['12345'], /room code/],
    [['abcd'], /room code/],
    [['1234', '5678'], /unexpected argument/],
    [['1234', '--url', 'http://x'], /--url must start with ws/],
    [['1234', '--url'], /--url needs a value/],
    [['1234', '--skip', 'red'], /--skip must be/],
    [['1234', '--skip', 'red:cat:x'], /--skip must be/],
    [['1234', '--skip', 'pink2:cat'], /--skip must be/],
    [['1234', '--skip', 'red:unicorn'], /--skip must be/],
    [['1234', '--out'], /--out needs a value/],
    [['1234', '--nope'], /unknown option/],
  ])('rejects %j', (argv, message) => {
    const result = parseCaptureArgs(argv);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(message);
  });
});

// ---- 偽のソケットで、接続から保存までを通して試す(実際のサーバーには接続しない)----

class FakeSocket implements SocketLike {
  readonly sent: string[] = [];
  closed = false;
  private readonly listeners = new Map<string, ((event: { data?: unknown }) => void)[]>();
  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    this.closed = true;
  }
  addEventListener(type: string, listener: (event: { data?: unknown }) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  emit(type: string, data?: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) listener({ data });
  }
  message(value: unknown): void {
    this.emit('message', JSON.stringify(value));
  }
}

describe('capture', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'capture-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function start(extra: { skip?: Identity[] } = {}) {
    const socket = new FakeSocket();
    const controller = new AbortController();
    const lines: string[] = [];
    const errors: string[] = [];
    const urls: string[] = [];
    const done = capture({
      roomCode: '1234',
      url: 'ws://test/ws',
      skip: extra.skip ?? [],
      outDir: dir,
      signal: controller.signal,
      createSocket: (url) => {
        urls.push(url);
        return socket;
      },
      log: (line) => lines.push(line),
      logError: (line) => errors.push(line),
    });
    return { socket, controller, lines, errors, urls, done };
  }

  it('joins by code, saves other people drawings, never touches manifest.json, and stops on abort', async () => {
    const manifest = '{ "001.png": "cat" }\n';
    writeFileSync(path.join(dir, 'manifest.json'), manifest);
    const botCopy = makePngBytes(30, 30);
    writeFileSync(path.join(dir, '001.png'), botCopy);
    const { socket, controller, lines, errors, urls, done } = start();

    socket.emit('open');
    expect(urls).toEqual(['ws://test/ws']);
    expect(JSON.parse(socket.sent[0] as string)).toEqual({
      type: 'join_by_code',
      roomCode: '1234',
    });

    const mine = makePngBase64(8, 8);
    const theirs = makePngBase64(9, 9);
    socket.message(joined());
    socket.message(drawingAdded(theirs, FRIEND, 1));
    socket.message(drawingAdded(botCopy.toString('base64'), OTHER, 2)); // ボットの絵(assets のコピー)
    socket.message(drawingAdded(mine, ME, 3)); // 自分の絵
    socket.message(drawingAdded(null, FRIEND, 4)); // imageKey だけ
    controller.abort();

    expect(await done).toBe(0);
    expect(errors).toEqual([]);
    expect(readdirSync(dir).sort()).toEqual(['001.png', '002.png', 'manifest.json']);
    expect(readFileSync(path.join(dir, '002.png')).toString('base64')).toBe(theirs);
    expect(readFileSync(path.join(dir, 'manifest.json'), 'utf8')).toBe(manifest);
    expect(socket.closed).toBe(true);
    expect(lines).toContain('Saved 002.png');
    expect(lines).toContain('  "002.png": "<subject>"');
  });

  it('applies --skip', async () => {
    const { socket, controller, done } = start({ skip: [OTHER] });
    socket.emit('open');
    socket.message(joined());
    socket.message(drawingAdded(makePngBase64(8, 8), OTHER, 1));
    socket.message(drawingAdded(makePngBase64(9, 9), FRIEND, 2));
    controller.abort();
    await done;
    expect(readdirSync(dir)).toEqual(['001.png']);
    expect(readFileSync(path.join(dir, '001.png')).toString('base64')).toBe(makePngBase64(9, 9));
  });

  it('fails with the reason when the room does not exist', async () => {
    const { socket, errors, done } = start();
    socket.emit('open');
    socket.message({ type: 'error', code: 'room_not_found', message: 'Room not found.' });
    expect(await done).toBe(1);
    expect(errors[0]).toContain('room_not_found');
    expect(readdirSync(dir)).toEqual([]);
    expect(socket.closed).toBe(true);
  });

  it('fails when the connection is lost or cannot be made', async () => {
    const lost = start();
    lost.socket.emit('open');
    lost.socket.message(joined());
    lost.socket.emit('close');
    expect(await lost.done).toBe(1);
    expect(lost.errors).toEqual(['The connection was closed.']);

    const refused = start();
    refused.socket.emit('error');
    expect(await refused.done).toBe(1);
    expect(refused.errors[0]).toContain('Cannot connect to ws://test/ws');
  });

  it('does not create the folder or any file when nothing is saved', async () => {
    const missing = path.join(dir, 'new-folder');
    const socket = new FakeSocket();
    const controller = new AbortController();
    const done = capture({
      roomCode: '1234',
      url: 'ws://test/ws',
      skip: [],
      outDir: missing,
      signal: controller.signal,
      createSocket: () => socket,
      log: () => undefined,
      logError: () => undefined,
    });
    socket.emit('open');
    socket.message(joined());
    socket.message(drawingAdded(null, FRIEND));
    controller.abort();
    expect(await done).toBe(0);
    expect(existsSync(missing)).toBe(false);
  });
});
