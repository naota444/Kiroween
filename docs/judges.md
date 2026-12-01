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
6. Wait a few seconds. The bot adds a drawing of its own to the shared board (see the next section).

## The bot and the AI comments

You can try the app alone. When you are the first person in a room, a bot joins it automatically. It looks like any other participant: it has a color and an icon, and it counts in the number of people in the room. After you send a drawing, the bot answers with one picture from a small set that the team drew by hand, after about 1 to 5 seconds. When the last person leaves, the bot leaves too.

An AI model (Amazon Bedrock) also looks at the drawings and writes a short comment in easy English for the room. To keep the cost fixed, the AI is asked at most about once every 20 seconds in a room, and at most 2,000 times per day for all rooms together, so some drawings get no comment. The latest comment appears on one line at the top of the upper screen, above the shared board, with a small "AI" mark. A newer comment replaces the old one, and the comment disappears when you leave the room.

## Try it with two devices or two browser tabs

1. On the first device, create a room and note its 4-digit code.
2. On the second device (or in a second tab), open the public URL and join the room with that code. If both devices allow location and are in the same area, the room may also show up in the nearby room list.
3. Draw and send on either device. The drawing appears on both screens.

## Mini-games

_Draft. The games are still being built, so this section may change._

Each room can play one short game. Someone in the room presses **Start**, and the app picks one of five games at random. Before that, the upper screen says the game is chosen when someone presses Start. After it, the upper screen shows the game's name and a one-line rule. A room plays one game only.

### How to try the games

- A game needs **two or more people**. The bot does not join games. With one person in the room, **Start** cannot be pressed, and the app shows "Need 2 or more players. Open this room in another tab or device."
- To try a game, open the public URL in **two browser tabs** (or on two devices). Create a room in one tab, then join it with its 4-digit code in the other. Then press **Start**.
- With one device you can still try the bot and the AI comments (see above). While a game is running, the bot does nothing and the AI host stays silent. They work again in the lobby and after the game ends.

### The five games

| Game          | How it is played                                                                                                                                                                |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Theme contest | Everyone draws the same theme (for example, "a cat"). Then everyone votes for the best drawing of another player. Most votes win.                                               |
| Picture chain | Players take turns. Each player types a short word for the previous picture, then draws a picture of a word that starts with its last letter.                                   |
| What's this?  | One player secretly gets a word and draws it. The others type guesses, and the guesses float across the picture. The first correct guess scores. The drawer changes each round. |
| Story         | Each player draws one panel, in turn. The panels are labeled Beginning, Development, Twist and Ending, and together they make one story.                                        |
| Find the one  | Everyone draws something that fits the same condition (for example, "something round"). Then everyone votes. Most votes win.                                                    |

With two players, every game can be played to the end. In the voting games, each player can vote only for the other, so a tie of one vote each is normal.

### Where text is used

The app has no text chat. Text is used in only two places: guesses in "What's this?" and words in "Picture chain".

- A text is at most **20 characters**.
- You can send one text every **2 seconds**.
- Texts that contain words on a block list are not sent.
- Texts are shown as plain text and are not logged by the server.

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
