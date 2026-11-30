# Bot drawings

The bot in a room answers a person's drawing with one of the pictures in this folder. The team draws them by hand. Nothing here is generated, and no third-party artwork goes in.

## Rules for a picture

- Drawn by someone on the team. Do not add third-party artwork or AI-generated images.
- Each side is 512 px or less. A smaller canvas (for example 256 px) is fine.
- Use only the app's 8 pen colors (draw it in the app).
- The base64 text of the file is at most 30,000 characters. That is a PNG of about 22 KB or less.
- Add at least 8 pictures that cover at least 6 different subjects.
- PNG only. Name the files with a number, such as `001.png`, `002.png`, and so on.

## Subjects

Pick one subject for each picture from this list:

`cat`, `dog`, `house`, `tree`, `sun`, `flower`, `fish`, `car`, `star`, `heart`, `face`, `umbrella`, `balloon`, `apple`, `bird`, `rocket`

The bot uses the subject to answer with a picture on the same subject when it can, and with a random one otherwise.

## `manifest.json`

`manifest.json` lists every PNG in this folder and its subject. A person writes it. Scripts never change it.

```json
{
  "001.png": "cat",
  "002.png": "house",
  "003.png": "sun"
}
```

Every PNG must be listed, and every listed file must exist.

## Drawing in the app and saving the pictures

You can draw in the app itself and save the pictures with a script.

1. Start the local server and the web app, for example with `npm run start -w apps/local-server` and `npm run dev -w apps/web`.
2. Open the app, create a room, and draw. Note the four-digit room code.
3. In another terminal, run `npm run capture:bot-drawings -w packages/core -- <room code>`. The script joins the room and saves each picture as `001.png`, `002.png`, and so on in this folder. It keeps running until you press Ctrl+C.
4. Leave the script running while you draw. Pictures that are already in this folder are not saved again, and neither are the script's own pictures or pictures that only have an image key.
5. Add one line to `manifest.json` for each new file, with its subject.

You can also make PNG files with any drawing tool and put them in this folder. The rules above still apply.

## Generating the data

After you change the PNG files or `manifest.json`, run:

```bash
npm run gen:bot-drawings -w packages/core
```

The script checks the rules above (PNG file, size, base64 length, the manifest) and writes `src/bot-drawings/generated.ts` and `src/bot-drawings/index.ts`. Do not edit those two files by hand. Commit them together with the pictures. If a rule is broken, the script prints the reason and stops without writing anything.
