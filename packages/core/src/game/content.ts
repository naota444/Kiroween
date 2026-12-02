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

/**
 * story のお題(プレイテスト 2)。誰でも筋を知っていて、4コマ(Beginning、Middle、Twist、Ending)で描ける
 * 昔話・寓話・童話の題名。Start のときに1つ選ぶ。
 * 入れてよいのは、著作権の切れた昔話・寓話・童話(イソップ、グリム、アンデルセン、日本の昔話など)だけ。
 * 特定の会社の映画や作品の名前、キャラクターは使わない。題名が特定の会社の映画として強く知られている話も入れない
 */
export const STORY_PROMPTS: readonly string[] = [
  'The Three Little Pigs',
  'The Tortoise and the Hare',
  'Little Red Riding Hood',
  'Goldilocks and the Three Bears',
  'Jack and the Beanstalk',
  'The Ugly Duckling',
  'The Gingerbread Man',
  'Hansel and Gretel',
  'The Boy Who Cried Wolf',
  'The Ant and the Grasshopper',
  'The Town Mouse and the Country Mouse',
  'The Lion and the Mouse',
  'The Fox and the Grapes',
  'The Three Billy Goats Gruff',
  'The Little Red Hen',
  'The Elves and the Shoemaker',
  "The Emperor's New Clothes",
  'The Golden Goose',
  'Momotaro, the Peach Boy',
  'Urashima Taro and the Turtle',
];
/** モードごとのお題の一覧。投票で競う2つのモードと、story が持つ */
export function promptsFor(mode: RoomMode): readonly string[] {
  if (mode === 'story') return STORY_PROMPTS;
  return mode === 'find_the_one' ? CONDITION_PROMPTS : THEME_PROMPTS;
}

/** 一覧から1つ選ぶ。random() は 0 以上 1 未満(範囲外は端に収める) */
export function pickPrompt(mode: RoomMode, random: () => number): string {
  const list = promptsFor(mode);
  const index = Math.min(Math.max(Math.floor(random() * list.length), 0), list.length - 1);
  return list[index] as string;
}

/** whats_this の秘密の言葉。word は出題者に見せる英語、aliases は答えとして認める別の書き方(英語と日本語) */
export type SecretWordEntry = { word: string; aliases: readonly string[] };

/** 描きやすい名詞。不適切になるものは入れない。秘密の言葉と Alias は、出題者以外へ送らない */
export const SECRET_WORDS: readonly SecretWordEntry[] = [
  { word: 'cat', aliases: ['kitty', 'ねこ', '猫'] },
  { word: 'dog', aliases: ['puppy', 'いぬ', '犬'] },
  { word: 'fish', aliases: ['さかな', '魚'] },
  { word: 'bird', aliases: ['とり', '鳥'] },
  { word: 'rabbit', aliases: ['bunny', 'うさぎ', '兎'] },
  { word: 'cow', aliases: ['うし', '牛'] },
  { word: 'pig', aliases: ['ぶた', '豚'] },
  { word: 'horse', aliases: ['うま', '馬'] },
  { word: 'elephant', aliases: ['ぞう', '象'] },
  { word: 'penguin', aliases: ['ぺんぎん'] },
  { word: 'house', aliases: ['home', 'いえ', '家'] },
  { word: 'tree', aliases: ['き', '木'] },
  { word: 'flower', aliases: ['はな', '花'] },
  { word: 'sun', aliases: ['たいよう', '太陽'] },
  { word: 'moon', aliases: ['つき', '月'] },
  { word: 'star', aliases: ['ほし', '星'] },
  { word: 'cloud', aliases: ['くも', '雲'] },
  { word: 'rain', aliases: ['あめ', '雨'] },
  { word: 'mountain', aliases: ['やま', '山'] },
  { word: 'car', aliases: ['automobile', 'くるま', '車'] },
  { word: 'bicycle', aliases: ['bike', 'じてんしゃ', '自転車'] },
  { word: 'train', aliases: ['でんしゃ', '電車'] },
  { word: 'airplane', aliases: ['plane', 'ひこうき', '飛行機'] },
  { word: 'boat', aliases: ['ship', 'ふね', '船'] },
  { word: 'umbrella', aliases: ['かさ', '傘'] },
  { word: 'apple', aliases: ['りんご', '林檎'] },
  { word: 'banana', aliases: ['ばなな'] },
  { word: 'strawberry', aliases: ['いちご', '苺'] },
  { word: 'pizza', aliases: ['ぴざ'] },
  { word: 'cake', aliases: ['けーき'] },
  { word: 'ice cream', aliases: ['あいす', 'あいすくりーむ'] },
  { word: 'bread', aliases: ['ぱん'] },
  { word: 'egg', aliases: ['たまご', '卵'] },
  { word: 'clock', aliases: ['watch', 'とけい', '時計'] },
  { word: 'key', aliases: ['かぎ', '鍵'] },
  { word: 'book', aliases: ['ほん', '本'] },
  { word: 'chair', aliases: ['いす', '椅子'] },
  { word: 'bed', aliases: ['べっど'] },
  { word: 'door', aliases: ['どあ', '扉'] },
  { word: 'window', aliases: ['まど', '窓'] },
  { word: 'glasses', aliases: ['spectacles', 'めがね', '眼鏡'] },
  { word: 'hat', aliases: ['ぼうし', '帽子'] },
  { word: 'shoe', aliases: ['くつ', '靴'] },
  { word: 'bag', aliases: ['かばん', '鞄'] },
  { word: 'guitar', aliases: ['ぎたー'] },
  { word: 'piano', aliases: ['ぴあの'] },
  { word: 'phone', aliases: ['telephone', 'でんわ', '電話'] },
  { word: 'camera', aliases: ['かめら'] },
  { word: 'robot', aliases: ['ろぼっと'] },
  { word: 'rocket', aliases: ['ろけっと'] },
  { word: 'heart', aliases: ['はーと'] },
  { word: 'snowman', aliases: ['ゆきだるま', '雪だるま'] },
  { word: 'castle', aliases: ['しろ', '城'] },
  { word: 'bridge', aliases: ['はし', '橋'] },
  { word: 'fire', aliases: ['flame', 'ひ', '火'] },
  { word: 'cup', aliases: ['mug', 'こっぷ', '湯のみ'] },
  { word: 'spoon', aliases: ['すぷーん'] },
];

/** 秘密の言葉を1つ選ぶ。random() は 0 以上 1 未満(範囲外は端に収める) */
export function pickSecretWord(random: () => number): SecretWordEntry {
  const index = Math.min(
    Math.max(Math.floor(random() * SECRET_WORDS.length), 0),
    SECRET_WORDS.length - 1,
  );
  return SECRET_WORDS[index] as SecretWordEntry;
}
