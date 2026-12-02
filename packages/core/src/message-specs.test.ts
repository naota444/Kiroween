import { describe, expect, it } from 'vitest';
import { MESSAGE_SPECS } from './message-specs.js';

describe('MESSAGE_SPECS', () => {
  it('lists all 24 message types', () => {
    expect(MESSAGE_SPECS.map((s) => s.typeName).sort()).toEqual(
      [
        'AiCard',
        'AiComment',
        'AiPrompt',
        'CommentAdded',
        'CommentSubmit',
        'CreateRoom',
        'DrawingAdded',
        'DrawingSubmit',
        'ErrorMessage',
        'GameSecret',
        'GameSkip',
        'GameStart',
        'GameStay',
        'GameState',
        'Join',
        'JoinByCode',
        'Leave',
        'ParticipantJoined',
        'ParticipantLeft',
        'RoomCreated',
        'RoomJoined',
        'RoomLeft',
        'RoomList',
        'VoteSubmit',
      ].sort(),
    );
  });
});
