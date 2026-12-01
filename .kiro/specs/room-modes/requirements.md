# Requirements Document

## Introduction

部屋を作ると、5つの「部屋の目的(モード)」のどれかがランダムに割り当てられ、その部屋では、目的に沿った1回きりのミニゲームが遊べるようにする。部屋に入った人には、上の画面に目的が表示される。ゲームの開始は人が押す。参加者が4人に満たないときは、ボットが加わって4人以上にする。

5つのモードは次のとおり。

| モード(内部名)                | 遊び方                                                                                                                       | 判定                                         |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| お題で競う(`theme_contest`)    | 全員が同じお題を描く。誰がお題に沿って一番うまく描けたかを決める                                                             | 参加者の投票                                 |
| 絵しりとり(`picture_chain`)    | 順番に、前の絵の言葉を文字で答えて、その言葉の最後の文字で始まる言葉の絵を描く。つながった言葉と絵を、最後にまとめて見る    | 言葉の最初の文字の規則(サーバーが検査)       |
| このやつなんでしょう(`whats_this`) | 出題者が、秘密の言葉を絵に描く。ほかの人は答えを文字で送る。答えは絵の上を流れる。順番に出題者が交代する                     | サーバーが、決めておいた答えと自動で照合する |
| 物語(`story`)                  | 人数分のコマを、順番に1コマずつ描き、1つの物語にする。起承転結を意識する。文字はない                                         | なし(完成すると終わり)                       |
| 条件に当てはまる人(`find_the_one`) | 全員が、同じ「条件」(例: 丸いもの)に当てはまる絵を描く。条件に一番当てはまった人を決める                                     | 参加者の投票                                 |

この Spec が足すもの:

1. **モードの割り当てと表示**: 部屋の作成時にランダムに1つ決め、上の画面に名前と一行の説明を出す
2. **ゲームの進行**: ロビー(開始前)→ プレイ中 → 終了。開始、順番、投票、スキップ。1つの部屋で、ゲームは1回きり
3. **5つのモードの規則**
4. **ボットの複数化**: 最低4人(ボットを含む)にする。ボットは、人のメッセージをきっかけにだけ動く
5. **テキストの限定的な解禁**: 文字入力は、`whats_this` と `picture_chain` の、答えを送る場面だけ。長さ、頻度、禁止語を制限する。`whats_this` の答えは、拡大した絵の上を右から左へ流す
6. **サーバー側の実装**: ゲームの状態の保存と原子的な更新、秘密の言葉の扱い、新しいメッセージ

### 前提(依存)

- Spec「local-prototype」の `RoomService`、`RoomStore`、メッセージ型・パーサー、画面(`apps/web`)が実装済みであること
- Spec「aws-deploy」の `DynamoDbRoomStore`、`DynamoDbConnectionStore`、Lambda ハンドラーが実装済みであること。この Spec は、それらに手を加える
- Spec「ai-host」の `BotService`、`bot-ports`、事前に用意した絵(`BOT_DRAWINGS`、各絵に `subject` がある)が実装済みであること。この Spec は、ボットを部屋に1体から複数にする
- スクロールで過去の絵を見返すことは、すでに実装済み(共有ボードは縦にスクロールでき、部屋ごとに直近50枚を保持して、入室した人にも送る)。この Spec では、そのまま使う

### 範囲外

- 部屋の目的の変更、ゲームのやり直し(同じ部屋で2回目)、複数ラウンド制の長いゲーム
- 文字のチャット。文字は、`whats_this` と `picture_chain` の答えだけ
- AI による判定、AI の司会(既存の `ai_comment` の仕組みはそのまま)。ボットが `whats_this` で答えを当てる機能(後続の段階で検討する)
- 常駐のタイマー(Lambda にはないため)。進行は、メッセージを受けたときだけ進む
- 日本語の「ん」で終わると負け、長音や小さい仮名の細かい規則(基本の規則だけ)
- 部屋の一覧(`room_list`)にモードを出すこと

## Glossary

- **Room_Mode**: 部屋の目的。`theme_contest`、`picture_chain`、`whats_this`、`story`、`find_the_one` のどれか1つ。部屋の作成時に決まり、部屋が消えるまで変わらない
- **Game**: 1つの部屋で行う、Room_Mode に沿った1回きりのミニゲーム。状態は `lobby`、`playing`、`finished` のどれか
- **Lobby**: ゲームの開始前。今までどおり自由に描ける
- **Game_Start**: ゲームを始める操作。人の参加者が `game_start` を送る
- **Min_Players**: ゲームの開始時に必要な参加者の最小人数。4。ボットを数える
- **Turn_Order**: ゲームの開始時にランダムに決める、参加者の順番
- **Spectator**: ゲームの途中で部屋に入った人。公開された情報はすべて見られるが、操作はできない
- **Drawing_Phase**: 絵を描いて送る場面
- **Voting_Phase**: 他の人の絵に1票ずつ入れる場面
- **Guessing_Phase**: `whats_this` で、出題者の絵に対して答え(Comment)を送る場面
- **Prompt**: `theme_contest` のお題(例: a cat)、または `find_the_one` の条件(例: something round)。英語の固定の一覧から、ゲームの開始時に1つ選ぶ。全員に見せる
- **Secret_Word**: `whats_this` の出題者だけが知る答え。サーバーが一覧から選ぶ。出題者がボットのときは、そのボットの絵の `subject`
- **Alias**: Secret_Word と同じと認める別の表記(例: cat に対する kitty、ねこ、猫)
- **Comment**: 参加者が文字で送る短いテキスト。`whats_this` では答え(Guess)、`picture_chain` では絵の言葉(Word)
- **Comment_Overlay**: 拡大した絵の上に、Comment を右から左へ流す表示
- **Comment_Max_Chars**: Comment の最大文字数。20(Unicode のコードポイント)
- **Comment_Interval**: 同じ接続が Comment を送れる最短の間隔。2秒
- **Banned_Words**: Comment に含めてはいけない言葉の一覧(英語と日本語。チームが管理する)
- **Panel**: `story` の1コマ。1人が1コマを描く
- **Panel_Label**: Panel に付く、物語の段階の名前。Beginning、Development、Twist、Ending(起承転結)
- **Hint_Char**: `picture_chain` で、次の言葉が始まらなければならない文字。直前の言葉の最後の文字
- **Skip_After**: `game_skip` が使えるようになるまでの待ち。その場面の開始から45秒
- **Game_Bot_Delay**: ゲーム中のボットの行動までの待ち。0.5〜1.2秒
- **Max_Bot_Actions**: 1つのメッセージをきっかけに、続けて行うボットの行動の最大回数。5
- **Game_State**: サーバーが保存する、ゲームの全状態(秘密を含む)
- **Game_View**: Game_State から秘密を除いた、全員に見せてよい部分。`game_state` メッセージで配る
- **Version**: Game_State の更新ごとに1ずつ増える整数。更新の衝突を防ぐ
- **Room_Service**: local-prototype の部屋ロジック(この Spec で拡張する)
- **Game_Service**: この Spec で足す、ゲームの進行ロジック
- **Bot_Service**: ai-host の、ボットを動かすロジック(この Spec で拡張する)
- **Web_App**: `apps/web`

---

## Requirements

### Requirement 1: モードの割り当てと表示

**User Story:** As a participant, I want to see what the room is for right after it is created, so that I know how to play.

#### Acceptance Criteria

1. WHEN a participant creates a Room, THE Room_Service SHALL assign the Room exactly one Room_Mode chosen at random, each of the 5 modes being equally likely, and SHALL NOT change it for the life of the Room.
2. THE Room_Service SHALL take the random number generator as an injected dependency, so that tests can fix the chosen Room_Mode.
3. THE Room_Service SHALL include the Room_Mode in the `room_created` and `room_joined` messages.
4. WHILE a participant is in a Room that has a Room_Mode, THE Web_App SHALL show the mode name and a one-line rule in English in the upper screen, below the header.
5. WHILE a Room has no Room_Mode (a Room created before this feature), THE Web_App SHALL NOT show the banner, and the Room SHALL behave as it did before.
6. THE `room_list` message and its entries SHALL NOT change.

### Requirement 2: ロビーとゲームの開始

**User Story:** As a participant, I want to start the game when everyone is ready, so that the game does not begin before people arrive.

#### Acceptance Criteria

1. WHEN a Room is created, THE Game SHALL be in `lobby`, and drawing SHALL work as in local-prototype.
2. WHILE the Game is in `lobby`, THE Game_Service SHALL reject mode actions (`comment_submit`, `vote_submit`, `game_skip`) with the error code `wrong_phase`.
3. WHEN a human participant sends `game_start` while the Game is in `lobby`, THE Bot_Service SHALL first add bots until the number of participants, bots included, is at least Min_Players, and THEN THE Game_Service SHALL decide the Turn_Order at random, set the Game to `playing`, and send the Game_View to every participant.
4. IF `game_start` is sent while the Game is not in `lobby`, THEN THE Game_Service SHALL reject it with `wrong_phase`, and SHALL NOT change the Game.
5. IF `game_start` is sent by a connection that is not a participant of the Room, THEN THE Game_Service SHALL reject it with `invalid_field`.
6. WHEN a participant joins a Room whose Game is `playing`, THE Room_Service SHALL make that participant a Spectator, and SHALL send the Game_View right after `room_joined`.
7. WHEN the Game is `finished`, THE Room SHALL allow free drawing again, and THE Game SHALL NOT be restarted in the same Room.

### Requirement 3: ゲーム進行の共通の規則

**User Story:** As a participant, I want the game to keep going even when someone leaves or is slow, so that it does not get stuck.

#### Acceptance Criteria

1. THE Game_Service SHALL be the only place that changes the Game_State, and SHALL write each change with the expected Version, so that two simultaneous actions can never both succeed when only one is allowed.
2. WHILE the Game is `playing`, THE Room_Service SHALL accept a `drawing_submit` only from a participant who may draw at that moment, and SHALL reject any other with `wrong_phase` without storing or delivering the drawing.
3. WHEN the participant who must act leaves the Room or disconnects, THE Game_Service SHALL skip that participant's action and continue.
4. WHEN the last human participant leaves a Room whose Game is `playing`, THE Game_Service SHALL set the Game to `finished` with no winner.
5. WHEN a human participant sends `game_skip` at least Skip_After after the current step began, THE Game_Service SHALL end the current step as defined by the mode; otherwise it SHALL reject it with `wrong_phase`.
6. THE system SHALL NOT use timers to advance a Game; every change SHALL be caused by a message (including the actions of bots that such a message triggers).
7. WHILE a Game is not `lobby`, THE Room_Service SHALL NOT give a newly joined participant the Participant_Identity of anyone who took part in that Game, even if that participant has left.
8. WHEN the Game becomes `finished`, THE Game_State SHALL keep the result until the Room expires.

### Requirement 4: 物語(story)

**User Story:** As a participant, I want to draw one panel of a story with the others, so that we make one story together without typing.

#### Acceptance Criteria

1. WHEN a `story` Game starts, THE Game_Service SHALL set the number of Panels equal to the number of participants (4 to 8), and each participant SHALL draw exactly one Panel, in the Turn_Order.
2. THE Game_Service SHALL give the i-th Panel (counting from 0) of N Panels the Panel_Label number `floor(i * 4 / N)`: 0 Beginning, 1 Development, 2 Twist, 3 Ending. For N = 4, each label SHALL be used exactly once.
3. THE Web_App SHALL show the participant who must draw their Panel_Label and the number of the Panel, and SHALL show the participants who are waiting whose turn it is.
4. WHEN a Panel is accepted, THE Game_Service SHALL move to the next participant in the Turn_Order; WHEN the last Panel is accepted, THE Game_Service SHALL set the Game to `finished`.
5. IF a participant's Panel is skipped, THEN THE Game_Service SHALL keep the Panel_Labels of the other Panels unchanged, and the result SHALL show a blank place for the skipped Panel.
6. WHEN the Game is `finished`, THE Web_App SHALL show the Panels in order with their Panel_Labels as one story.
7. THE story Game SHALL NOT use any text input.

### Requirement 5: お題で競う、条件に当てはまる人(描いて投票)

**User Story:** As a participant, I want everyone to draw the same prompt and then vote, so that we find who drew it best.

#### Acceptance Criteria

1. WHEN a `theme_contest` or `find_the_one` Game starts, THE Game_Service SHALL choose one Prompt at random from a fixed English list for that mode (a theme such as "a cat" for `theme_contest`, a condition such as "something round" for `find_the_one`), and SHALL show it to every participant.
2. THE Game_Service SHALL let every participant submit exactly one drawing in the Drawing_Phase, and SHALL reject a second drawing from the same participant with `wrong_phase`.
3. WHEN every participant has submitted a drawing, or a participant sends `game_skip` as in Requirement 3, THE Game_Service SHALL move to the Voting_Phase if at least 2 drawings were submitted; otherwise it SHALL set the Game to `finished` with no winner.
4. THE Game_Service SHALL let each participant who submitted a drawing vote exactly once, for a drawing of another participant, using `vote_submit`, and SHALL reject a vote for the voter's own drawing, a second vote, and a vote for a drawing that is not in the Game with `invalid_field` or `wrong_phase`.
5. WHEN every voter has voted, or a participant sends `game_skip`, THE Game_Service SHALL set the Game to `finished` and SHALL name as winners the participants whose drawings got the most votes; a tie SHALL name all tied participants, and a Game with no votes SHALL have no winner.
6. WHILE the Game is in the Voting_Phase, THE Game_View SHALL show only how many votes have been cast and how many are needed, and SHALL NOT show who voted for what.
7. THE Web_App SHALL show the winners by their name tags and the vote counts when the Game is `finished`.
8. THE two modes SHALL NOT use any text input.

### Requirement 6: このやつなんでしょう(whats_this)

**User Story:** As a participant, I want to guess what someone draws by typing, with my guess floating over the picture, so that the game feels lively.

#### Acceptance Criteria

1. WHEN a `whats_this` Game starts, THE Game_Service SHALL run one round per participant, and each participant SHALL be the Drawer in exactly one round, in the Turn_Order.
2. WHEN a round starts, THE Game_Service SHALL choose a Secret_Word at random from a fixed word list (or, when the Drawer is a bot, use the `subject` of the drawing the bot will draw), and SHALL send it only to the Drawer in a `game_secret` message.
3. THE Game_Service SHALL let the Drawer submit exactly one drawing in the round; WHEN it is accepted, the Guessing_Phase SHALL begin.
4. WHILE the Guessing_Phase is on, THE Game_Service SHALL accept `comment_submit` from every participant except the Drawer, and SHALL deliver each accepted Comment to every participant in a `comment_added` message tied to the round's drawing.
5. THE Game_Service SHALL judge a Comment as correct when its normalized form (Unicode NFKC, lower case, without spaces and symbols, katakana folded to hiragana) equals the normalized Secret_Word or one of its Aliases.
6. WHEN a correct Comment is accepted, THE Game_Service SHALL record it as the round's winner by one atomic update, so that only the first correct Comment wins; THE Game_Service SHALL give 1 point to the winner and 1 point to the Drawer, reveal the Secret_Word to everyone, and start the next round (or finish the Game after the last round).
7. WHEN a participant sends `game_skip` as in Requirement 3 during a round, THE Game_Service SHALL reveal the Secret_Word, give no points, and move on as in criterion 6.
8. IF the Drawer sends `comment_submit`, or a Comment arrives before the drawing is accepted, THEN THE Game_Service SHALL reject it with `wrong_phase`.
9. WHEN the Game is `finished`, THE Web_App SHALL show each participant's points and name the participants with the most points as winners (a tie names all).
10. A bot Drawer SHALL draw a prepared drawing; bots SHALL NOT submit Comments in this Spec.

### Requirement 7: 絵しりとり(picture_chain)

**User Story:** As a participant, I want to answer what the previous picture is and draw the next word, so that we build a chain of words and pictures.

#### Acceptance Criteria

1. WHEN a `picture_chain` Game starts, THE Game_Service SHALL ask the first participant in the Turn_Order to draw anything; each following participant SHALL first send a Comment as the Word for the previous drawing, and THEN draw the next picture; AFTER the last participant has drawn, the first participant SHALL send the Word for the last drawing, and the Game SHALL be `finished`.
2. THE Game_Service SHALL define the Hint_Char as the last character of the previous Word, after normalization, taking the character before a trailing long-vowel mark "ー" and turning a small kana into its normal size.
3. THE Game_Service SHALL require every Word, except the first, to start with the Hint_Char after normalization, and SHALL reject another Word with `invalid_word`, and the participant SHALL be able to send another Word.
4. THE Web_App SHALL show the participant who must draw the Hint_Char as an English instruction such as "Draw something that starts with X" (when there is one).
5. WHEN a participant sends `game_skip` as in Requirement 3, THE Game_Service SHALL give the skipped Word the value "-" and SHALL set the next Hint_Char to none.
6. WHEN the Game is `finished`, THE Web_App SHALL show the drawings in order, each with its Word.
7. A bot SHALL draw a prepared drawing whose `subject` starts with the Hint_Char when there is one (otherwise any prepared drawing), and SHALL send as its Word the `subject` of the previous drawing when that drawing was drawn by a bot, otherwise a word from the fixed word list that starts with the Hint_Char (otherwise any word from the list). THE Game_Service SHALL NOT apply the Hint_Char check to a bot's Word, so that a bot never stops the chain.

### Requirement 8: Comment の制限と安全

**User Story:** As a participant and as the owner of a public demo, I want text to be short and rate-limited and bad words to be blocked, so that the room stays friendly.

#### Acceptance Criteria

1. THE Game_Service SHALL accept a Comment only through `comment_submit`, only in a Room whose Room_Mode is `whats_this` or `picture_chain`, and only in a step that asks for text; otherwise it SHALL reject it with `wrong_phase`.
2. THE Game_Service SHALL remove control characters (including line breaks) from a Comment, collapse repeated spaces, and trim it; IF the result is empty or longer than Comment_Max_Chars, THEN THE Game_Service SHALL reject it with `invalid_field` and SHALL NOT shorten it silently.
3. THE Game_Service SHALL reject a Comment sent by a connection less than Comment_Interval after that connection's last accepted Comment, with `rate_limited`.
4. IF the normalized Comment contains a Banned_Word, THEN THE Game_Service SHALL reject it with `comment_blocked`, and SHALL NOT deliver, store, or log it.
5. THE system SHALL NOT log the text of any Comment, and SHALL NOT store a `whats_this` Comment after it has been delivered; the Words of a `picture_chain` Game SHALL be kept in the Game_State until the Room expires, because the result shows them.
6. THE `comment_added` message SHALL show the sender by Participant_Identity, and SHALL NOT include a connection ID.
7. THE Web_App SHALL show Comment text only as plain text, and SHALL NOT interpret it as HTML.
8. THE Web_App SHALL show a text input only for the participant who must send a Comment, only in `whats_this` and `picture_chain`; it SHALL NOT use `textarea` or `contenteditable` in any mode.

### Requirement 9: Comment の表示(流れるコメントと拡大)

**User Story:** As a participant, I want guesses to float across the picture like live comments, so that I can see everyone's guesses at once.

#### Acceptance Criteria

1. WHEN the Guessing_Phase begins, THE Web_App SHALL show the round's drawing enlarged in the upper screen.
2. WHEN a participant taps a drawing on the shared board, THE Web_App SHALL show that drawing enlarged, and SHALL let the participant close it.
3. THE Web_App SHALL show each delivered Comment flowing from right to left over the enlarged drawing for about 6 seconds, in at most 4 lanes and at most 6 Comments at the same time; Comments beyond that SHALL be left out of the overlay.
4. WHILE the participant's device asks for reduced motion, THE Web_App SHALL show the recent Comments as a still list instead of flowing text.
5. THE Comment_Overlay SHALL NOT take touches, except for its close button.
6. THE Web_App SHALL NOT show the Comment_Overlay on the small drawings of the board.
7. WHEN a round ends, THE Web_App SHALL show the revealed Secret_Word and who got it right.

### Requirement 10: 画面(役割ごとの下の画面)

**User Story:** As a participant, I want the bottom screen to show what I should do now, so that I am never confused.

#### Acceptance Criteria

1. WHILE the Game is `lobby` or `finished`, THE Web_App SHALL show the canvas, and in `lobby` SHALL also show a Start button.
2. WHILE the Game is `playing`, THE Web_App SHALL show in the bottom screen: the canvas and toolbar for a participant who may draw; the answer input (without the canvas) for a participant who must send a Comment; voting instructions for a participant who must vote; and a status message for anyone else, including a Spectator.
3. THE Web_App SHALL show who the game is waiting for, by name tag, and SHALL show a Skip button only when `game_skip` is allowed.
4. THE answer input SHALL use a font size of at least 16 px, so that iOS does not zoom the page, and SHALL keep the send button visible while the on-screen keyboard is open.
5. THE Web_App SHALL show all labels in English only, and SHALL keep the rules for the landscape message and the screen split of local-prototype.
6. WHEN the participant has to vote, THE Web_App SHALL let the participant choose a drawing on the shared board, enlarge it, and vote from the enlarged view.

### Requirement 11: ボットの複数化とゲーム中の行動

**User Story:** As a judge trying the app alone, I want bots to fill the game and play along, so that I can try every mode with one device.

#### Acceptance Criteria

1. THE Bot_Service SHALL support several bots in one Room: the first bot keeps the connection ID `bot:<roomId>` (so Rooms and bots that already exist keep working), and further bots use `bot:<roomId>:<n>` (n from 2); `isBotConnectionId` SHALL keep recognizing all of them by the `bot:` prefix.
2. THE existing behavior SHALL remain: a bot joins when a human joins a Room, and a bot replies to a human drawing in `lobby` and `finished` as in ai-host.
3. WHEN `game_start` is sent, THE Bot_Service SHALL add `max(0, Min_Players - participants)` bots before the Game starts, and SHALL NOT remove bots while the Game is `playing`.
4. WHEN the last human participant has left, THE Bot_Service SHALL remove every bot.
5. THE Bot_Service SHALL act only because a message arrived (a human message, or the action of another bot that the human message caused); it SHALL NOT use a resident timer.
6. THE Bot_Service SHALL wait Game_Bot_Delay before each bot action, and SHALL perform at most Max_Bot_Actions bot actions for one message, so that one Lambda invocation stays well within its time limit.
7. THE Bot_Service SHALL make bots take actions through the same Room_Service and Game_Service path as humans, and SHALL NOT give bots any other way to change the Game.
8. THE Bot_Service SHALL choose the content of a bot action as follows: a prepared drawing for any drawing step (preferring one whose `subject` matches the Prompt when there is one); a vote for a random drawing that is not the bot's own; a Word as in Requirement 7.
9. THE system SHALL NOT send any message to a bot (the existing guard remains).

### Requirement 12: 秘密の扱い

**User Story:** As a participant, I want the secret word to stay secret until the round ends, so that the game is fair.

#### Acceptance Criteria

1. THE Game_Service SHALL send the Secret_Word only to the Drawer's connection, in `game_secret`.
2. THE Game_View, `room_joined`, error messages, logs, and every message sent to anyone except the Drawer SHALL NOT contain the Secret_Word before the round ends.
3. WHEN a participant joins in the middle of a round, THE system SHALL NOT give that participant the Secret_Word.
4. THE Game_View SHALL NOT contain any participant's `connectionId`.
5. WHILE the Game is in the Voting_Phase, THE system SHALL NOT reveal who voted for which drawing, to anyone, until the Game is `finished`; after that, only the vote counts SHALL be shown.

### Requirement 13: 契約・保存・実行環境

**User Story:** As a developer, I want the change to be additive and to behave the same locally and on AWS, so that nothing breaks.

#### Acceptance Criteria

1. THE change to the existing messages SHALL only add `mode` to `room_created` and `room_joined`; no existing field SHALL change its name, type, or meaning.
2. THE contract SHALL add the client messages `game_start`, `game_skip`, `comment_submit`, `vote_submit` and the server messages `game_state`, `game_secret`, `comment_added`, and the error codes `rate_limited`, `comment_blocked`, `wrong_phase`, `invalid_word`.
3. THE `ConnectionState` SHALL gain an optional `lastCommentAt`; a stored state without it SHALL be read as "no Comment yet".
4. THE `Room` SHALL gain `mode` and `game` (and a Version for `game`); a Room stored without them SHALL be readable and SHALL be treated as having no Room_Mode.
5. THE `RoomStore` SHALL gain one atomic compare-and-set operation for the Game_State; the in-memory and the DynamoDB implementations SHALL pass the same contract tests, including concurrent updates.
6. THE `local-server` and the Lambda handler SHALL use the same Room_Service, Game_Service, and Bot_Service code.
7. THE parser SHALL validate every new message (`missing_field`, `invalid_field`, `unknown_type`), SHALL drop unknown fields, and SHALL keep the rule that no message carries a latitude or longitude; `MESSAGE_SPECS` and the README table of the core package SHALL list the new messages.
8. THE Game_View message SHALL stay within `MAX_MESSAGE_BYTES`.
9. WHEN a Room expires, THE system SHALL delete its Game_State with it.

### Requirement 14: テスト

**User Story:** As a developer, I want automated tests for the rules, so that I can change them safely.

#### Acceptance Criteria

1. THE project SHALL have Vitest tests for each mode's rules as pure functions of the state, including property-based tests with fast-check for: the Panel_Label split, vote counting and ties, the Hint_Char rule, the normalization of answers, and "only the first correct Comment wins".
2. THE project SHALL have a test that serializes every message sent to a connection other than the Drawer during a `whats_this` round and asserts that none contains the Secret_Word.
3. THE project SHALL have contract tests for the compare-and-set operation of the Game_State, run against the in-memory store and the DynamoDB store (with the existing test double), including two simultaneous updates with the same Version.
4. THE project SHALL have tests for the Comment rules with a manual clock: length, control characters, rate limit, Banned_Words, and the steps and modes in which text is refused.
5. THE project SHALL have tests that drive the bots with a manual scheduler: bots fill the Room to Min_Players, a bot takes its turn after a human message, no more than Max_Bot_Actions bot actions run for one message, and bots are removed when the last human leaves.
6. THE project SHALL have tests for the Web_App: the reducer for each new message, the banner, the bottom screen for each role, the answer input only in the two modes (a static check replaces the old "no input anywhere" check), the Comment_Overlay with a fake clock, and reduced motion.
7. THE project SHALL have a check that the source of the Web_App does not use `dangerouslySetInnerHTML`.

### Requirement 15: 方針と文書の更新

**User Story:** As a team, I want the written rules to match the product, so that nobody is surprised by the text feature.

#### Acceptance Criteria

1. THE team SHALL update `.kiro/steering/product.md` so that the rule "no text input" has one exception: the answers of `whats_this` and the Words of `picture_chain`; the description of the pull request SHALL say so.
2. THE team SHALL update requirement 1.3 of local-prototype to the same exception, and the tests that check it.
3. THE team SHALL describe the five modes, and how a single judge can try them with bots, in `docs/judges.md`.
4. THE team SHALL record the changes to ai-host (several bots per Room) in the requirements and the design of ai-host.
