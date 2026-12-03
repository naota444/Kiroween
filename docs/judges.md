# Trying Doodle Nearby (for judges)

Doodle Nearby lets people who are near each other, and have never met, talk with hand-drawn pictures only. There is no text chat, no sign-up, no sound and no camera.

## Public URL

**https://d329xriydisdnk.cloudfront.net**

The URL is free to use and stays available through the judging period. It works in a current browser, on a phone or on a PC. On a phone, hold the device upright; if you turn it sideways, the app asks you to turn it upright. On a PC, the app appears as a portrait-shaped screen, up to 430 px wide, in the middle of the window.

## Try it with one device

1. Open the public URL.
2. When the browser asks for your location, either answer works.
   - **Allow:** the app uses only a coarse area (about 1 km), never your exact position, and sends only that coarse area to the server.
   - **Deny:** you can still use the app by creating a room, or by joining a room with its 4-digit code.
3. Create a new room. The app shows the room's 4-digit code.
4. Draw something with your finger or mouse on the drawing area (the lower screen).
5. Press **Send**. The drawing appears on the shared board (the upper screen) for everyone in the room.
   With one device you can draw and send, and that is all. The AI works only inside the games, so try the games in two browser tabs or on two devices (see below).

## The AI

An AI model (Amazon Bedrock) has two roles, both inside the games: a judge for tied votes in "Theme contest" and a reader for "Picture chain" (see below). Both count toward one daily limit of 2,000 calls for all rooms together. Each waits at most 8 seconds for an answer, and nothing is retried. The AI never writes comments about your drawings.

There is no bot participant: everyone in a room is a person. The mini-games need two or more people, so try them in two browser tabs or on two devices (see below).

## Try it with two devices or two browser tabs

1. On the first device, create a room and note its 4-digit code.
2. On the second device (or in a second tab), open the public URL and join the room with that code. If both devices allow location and are in the same area, the room may also show up in the nearby room list.
3. Draw and send on either device. The drawing appears on both screens.

## Mini-games

Each game is short. Someone in the room presses **Start**, and the app picks one of four games at random. "What's this?" needs three or more people, so with two people the app picks one of the other three games. Before that, the upper screen says the game is chosen when someone presses Start. After it, the upper screen shows the game's name and a one-line rule. After a game, the room can play another one (see "After a game" below).

### How to try the games

- A game needs **two or more people**. With one person in the room, **Start** cannot be pressed, and the app shows "Need 2 or more players. Open this room in another tab or device."
- To try a game, open the public URL in **two browser tabs** (or on two devices). Create a room in one tab, then join it with its 4-digit code in the other. Then press **Start**. To try "What's this?" as well, use **three** tabs or devices.
- With one device you can only draw and send. The AI judge and the AI reader work inside the games, so they need two tabs or two devices.

### The four games

| Game          | How it is played                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Theme contest | Everyone draws the same theme (for example, "a cat"). Then everyone votes for the best drawing. You can vote for your own drawing too, and each person has one vote. Most votes win.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Picture chain | You only draw; you never type a word first. After each drawing, an AI reads it as an English word, and the next player waits a moment while it does. The next player sees the previous drawing and draws something that continues a word chain: the word of your drawing must start with the last letter of the word before. The AI's word is hidden while the game runs. The game ends when a drawing does not fit, when the AI reads the same word as an earlier drawing, or when the turn limit is reached (2 players: 6 turns, 3 players: 9, 4 or more players: twice the number of players). Nobody types anything: the result appears right away. If the AI cannot read a drawing, or is not available, the drawing counts as fitting and the game goes on.                                                                                                                                                                                        |
| What's this?  | Needs three or more people. One player secretly gets a word and draws it. The others type guesses. The guesses float across the picture, and they also stay in a list under the picture, with who sent each one, so everyone can see who answered what. The first correct guess wins the round and is marked in the list; the guesser and the drawer each get 1 point. The list of a round stays on screen while the next drawer draws. While you wait, for the guesses of others or for someone else to draw, the lower screen shrinks to one status line, and the last answer, the list and the drawings scroll together as one page on the upper screen (this is the same in every game). After the game, the result screen shows the lists of every round, one after another under "Round 1", "Round 2" and so on, below the winners and the scores, so you can scroll through every answer. The drawer changes each round, and the most points win. |
| Story         | When the game starts, one story prompt is chosen and shown to everyone. The prompts are well-known old folk tales and fairy tales, such as "The Three Little Pigs" or "The Tortoise and the Hare", so everyone knows what to draw. Each player draws one panel, in turn. There are as many panels as the larger of 4 and the number of players, so with fewer than 4 players the turns repeat (two players draw A, B, A, B). The panels are labeled Beginning, Middle, Twist and Ending, and together they make one story.                                                                                                                                                                                                                                                                                                                                                                                                                               |

With two players, "Story", "Theme contest" and "Picture chain" can be played to the end. In "Theme contest", if the two players vote for different drawings, the votes tie one to one. If a "What's this?" game drops to two players because someone leaves, it goes on to the end.

**Results.** When a game ends, the upper screen shows the winners and the points (or a short summary, such as the story prompt or the number of turns and why the chain ended), and below it the details, such as the drawings, the votes and the answer lists. Everything under the room header scrolls as one page, so you can see all of it.

**Ties.** If the most votes are tied, an AI judge (Amazon Bedrock) looks at the tied drawings only, picks one winner and shows a one-line reason in English. The judge is given only the theme and the tied drawings (up to 8), never names or votes. If the judge cannot be used (it fails, takes too long, or the daily limit for AI calls is reached), the tie stands and everyone who tied wins. The judge sends no other comment.

**Picture chain and the AI.** After each drawing in "Picture chain", an AI model (Amazon Bedrock) looks at that one drawing and answers with up to three English words for it. It is given the drawing only, never names or earlier words, and it does not write comments during the game. If the AI is slow (over 8 seconds), unavailable or over its daily limit, that drawing is treated as fitting and the game goes on.

### Where text is used

The app has no text chat. Text is used in only one place: guesses in "What's this?". "Picture chain" asks for no typing.

- A text is at most **20 characters**.
- You can send one text every **2 seconds**.
- Texts that contain words on a block list are not sent.
- Texts are shown as plain text and are not logged by the server.

**The "Picture chain" result.** Each drawing is shown with the name of its player, the word the AI read ("?" if it could not read the drawing), the link between the words, for example `cat → tiger`, and a ✓ or ✗ for whether the drawing fit the chain. The result also shows the other words the AI considered for a drawing, for example "AI saw: kitten (also: cat, kitty)", so you can see why a chain broke.

### When someone is slow

If someone is slow, the game moves on by itself after 60 seconds: the screens of the players send the skip automatically, so nobody has to press a button. (A **Skip** button appears only if the automatic skip does not work after several tries.) Every player sees the time left, for example `0:42`, and it turns red at 10 seconds. About 2 seconds before the time is up, the drawer's screen sends the drawing in progress, as if **Send** were pressed, so a late drawing is not lost. A blank drawing area sends nothing. If everyone leaves, the game ends.

### Joining and leaving

- While a game is being played, a new person cannot join the room, whether they use the 4-digit code or the room list. They see "A game is in progress. You can join when it ends." In the room list, such a room is marked "In game" and cannot be tapped.
- If your connection is lost during a game (for example, a phone turns its screen off), you are taken out of the room and cannot come back to that game. You can join the room again after the game ends.
- When the game is over, anyone can join the room again.

### After a game

When a game ends, the result scrolls as one page under the room header, and the lower screen shows only **Stay** and **Leave**. **Leave** takes you out of the room. **Stay** means "one more game". When two people have chosen Stay, or everyone who is still in the room has chosen Stay, the room goes back to the lobby: the old result and the old drawings are cleared, and the next **Start** picks a game at random again. People who have not chosen stay in the room and come back to the lobby too. If only one person chooses Stay, they wait for the others (the screen says "Waiting for others"). Playing again does not extend the life of the room: it is still deleted about 3 hours after it was created, or as soon as the last person leaves.

## If the connection is lost

The app talks to the server over a WebSocket connection.

- A connection that is idle for 10 minutes is closed by the service.
- Any connection is closed after 2 hours.

If this happens, press **Back to start** (or reload the page) and join the room again with its code. A room and its drawings are deleted as soon as the last person leaves (or loses the connection), and at the latest about 3 hours after the room is created, so an old room may no longer exist. The app then says that the room was not found.

## Privacy

- No account or login is needed.
- Your exact location is never sent to or stored by the server.
- Rooms and drawings are removed when the last person leaves, and at the latest after about 3 hours.
