# Doodle Nearby web app

The phone-friendly web app for Doodle Nearby. It has two screens: a shared board on top and a drawing pad below. People nearby draw pictures instead of typing.

## Requirements

- Node.js 22 or later
- Run `npm install` once, in the repository root

## Start the dev server

Start the local server first, in one terminal (from the repository root):

```
npm start -w apps/local-server
```

Then start the web app in another terminal:

```
npm run dev -w apps/web
```

On Windows PowerShell, use `npm.cmd` instead of `npm`.

The dev server uses HTTPS (a self-signed certificate) and listens on `0.0.0.0:5173`. It proxies `/ws` to the local server.

## Open it on a phone

1. Connect the phone to the same Wi-Fi network as your computer.
2. Find your computer's LAN address:
   - Windows: `ipconfig`
   - macOS: `ipconfig getifaddr en0`
   - Linux: `hostname -I`
3. Open `https://<LAN address>:5173` on the phone.
4. Accept the certificate warning:
   - iOS Safari: Show Details, then "visit this website"
   - Android Chrome: Advanced, then Proceed

## Ports

- The dev server always uses port 5173. If the port is taken, it stops with an error.
- The proxy sends `/ws` to the local server on port 8787. To use another port, set `LOCAL_SERVER_PORT` for both the local server and the dev server.

## Location and privacy

The app rounds your location to a coarse grid cell (a geohash of 6 characters, about 1.2 km by 0.6 km) in the browser. Only that cell is sent. Exact coordinates are never sent or stored.

If you do not allow location access, join a room with its 4-digit room code.

## Troubleshooting

- **No location prompt, or location is unavailable**: Open the page over `https://`. Browsers allow location only on secure pages. You can also join with a room code.
- **The page does not load on the phone**: Check that the phone and computer are on the same Wi-Fi, and that your firewall allows incoming connections on port 5173.
- **The page loads but cannot connect**: Check that the local server is running, and that `LOCAL_SERVER_PORT` is the same for both.
