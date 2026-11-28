# Trying Doodle Nearby (for judges)

Doodle Nearby lets people who are near each other, and have never met, talk with hand-drawn pictures only. There is no text chat, no sign-up, no sound and no camera.

## Public URL

<!-- Fill in after the first deploy: replace the line below with the PublicUrl output of DoodleNearbyWebStack. -->

**https://&lt;public-url-host&gt;** (to be filled in after the first deploy)

The URL is free to use and stays available through the judging period. It works in a current mobile or desktop browser.

## Try it with one device

1. Open the public URL.
2. When the browser asks for your location, either answer works.
   - **Allow:** the app uses only a coarse area (about 1 km), never your exact position, and sends only that coarse area to the server.
   - **Deny:** you can still use the app by creating a room, or by joining a room with its 4-digit code.
3. Create a new room. The app shows the room's 4-digit code.
4. Draw something with your finger or mouse on the drawing area.
5. Send the drawing. It appears on the shared board for everyone in the room.

## Try it with two devices or two browser tabs

1. On the first device, create a room and note its 4-digit code.
2. On the second device (or in a second tab), open the public URL and join the room with that code. If both devices allow location and are in the same area, the room may also show up in the nearby room list.
3. Draw and send on either device. The drawing appears on both screens.

## If the connection is lost

The app talks to the server over a WebSocket connection.

- A connection that is idle for 10 minutes is closed by the service.
- Any connection is closed after 2 hours.

If this happens, reload the page and join the room again with its code. Rooms and drawings are deleted automatically about 3 hours after the room is created, so an old room may no longer exist.

## Privacy

- No account or login is needed.
- Your exact location is never sent to or stored by the server.
- Rooms and drawings are removed automatically after about 3 hours.
