import type { RoomMode } from '../room-modes.js';

/** theme_contest のお題(英語の短い名詞句)。Start のときに1つ選ぶ */
export const THEME_PROMPTS: readonly string[] = [
  'a cat',
  'a dog',
  'a house',
  'a tree',
  'a flower',
  'a car',
  'a bicycle',
  'a boat',
  'an airplane',
  'a train',
  'a robot',
  'a fish',
  'a bird',
  'a rabbit',
  'a sun',
  'a moon',
  'a star',
  'a cloud',
  'a mountain',
  'a river',
  'an umbrella',
  'a cup of tea',
  'a pizza',
  'a cake',
  'an apple',
  'a banana',
  'a clock',
  'a guitar',
  'a balloon',
  'a snowman',
  'a castle',
  'a rocket',
];

/** find_the_one の条件(英語の短い句)。Start のときに1つ選ぶ */
export const CONDITION_PROMPTS: readonly string[] = [
  'something round',
  'something soft',
  'something tiny',
  'something huge',
  'something sweet',
  'something fast',
  'something slow',
  'something you can wear',
  'something you can eat',
  'something that flies',
  'something that swims',
  'something with wheels',
  'something with legs',
  'something you find in a kitchen',
  'something you find at a park',
  'something you see at night',
  'something you see in summer',
  'something you take on a trip',
  'something that makes you smile',
  'something that makes you sleepy',
  'something shiny',
  'something you can hold with one hand',
];

/** モードごとのお題の一覧。投票で競う2つのモードだけが持つ */
export function promptsFor(mode: RoomMode): readonly string[] {
  return mode === 'find_the_one' ? CONDITION_PROMPTS : THEME_PROMPTS;
}

/** 一覧から1つ選ぶ。random() は 0 以上 1 未満(範囲外は端に収める) */
export function pickPrompt(mode: RoomMode, random: () => number): string {
  const list = promptsFor(mode);
  const index = Math.min(Math.max(Math.floor(random() * list.length), 0), list.length - 1);
  return list[index] as string;
}
