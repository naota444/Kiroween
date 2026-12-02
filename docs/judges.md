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
6. Wait a moment. The AI host writes a short comment about your drawing (see the next section).

## The AI comments

On one device you can try the AI host. An AI model (Amazon Bedrock) looks at the drawings and writes a short comment in easy English for the room. To keep the cost fixed, the AI is asked at most about once every 20 seconds in a room, and at most 2,000 times per day for all rooms together, so some drawings get no comment. The latest comment appears on one line at the top of the upper screen, above the shared board, with a small "AI" mark. A newer comment replaces the old one, and the comment disappears when you leave the room.

There is no bot participant: everyone in a room is a person. The mini-games need two or more people, so try them in two browser tabs or on two devices (see below).

## Try it with two devices or two browser tabs

1. On the first device, create a room and note its 4-digit code.
2. On the second device (or in a second tab), open the public URL and join the room with that code. If both devices allow location and are in the same area, the room may also show up in the nearby room list.
3. Draw and send on either device. The drawing appears on both screens.

## Mini-games

Each room can play one short game. Someone in the room presses **Start**, and the app picks one of four games at random. "What's this?" needs three or more people, so with two people the app picks one of the other three games. Before that, the upper screen says the game is chosen when someone presses Start. After it, the upper screen shows the game's name and a one-line rule. A room plays one game only.

### How to try the games

- A game needs **two or more people**. With one person in the room, **Start** cannot be pressed, and the app shows "Need 2 or more players. Open this room in another tab or device."
- To try a game, open the public URL in **two browser tabs** (or on two devices). Create a room in one tab, then join it with its 4-digit code in the other. Then press **Start**. To try "What's this?" as well, use **three** tabs or devices.
- With one device you can still try the AI comments (see above). While a game is running, the AI host stays silent. It comments again in the lobby and after the game ends.

### The four games

| Game          | How it is played                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Theme contest | Everyone draws the same theme (for example, "a cat"). Then everyone votes for the best drawing. You can vote for your own drawing too, and each person has one vote. Most votes win.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Picture chain | Players take turns, and each turn has two steps. First you type a word of your own, then you draw that word. The next player sees only the previous drawing, never the word. There are as many turns as the larger of 4 and the number of players, so two players play 4 turns (A, B, A, B). The app does not check or show how the words connect while the game runs. After the last turn, all the words are shown, and each pair of neighboring words is marked ✓ or ✗ (does the next word start with the last letter of the one before?), with a summary such as "Links: 2 / 3".                                                                                                                 |
| What's this?  | Needs three or more people. One player secretly gets a word and draws it. The others type guesses. The guesses float across the picture, and they also stay in a list under the picture, with who sent each one, so everyone can see who answered what. The first correct guess wins the round and is marked in the list; the guesser and the drawer each get 1 point. The list of a round stays on screen while the next drawer draws. After the game, the result screen shows the lists of every round, one after another under "Round 1", "Round 2" and so on, below the winners and the scores, so you can scroll through every answer. The drawer changes each round, and the most points win. |
| Story         | When the game starts, one story prompt is chosen and shown to everyone. The prompts are well-known old folk tales and fairy tales, such as "The Three Little Pigs" or "The Tortoise and the Hare", so everyone knows what to draw. Each player draws one panel, in turn. There are as many panels as the larger of 4 and the number of players, so with fewer than 4 players the turns repeat (two players draw A, B, A, B). The panels are labeled Beginning, Middle, Twist and Ending, and together they make one story.                                                                                                                                                                          |

With two players, "Story", "Theme contest" and "Picture chain" can be played to the end. In "Theme contest", if the two players vote for different drawings, the votes tie one to one. If a "What's this?" game drops to two players because someone leaves, it goes on to the end.

**Results.** When a game ends, the upper screen shows the winners and the points (or a short summary, such as the story prompt or "Links: n / m") at the top. The details, such as the drawings, the votes and the answer lists, are below it and scroll, so you can see all of them.

**Ties.** If the most votes are tied, an AI judge (Amazon Bedrock) looks at the tied drawings only, picks one winner and shows a one-line reason in English. The judge is given only the theme and the tied drawings (up to 8), never names or votes. If the judge cannot be used (it fails, takes too long, or the daily limit for AI calls is reached), the tie stands and everyone who tied wins. The judge is separate from the AI host: while a game is running, the AI host still writes no comments, and the judge sends no AI comment.

### Where text is used

The app has no text chat. Text is used in only two places: guesses in "What's this?" and words in "Picture chain".

- A text is at most **20 characters**.
- You can send one text every **2 seconds**.
- Texts that contain words on a block list are not sent.
- Texts are shown as plain text and are not logged by the server.
- In "Picture chain", a word is sent to no one while the game runs. It appears only on your own screen, and everyone sees all the words after the game ends.

If someone is slow, any player can press **Skip** after 45 seconds so the game keeps moving. If everyone leaves, the game ends.

## If the connection is lost

The app talks to the server over a WebSocket connection.

- A connection that is idle for 10 minutes is closed by the service.
- Any connection is closed after 2 hours.

If this happens, press **Back to start** (or reload the page) and join the room again with its code. Rooms and drawings are deleted automatically about 3 hours after the room is created, so an old room may no longer exist.

## Privacy

- No account or login is needed.
- Your exact location is never sent to or stored by the server.
- Rooms and drawings are removed automatically after about 3 hours.
