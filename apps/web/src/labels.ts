/** UI labels – English only */
export const LABELS = {
  // Entry screen
  findingRooms: 'Finding rooms near you\u2026',
  noRoomsNearby: 'No rooms nearby yet.',
  createNewRoom: 'Create a new room',
  joinWithCode: 'Join with room code',
  sameSpot: 'Same spot',
  nearby: 'Nearby',
  full: 'Full',

  // Keypad
  join: 'Join',
  back: 'Back',

  // Room screen
  leave: 'Leave',
  stay: 'Stay',
  waitingForOthers: 'Waiting for others',
  inGame: 'In game',
  // Game (lobby, turns, result)
  lobbyBanner: 'The game is chosen when someone presses Start.',
  start: 'Start',
  needPlayers: 'Need 2 or more players. Open this room in another tab or device.',
  yourTurn: 'Your turn',
  waitingFor: 'Waiting for',
  watching: 'A game is in progress. You are watching.',
  skip: 'Skip',
  timeLeft: 'Time left',
  drawPrompt: 'Draw:',
  isDrawing: 'is drawing\u2026',
  aiReading: 'The AI is looking at the drawing\u2026',
  turnOf: 'Turn',
  tapToVote: 'Tap a drawing in the upper screen, then vote.',
  votes: 'Votes',
  judging: 'The AI judge is deciding\u2026',
  vote: 'Vote for this',
  close: 'Close',
  enlargedDrawing: 'Enlarged drawing',
  winner: 'Winner',
  tie: 'Tie',
  noWinner: 'No winner this time.',
  storyResultTitle: 'The story',
  storyPrompt: 'Story:',
  isDrawingPanel: 'is drawing panel',
  previousPanel: 'Previous panel',
  skippedPanel: 'Skipped',

  // Room modes (banner under the room header)
  modes: {
    theme_contest: {
      icon: '\u{1F3C6}',
      name: 'Theme Contest',
      rule: 'Everyone draws the same topic. Vote for the best one.',
    },
    picture_chain: {
      icon: '\u{1F517}',
      name: 'Picture Chain',
      rule: `Draw only. The AI reads each drawing as a word. It's a word chain (Japanese "shiritori"): your word must start with the last letter of the word before.`,
    },
    whats_this: {
      icon: '\u2753',
      name: "What's This?",
      rule: 'One person draws a secret word. Everyone else guesses it.',
    },
    story: {
      icon: '\u{1F4D6}',
      name: 'Story Time',
      rule: 'Take turns drawing one panel each to tell a story.',
    },
    find_the_one: {
      icon: '\u{1F50D}',
      name: 'Find the One',
      rule: 'Everyone draws something that fits the same clue. Vote for the best fit.',
    },
  },
  // Canvas / drawing
  send: 'Send',
  erase: 'Erase',
  fill: 'Fill',
  clear: 'Clear',
  undo: 'Undo', // 1つ戻る(local-prototype 要件 2.14)。ボタンは undoIcon を出し、この文言は aria-label
  undoIcon: '\u21b6',
  drawSomethingFirst: 'Draw something first.',
  drawingNotSent: "Your drawing wasn't sent. Please try again.",
  cantShowDrawing: "Can't show this drawing",

  // Connection
  connectionLost: 'The connection was lost.',
  backToStart: 'Back to start',

  // Layout warning
  turnPhoneUpright: 'Please turn your phone upright.',
} as const;

/** コマの名前つきの見出し。例: "Panel 3 of 4: Twist"(段階の名前がなければ "Panel 3 of 4") */
export function panelCount(round: number, rounds: number, label: string | null): string {
  const base = `${round}/${rounds}`;
  return label === null || label === '' ? base : `${base} ${label}`;
}

/** 待つ人への文の後ろの部分。例: "3: Twist"(名札のあとに、`is drawing panel` に続けて出す) */
export function panelShort(round: number, label: string | null): string {
  return label === null || label === '' ? `${round}` : `${round}: ${label}`;
}
