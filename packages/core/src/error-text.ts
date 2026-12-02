import type { ErrorCode } from './messages.js';

/** エラーコードごとの、利用者へ送る英語の文言 */
export const ERROR_TEXT: Record<ErrorCode, string> = {
  invalid_json: 'The message is not valid JSON.',
  unknown_type: 'Unknown message type.',
  missing_field: 'A required field is missing.',
  invalid_field: 'A field has an invalid value.',
  message_too_large: 'The message is too large.',
  room_not_found: 'Room not found.',
  room_full: 'The room is full.',
  internal_error: 'Internal error.',
  rate_limited: 'You are sending too fast.',
  comment_blocked: 'That comment cannot be used.',
  wrong_phase: 'That action is not available right now.',
  invalid_word: 'That word cannot be used.',
  not_enough_players: 'Need 2 or more players to start.',
  game_in_progress: 'A game is in progress. You can join when it ends.',
};
