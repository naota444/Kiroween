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

## If the connection is lost

The app talks to the server over a WebSocket connection.

- A connection that is idle for 10 minutes is closed by the service.
- Any connection is closed after 2 hours.

If this happens, press **Back to start** (or reload the page) and join the room again with its code. Rooms and drawings are deleted automatically about 3 hours after the room is created, so an old room may no longer exist.

## Privacy

- No account or login is needed.
- Your exact location is never sent to or stored by the server.
- Rooms and drawings are removed automatically after about 3 hours.
