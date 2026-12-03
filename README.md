# Doodle Nearby

> Break the ice with strangers nearby by drawing, not typing. Four short drawing games, and an AI that reads the doodles.

Built with [Kiro](https://kiro.dev/) for **Kiroween 2026** (category: Resurrection).

## What it is

Doodle Nearby is a phone-friendly web app for people who are in the same place and have never met: a study group, a hackathon, a coworking space. There is no account, no text chat, no sound and no camera. People meet in small rooms and talk with hand-drawn pictures.

The idea is a revival of an old one: the hand-drawn chat of handheld game consoles, where people near each other could draw to each other without a common language. Doodle Nearby brings it to the browser.

- The screen has two parts, like a folding console. The **upper screen** shows what everyone drew. The **lower screen** is your drawing pad.
- Nearby rooms are found from a coarse location (about 1 km). If you do not share your location, you can use a 4-digit room code.
- Someone presses **Start** and the app picks one of four games at random.
- Two AI roles help inside the games: a judge for tied votes and a reader for "Picture chain" (see [AI](#ai)).

## Try it

Public URL (free to use): **https://d329xriydisdnk.cloudfront.net**

- **With one device:** create a room, draw something and press **Send**. Your drawing appears on the upper screen. A game needs two or more people, so **Start** cannot be pressed with one person. The AI works only inside the games.
- **With the games:** open the URL in **two browser tabs** (or on two devices), create a room in one and join it with its 4-digit code in the other. Use **three** tabs or devices to also get "What's this?".
- Use a phone upright, or a PC browser (the app appears as a portrait-shaped screen in the middle of the window).

The step-by-step guide for judges is in [`docs/judges.md`](docs/judges.md).

## The four games

When someone presses **Start**, one of these is chosen at random (for the people in the room at that moment).

| Game              | How it is played                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Theme contest** | Everyone draws the same theme, then everyone votes for the best drawing (your own included). If the vote ties, an AI judge picks one of the tied drawings.                                                                                                                                                                                                                                                                                                                     |
| **What's this?**  | Needs 3 or more people. One player secretly gets a word and draws it. The others type guesses (up to 20 characters) that float across the picture and stay in a list. The first correct guess wins the round; the guesser and the drawer each get a point.                                                                                                                                                                                                                     |
| **Story**         | One well-known folk tale or fairy tale (for example "The Three Little Pigs") is shown. Players draw one panel each, in turn, labeled Beginning, Middle, Twist and Ending.                                                                                                                                                                                                                                                                                                      |
| **Picture chain** | You only draw. After each drawing an AI reads it as an English word. The next player must draw something whose word starts with the last letter of the word before. The chain ends when a drawing does not fit, repeats an earlier word, or the turn limit is reached. Nobody types anything. The result appears right away: each drawing with its player's name, what the AI saw ("?" if it was not read), the link between the words (for example `cat → tiger`) and ✓ or ✗. |

Games work with two players, except "What's this?" (three or more).

## AI

All AI calls use Amazon Bedrock (model `amazon.nova-lite-v1:0`) and are behind interfaces, so a fixed mock runs locally and in tests. There are two roles:

| Role          | When it runs                          | What it does                                                       |
| ------------- | ------------------------------------- | ------------------------------------------------------------------ |
| **AI judge**  | When a vote in "Theme contest" ties   | Picks one of the tied drawings and gives a one-line reason         |
| **AI reader** | After each drawing in "Picture chain" | Reads the drawing as up to three English words, to check the chain |

Limits that keep the cost fixed:

- Both roles share one daily limit of **2,000 calls** (all rooms together, per UTC day).
- A call that takes more than **8 seconds** is dropped. Nothing is retried.
- If the AI fails or the limit is reached, the game goes on without it: a tie stands, or the drawing counts as fitting the chain.
- Each AI call gets only the drawing (and, for the judge, the theme). Names, votes and earlier words are never sent.

## Room flow

- **Start:** one of the four games is chosen at random. Two or more people are needed.
- **Nobody has to press Skip:** if a step takes more than 60 seconds, the players' screens send the skip by themselves, and the game moves on. A Skip button shows up only if that does not work.
- **Time left:** every player sees the time left in the step (for example `0:42`). It turns red at 10 seconds.
- **A late drawing is not lost:** about 2 seconds before time is up, the drawer's screen sends the drawing in progress, as if **Send** were pressed. A blank pad sends nothing.
- **No joining during a game:** while a game is being played, a new person cannot join, by code or from the room list (the list marks the room "In game"). A person whose connection drops during a game cannot return to that game, and can join again when it ends.
- **After a game:** the result is one scroll under the room header, and the lower screen shows only **Stay** and **Leave**. When two people choose Stay (or everyone left in the room did), the room goes back to the lobby and the next Start picks a game again. Playing again does not extend the room's life.

## Privacy

- No account, no login, no text chat (text is used only for guesses in "What's this?": 20 characters at most, checked against a block list, shown as plain text and not logged).
- Only a coarse area (about 1 km) is sent to the server. Your exact position never leaves your device.
- A room and its drawings are deleted as soon as the last person leaves, and at the latest about **3 hours** after the room is created.
- No sound and no camera.

## Architecture

```mermaid
flowchart LR
  Browser["Browser (phone / PC)"] -->|"HTTPS"| CF["CloudFront"]
  Browser -->|"WSS /ws"| CF
  CF -->|"static files"| S3["S3 (private)"]
  CF -->|"/ws"| APIGW["API Gateway WebSocket API"]
  APIGW --> Lambda["Lambda handler"]
  Lambda --> DDB[("DynamoDB (TTL)")]
  Lambda -->|"Converse API"| Bedrock["Amazon Bedrock"]
  Lambda -->|"post to connection"| APIGW
  subgraph Shared["packages/core (one code base)"]
    Rules["Room and game rules"]
    Types["Message types and parser"]
  end
  Local["apps/local-server (ws)"] --> Shared
  Lambda --> Shared
```

The room logic, the game rules and the WebSocket message types live in **`packages/core`**. The local development server and the Lambda handler are thin layers that both call the same code, so the app behaves the same on a laptop and on AWS. Storage (memory or DynamoDB) and AI (mock or Bedrock) are behind interfaces. The game rules are pure functions of the game state; the server writes each change with a version check, so two players acting at the same moment cannot both win.

## Run locally

Requires Node.js 22 or newer.

```bash
npm ci
npm run build          # type-checks and builds every workspace
```

In two terminals:

```bash
# 1. the local WebSocket server (port 8787, or set LOCAL_SERVER_PORT)
npm run start -w apps/local-server

# 2. the web app (https://localhost:5173 with a self-signed certificate)
npm run dev -w apps/web
```

Open the web app in two browser tabs to try the games. The local server uses the in-memory store and the fixed mock AI, so it needs no AWS account.

Checks:

```bash
npm run lint
npm run typecheck
npm test
```

## Deploy

The app is deployed with AWS CDK to one AWS Region: a private S3 bucket and CloudFront for the web app, an API Gateway WebSocket API with one Lambda function, and one DynamoDB table with TTL. GitHub Actions deploys after a merge to `main`, using GitHub OIDC (no access keys are stored). Setup, the smoke test, the AI switches and removal are in [`docs/deploy.md`](docs/deploy.md).

## Repository layout

```
.
├─ .kiro/              # Kiro steering, hooks and specs (requirements, design, tasks)
├─ apps/
│  ├─ web/             # Vite + React web app (two screens, drawing pad, room list)
│  └─ local-server/    # Local WebSocket server (calls packages/core)
├─ packages/core/      # Message types, parser, room and game logic, AI interfaces
├─ backend/lambdas/    # AWS Lambda handler, DynamoDB store, Bedrock clients
├─ infra/              # AWS CDK stacks
├─ tests/              # Repository checks and the smoke test
└─ docs/               # Guide for judges, deploy guide, how we used Kiro
```

## Built with Kiro

The whole app was built spec first with Kiro: five specs (requirements, design with correctness properties, and tasks), steering files that every task reads, and hooks that check each save. After each round of play-testing, we fixed the spec first and then the code. See [`docs/how-we-used-kiro.md`](docs/how-we-used-kiro.md).

## What's next

Ideas that are not built yet: an exchange card to take home when you leave a room, a cooperative drawing prompt for the whole room, and a Halloween-night mode.

## License

[MIT](LICENSE)
