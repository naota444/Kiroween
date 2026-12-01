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

  // Room modes (banner under the room header)
  modes: {
    theme_contest: {
      name: 'Theme Contest',
      rule: 'Everyone draws the same topic. Vote for the best one.',
    },
    picture_chain: {
      name: 'Picture Chain',
      rule: 'Name the last picture, then draw a word that starts with its last letter.',
    },
    whats_this: {
      name: "What's This?",
      rule: 'One person draws a secret word. Everyone else guesses it.',
    },
    story: {
      name: 'Story Time',
      rule: 'Take turns drawing one panel each to tell a story.',
    },
    find_the_one: {
      name: 'Find the One',
      rule: 'Everyone draws something that fits the same clue. Vote for the best fit.',
    },
  },
  // Canvas / drawing
  send: 'Send',
  erase: 'Erase',
  fill: 'Fill',
  clear: 'Clear',
  drawSomethingFirst: 'Draw something first.',
  drawingNotSent: "Your drawing wasn't sent. Please try again.",
  cantShowDrawing: "Can't show this drawing",

  // Connection
  connectionLost: 'The connection was lost.',
  backToStart: 'Back to start',

  // Layout warning
  turnPhoneUpright: 'Please turn your phone upright.',
} as const;
