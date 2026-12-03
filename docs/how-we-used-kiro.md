# How we used Kiro

This page summarizes how Kiro shaped Doodle Nearby. The sources are in the public `.kiro` folder at the repository root. The numbers below were counted from the repository; they are listed in [Numbers](#numbers).

## Specs

We built the app spec by spec. Each spec has `requirements.md`, `design.md` and `tasks.md` in `.kiro/specs/<name>/`. We read and approved each step before moving to the next.

| Spec              | What it covers                                                                                                                                                  | Requirements | Design decisions      | Correctness properties | Numbered tasks |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ | --------------------- | ---------------------- | -------------- |
| `repo-and-ci`     | Monorepo, shared message types and parser, geohash, room ordering, `.gitignore` rules, GitHub OIDC stack, CI and CD, PR template                                | 8            | n/a                   | 7                      | 27             |
| `local-prototype` | The web app (two screens, drawing pad, room list), the room logic in `packages/core`, and the local WebSocket server                                            | 14           | 7                     | 28                     | 58             |
| `aws-deploy`      | DynamoDB room store, Lambda handler, three CDK stacks, smoke test, deploy and judge documents                                                                   | 12           | 11                    | 6                      | 28             |
| `ai-host`         | The Bedrock AI host (no longer used since play-test 4), the bot participant, daily and per-room limits for AI calls                                             | 9            | 21                    | 12                     | 29             |
| `room-modes`      | The mini-games, the lobby and Start flow, text limits, secret handling, the AI judge and reader, the room flow, and deleting a room when the last person leaves | 20           | 47 (numbered 1 to 48) | 36                     | 99             |

How the specs were used:

- **Requirements first.** Requirements are written as WHEN / THE system SHALL statements, each with a number. Design and tasks refer to those numbers.
- **Design with correctness properties.** `design.md` lists properties (for example, round-trip of messages, TTL ranges, who receives a room list, "a secret reaches only the drawer"). Tasks turn them into property-based tests with `fast-check`.
- **Design decisions with reasons.** `room-modes` keeps a numbered table of decisions, each with the alternatives we rejected and why.
- **Tasks with a dependency graph.** `tasks.md` lists tasks with `_Requirements_` references and a wave graph for the order of work. Optional tasks are marked with `*`.
- **One task, one commit.** Each task ends with its checks (lint, typecheck, test), is ticked in `tasks.md`, and is committed with the title `Task <number>: ...`.
- **Spec fixes in separate commits.** When a spec itself changed, the fix went into its own commit (title starting with `Spec`), apart from the code.
- **Task execution history.** Four of the specs keep `tasks.meta.json`, which records Kiro's task runs.
- **Checkpoints that need a person stay open.** Most specs end with a checkpoint task. When a check cannot be done by code (a look on real phones, a call to the real Bedrock or DynamoDB, a deploy), Kiro runs the commands, writes the result in the task, and **does not close the checkpoint**. It stays open until a person has done the check on the public URL or in AWS. This rule is why some checkpoints in the specs are still unticked.

The specs depend on each other. For example, `aws-deploy` reuses `RoomService` and the `RoomStore` interface from `local-prototype`, and `room-modes` changes the bot behavior defined in `ai-host`. Each spec lists these dependencies.

## Play-testing and spec-first fixes

After the first version worked, we played it with real people, in two tabs and on phones. Each round of feedback went the same way: we wrote down what we saw, **fixed the spec first** (requirements, then design, then tasks, each in its own commit), showed the design, and only then let Kiro build the tasks, one commit each. For changes to `apps/web`, Kiro first showed a screen design and waited for approval (`implementation-workflow.md`). Everything below is in `.kiro/specs/room-modes/`.

| When (2026) | What we saw                                                                                                                                                                                                                                                                         | What changed in the spec                                                                                                                                                                                                                                                                                                                                                                                           | Where          |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------- |
| Dec 1       | Design review after the stage 1 build                                                                                                                                                                                                                                               | The mode is chosen at Start, games are played by humans only, the AI host is silent while a game runs (decisions 17 to 20)                                                                                                                                                                                                                                                                                         | Stages 1 and 2 |
| Dec 2       | **AI judge.** With two people, a vote always ended 1 to 1                                                                                                                                                                                                                           | An AI judge settles a tie once, with a daily cap and a safe fallback to "the tie stands" (decision 21, properties 21 and 22, tasks 3.6 to 3.8)                                                                                                                                                                                                                                                                     | PR #58         |
| Dec 2       | **Play-test 1.** "Find the one" looked almost the same as "Theme contest"; a bot in the room made Start hard to understand; the answers of "What's this?" were lost                                                                                                                 | "Find the one" is no longer started, bots do not join rooms, and the answers of every round stay in a list (decisions 22 to 24, properties 23 and 24, stage 7 with 7 tasks)                                                                                                                                                                                                                                        | PR #62         |
| Dec 2       | **Play-test 2.** With two people you could only vote for the other drawing; "What's this?" has only one guesser with two people; story prompts had no plot; results were cut off                                                                                                    | Own vote allowed, a minimum number of people per game ("What's this?" needs three), folk-tale prompts, and a result screen with a fixed summary and a scrolling body (decisions 25 to 29, property 25, stage 8 with 6 tasks)                                                                                                                                                                                       | PR #63         |
| Dec 2       | **Picture chain v3.** Typing a word before drawing took the fun out of "Picture chain"                                                                                                                                                                                              | Rebuilt: draw only; an AI reads each drawing as a word; the chain ends on a break or a repeat; players tell what they meant to draw at the end. The AI gives up to three candidate words, because one reading ended chains unfairly (decisions 30 to 35, properties 26 to 28, stage 9 with 8 tasks)                                                                                                                | PR #64         |
| Dec 3       | **Play-test 3.** A stuck game waited until someone pressed Skip; new people could join a game in progress; a room could be played only once                                                                                                                                         | The screens skip by themselves after 45 seconds (60 since play-test 4) (the server still has no timer), nobody can join during a game, and Stay or Leave brings the room back to the lobby (decisions 36 to 39, properties 29 to 31, stage 10 with 9 tasks)                                                                                                                                                        | PR #65         |
| Dec 3       | **Play-test 4.** With a fixed summary, the result drawings were small on phones; people waited for the AI host's comment instead of talking to each other; typing what you meant at the end of "Picture chain" stopped the talk; 45 seconds was often too short to finish a drawing | The result scrolls as one page and the lower screen shows only Stay and Leave; the AI host is no longer called (the judge and the reader stay); "Picture chain" asks for no typing and shows the result at once; 60 seconds per step, a countdown on every screen, and the drawing in progress is sent 2 seconds before time is up (decisions 40 to 45, properties 32 to 35, stage 11 with 9 tasks)                | PR #68         |
| Dec 3       | **After play-test 4.** In "Story", the drawer's band grew to four lines with the time left, and the canvas shrank to 177 px; with many rooms, the room code keypad opened far down the screen; a room that everyone had left stayed in the nearby list for about 3 hours            | The drawer's band is one line in every mode (an addition to decision 45); Join with room code and its keypad are above the room list (decision 46); a room is deleted as soon as the last person leaves, by a conditional delete that never removes a room with people in it, with the DynamoDB TTL kept as the fallback (decision 47, stage 12 with 6 tasks; `local-prototype` and `aws-deploy` were changed too) | PR #69         |
| Dec 3       | **Waiting screen ("What's this?" play-test).** While waiting for the guesses of others, the answer list could not be scrolled; while someone else drew, the "Waiting" panel took half the screen and the answers of the last round were hard to read                                | The bottom screen of a player who only waits (or watches) is one status line, and the upper screen scrolls as one page; the answer list in the enlarged drawing takes touches again (it had inherited `pointer-events: none` from the enlarged view, found with a headless browser check) (decision 48, property 36, stage 13 with 5 tasks)                                                                        | PR #70         |
| Dec 3       | **Repository rename.** We renamed the repository from `Kiroween` to `doodle-nearby`. The immutable OIDC subject of GitHub contains the repository name, so the AWS role would no longer accept the CD                                                                               | We fixed the `repo-and-ci` spec first (requirements 6.3 and 6.8, a design decision, task 6.5), then the constants and the tests. The owner then redeployed `GithubOidcStack`, and the CD passed again (see `.kiro/specs/repo-and-ci/`)                                                                                                                                                                             | PR #71         |

Two details show why fixing the spec first mattered:

- **The AI reader runs inside the Lambda that receives the drawing.** The design had to show that the 8-second AI call and the other work fit in the 15-second Lambda limit (decision 33) before any code was written.
- **The auto-skip needed no server timer.** Lambda cannot run a timer, so the design says that each player's screen sends `game_skip` when its own clock reaches the time given by the server, and that the server decides again with its own clock (decision 36). Duplicates and early messages are dropped without an error.

## Steering

Steering files in `.kiro/steering/` hold decisions that apply to every task.

| File                         | What it decides                                                                                                                                                              |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `product.md`                 | What the product is, the design principles (draw instead of type, coarse location, rooms deleted after about 3 hours), contest requirements, and what is out of scope        |
| `tech.md`                    | Stack and naming. The same room logic runs in the local server and in Lambda. Storage and AI are behind interfaces (memory or DynamoDB, mock or Bedrock). AWS resource names |
| `structure.md`               | The npm workspaces layout and file naming                                                                                                                                    |
| `git.md`                     | Commit and task rules: one commit per task, `tasks.md` updated in the same commit, no `git add .`, no push without an instruction, spec fixes in their own commit            |
| `aws-starter-rules.md`       | Rules for the AWS project (one Region, supported services, spend limit, help level)                                                                                          |
| `implementation-workflow.md` | For `apps/web`: show a design before coding, run tests, typecheck, ESLint and Prettier before a commit                                                                       |
| `trademark-terms.md`         | A list of product names to keep out of screens and documents (used by a hook, included manually)                                                                             |

## Hooks

Hooks in `.kiro/hooks/` automate checks.

| Hook                              | Trigger                                                          | Action                                                                        |
| --------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Format and test on save           | A `.ts` or `.tsx` file in `packages/core` or `apps/web` is saved | Runs `prettier --check` and `vitest related` on the file and reports failures |
| Typecheck on message type changes | `messages.ts`, `message-specs.ts` or `parser.ts` is saved        | Runs `npm run typecheck` and reports which consumer broke                     |
| Trademark check                   | UI text files, `README.md` or a file in `docs/` is saved         | Compares the text with `trademark-terms.md` and proposes plain wording        |
| Reinstall dependencies            | Started by hand                                                  | Runs `npm ci` (after checking that no dev server is running)                  |

All hooks report problems and leave fixing to a person.

## Where Claude Code helped

The specs, steering files, hooks, application code and tests were all made in Kiro. We used Claude Code only around the edges:

- reading Kiro's differences before we accepted them,
- git operations and creating pull requests,
- resolving merge conflicts,
- drafting the requests we then gave to Kiro.

## Numbers

Counted from the repository as of PR #71 (`main` at `ca0f332`), and from the specs and a full test run at the same commit.

- 5 specs, 7 steering files, 4 hooks.
- 375 commits on `main`, merged through 71 pull requests (from November 12 to December 3, on 14 different days). Of the commits, 295 are not merge commits.
- On `main`, 58 commits have a title starting with `Spec` (spec fixes made on their own), and 203 have a title starting with `Task <number>` (one per task).
- 241 numbered tasks, 63 requirements and 89 correctness properties in the five specs.
- CI runs lint, typecheck, tests and `cdk synth` on every pull request, and CD deploys the app to AWS after a merge to `main`.
- The latest full test run: 1,491 tests passed and 58 were skipped, in 132 test files (1 more file is skipped; the skipped tests are the ones that need real AWS).
