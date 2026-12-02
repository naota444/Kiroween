# How we used Kiro

This page summarizes how Kiro shaped Doodle Nearby. The sources are in the public `.kiro` folder at the repository root.

## Specs

We built the app spec by spec. Each spec has `requirements.md`, `design.md` and `tasks.md` in `.kiro/specs/<name>/`. We read and approved each step before moving to the next.

| Spec              | What it covers                                                                                                                   | Requirements | Correctness properties |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------ | ---------------------- |
| `repo-and-ci`     | Monorepo, shared message types and parser, geohash, room ordering, `.gitignore` rules, GitHub OIDC stack, CI and CD, PR template | 8            | 7                      |
| `local-prototype` | The web app (two screens, drawing pad, room list), the room logic in `packages/core`, and the local WebSocket server             | 14           | 28                     |
| `aws-deploy`      | DynamoDB room store, Lambda handler, three CDK stacks, smoke test, deploy and judge documents                                    | 12           | 6                      |
| `ai-host`         | The Bedrock AI host, the bot participant, daily and per-room limits for AI calls                                                 | 9            | 12                     |
| `room-modes`      | Five mini-games, the lobby and Start flow, text limits, secret handling                                                          | 15           | 20                     |

How the specs were used:

- **Requirements first.** Requirements are written as WHEN / THE system SHALL statements, each with a number. Design and tasks refer to those numbers.
- **Design with correctness properties.** `design.md` lists properties (for example, round-trip of messages, TTL ranges, who receives a room list). Tasks turn them into property-based tests with `fast-check`.
- **Tasks with a dependency graph.** `tasks.md` lists tasks with `_Requirements_` references and a wave graph for the order of work. Optional tasks are marked with `*`.
- **Checkpoints.** Most specs end with a final checkpoint task. When a check cannot be done by code (for example, a test on real phones), the task records that and stays open until a person confirms it.
- **Spec fixes in separate commits.** When a spec itself changed, the fix went into its own commit, apart from the code.
- **Task execution history.** Each spec keeps `tasks.meta.json`, which records Kiro's task runs.

The specs depend on each other. For example, `aws-deploy` reuses `RoomService` and the `RoomStore` interface from `local-prototype`, and `room-modes` changes the bot behavior defined in `ai-host`. Each spec lists these dependencies.

## Steering

Steering files in `.kiro/steering/` hold decisions that apply to every task.

| File                         | What it decides                                                                                                                                                              |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `product.md`                 | What the product is, the design principles (draw instead of type, coarse location, rooms deleted after about 3 hours), contest requirements, and what is out of scope        |
| `tech.md`                    | Stack and naming. The same room logic runs in the local server and in Lambda. Storage and AI are behind interfaces (memory or DynamoDB, mock or Bedrock). AWS resource names |
| `structure.md`               | The npm workspaces layout and file naming                                                                                                                                    |
| `git.md`                     | Commit and task rules: one commit per task, `tasks.md` updated in the same commit, no `git add .`, no push without an instruction                                            |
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

## Results

- The repository has 225 commits on `main`, merged through 53 pull requests.
- CI runs lint, typecheck, tests and `cdk synth` on every pull request, and CD deploys the app to AWS after a merge to `main`.
- The latest full test run at the time of writing: 851 tests passed and 49 were skipped.
