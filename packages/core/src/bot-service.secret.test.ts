import { describe, expect, it } from 'vitest';
import { createBotHarness, FakeAiHost, makePngBase64 } from './bot-test-support.js';
import type { ServerMessage } from './messages.js';

const png = makePngBase64(8, 8);

describe('秘密の言葉は出題者以外に届かない (Property 12)', () => {
  it('whats_this: AI 司会者が答えを言いそうな状況でも、正解前に非出題者へ秘密の言葉も別名も届かない', async () => {
    const aiHost = new FakeAiHost();
    const h = createBotHarness({ withGame: true, enabledModes: ['whats_this'], aiHost });
    const a = h.client('a');
    const b = h.client('b');
    const c = h.client('c');
    const d = h.client('d');
    await a.send({ type: 'create_room', geohash: null });
    const created = a.received().find((m) => m.type === 'room_created');
    if (created?.type !== 'room_created') throw new Error('no room');
    const { roomId, roomCode } = created;
    await b.send({ type: 'join_by_code', roomCode });
    // whats_this は人が3人以上で始まる(プレイテスト 2)
    await d.send({ type: 'join_by_code', roomCode });
    await a.send({ type: 'game_start', roomId });
    const game = (await h.store.getRoomById(roomId))?.game;
    if (game?.phase !== 'playing' || game.mode !== 'whats_this') throw new Error('not whats_this');
    aiHost.result = { ok: true, unsafe: false, comment: game.secretWord, subject: 'cat' };
    // 途中参加の観戦者も含める
    await c.send({ type: 'join_by_code', roomCode });
    const clients = [a, b, c, d];
    const drawer = clients.find((cl) => cl.received().some((m) => m.type === 'game_secret'));
    if (!drawer) throw new Error('no drawer');
    await drawer.send({ type: 'drawing_submit', roomId, imageData: png, imageKey: null });
    const others = clients.filter((cl) => cl !== drawer);
    const words = [game.secretWord, ...game.aliases].map((w) => `"${w}"`);
    const received: ServerMessage[] = others.flatMap((cl) => cl.received());
    for (const m of received) {
      expect(m.type).not.toBe('game_secret');
      expect(m.type).not.toBe('ai_comment');
      const json = JSON.stringify(m);
      // identity のアイコン名と同じ言葉は除き、「word」「comment」など言葉を運ぶ欄だけを調べる
      for (const w of words) {
        expect(json).not.toContain(`"word":${w}`);
        expect(json).not.toContain(`"text":${w}`);
        expect(json).not.toContain(`"comment":${w}`);
      }
    }
    expect(aiHost.calls).toHaveLength(0);
  });
});
