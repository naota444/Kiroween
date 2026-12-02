# Requirements Document

## Introduction

4つの「部屋の目的(モード)」のどれかで、目的に沿った1回きりのミニゲームが遊べるようにする。**ゲームは人だけで遊ぶ。** Start には、人の参加者が2人以上必要で、1人のときは Start できない。**ボットは部屋に入らない**(プレイテスト 1 で止めた。ボットのコードと手描きの絵は残す)。モードは、部屋を作るときではなく、人が Start を押したときに、4つの中から同じ確率でランダムに1つ決まる(`find_the_one` は、プレイテスト 1 で Start の対象から外した)。ロビー(開始前)の間は、上の画面に「Start で遊ぶゲームが決まる」ことを出し、決まったあとに、モードの名前と一行の説明を出す。ゲームの開始は人が押す。ゲーム中は、AI 司会者(ai-host)のコメントを出さない。1台だけで試す審査員は、AI のコメントを試せる(ボットはいない)。ゲームは、タブ2つ(または2台)で試す。

モードの型は次の5つで、このうち Start で選ばれて遊べるのは、`find_the_one` を除く4つである(プレイテスト 1)。

| モード(内部名)                | 遊び方                                                                                                                       | 判定                                         |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| お題で競う(`theme_contest`)    | 全員が同じお題を描く。誰がお題に沿って一番うまく描けたかを決める                                                             | 参加者の投票                                 |
| 絵しりとり(`picture_chain`)    | 番の人は、言葉を宣言せずに絵だけを描く。次の人は、前の絵を見て、しりとりでつながるものを描く。絵が送られるたびに AI が絵を英単語の候補(多くて3つ)として読み、前の絵の候補とどの組み合わせもつながらないか、つながる単語が前に出た単語と同じなら、そこで終わる。終わったら、各自が「何を描いたつもりだったか」を文字で送り、絵・つもり・AI の読み・つながりを並べる(チェーン v3) | なし(何ターン続いたかと、終わった理由を見せる。勝者はいない) |
| このやつなんでしょう(`whats_this`) | 出題者が、秘密の言葉を絵に描く。ほかの人は答えを文字で送る。答えは絵の上を流れ、そのラウンドの答えは、誰が何と答えたかが一覧に残る。順番に出題者が交代する                     | サーバーが、決めておいた答えと自動で照合する |
| 物語(`story`)                  | お題(物語の出だし)を見て、4コマ(人が4人より多いときは人数分。最大8)を、順番を繰り返しながら1コマずつ描き、1つの物語にする。起承転結を意識する。文字はない | なし(完成すると終わり)                       |
| 条件に当てはまる人(`find_the_one`) | (Start では選ばない。お題で競うとの違いが分からなかったため)全員が、同じ「条件」(例: 丸いもの)に当てはまる絵を描く。条件に一番当てはまった人を決める                                     | 参加者の投票                                 |

この Spec が足すもの:

1. **モードの決定と表示**: Start を受けたときに、遊べる4つの中からランダムに1つ決め、上の画面に名前と一行の説明を出す。ロビーの間は、まだ決まっていないことを出す
2. **ゲームの進行**: ロビー(開始前)→ プレイ中 → 終了。開始(人が2人以上)、順番、投票、スキップ。1つの部屋で、ゲームは1回きり
3. **4つのモードの規則**(`find_the_one` の規則は、Start では使わないが、コードに残す)
4. **ボットは部屋に入らない**: 人が部屋に入っても、ボットは加わらない(ボットのコードは残し、設定で戻せる)。順番と投票は、人だけで作る。ゲーム中は AI 司会者も止める
5. **テキストの限定的な解禁**: 文字入力は、`whats_this` と `picture_chain` の、答えを送る場面だけ。長さ、頻度、禁止語を制限する。`whats_this` の答えは、拡大した絵の上を右から左へ流し、同じ答えを、誰が何と答えたかが分かる一覧にも残す(プレイテスト 1)
6. **サーバー側の実装**: ゲームの状態の保存と原子的な更新、秘密の言葉の扱い、新しいメッセージ

### プレイテスト 1 の変更

みんなで遊んだ結果、次の3つを変えた。ほかの要件は変えない。

1. **`find_the_one` を Start で選ばない。** `theme_contest` とほぼ同じで、違いが分からなかったため。Start で選ぶ対象(`ENABLED_MODES`)から外す。型の一覧(`ROOM_MODES`)とパーサーが読める値は残し、古い部屋の状態を壊さない(要件 1.3、5.15)。画面と文書の「5つのゲーム」は「4つ」にする
2. **ボットを部屋に入れない。** ゲームは人が2人以上で遊ぶので、ボットがいても Start が押せず、分かりにくかったため。人が部屋に入ってもボットは加わらない(要件 11、ai-host の要件 1)。AI 司会者のコメントは、ボットがいなくても、ロビーとゲームのあとに今までどおり出る。「審査員が1人・1台でもすべてを試せる」という方針は外し、1台では AI のコメントを、ゲームはタブ2つ(または2台)で試す(要件 15)
3. **`whats_this` の答えを一覧で残す。** 答えが絵の上を流れて消えるため、誰が何と答えたか、誰が当てたかが分からなかった。そのラウンドの答えを、全員分、一覧で残し、最初の正解を目立たせる。得点の規則は変えない(要件 6.10〜6.13)

### プレイテスト 2 の変更

プレイテスト 1 の残りとして、次の5つを変えた。

1. **`theme_contest` で自分の絵にも投票できる。** 1人1票は変えない。同点のときの AI 審査員も今までどおり(要件 5.4、5.5)。規則は `find_the_one` と共有なので、`find_the_one` も同じになる(Start では選ばれない)
2. **`whats_this` は人が3人以上のときだけ遊ぶ。** 2人では答える人が1人しかおらず、当てる競争にならないため。Start に必要な人数(2人)は変えず、モードごとに必要な人数(Mode_Min_Humans)を持たせる。人が2人のときの Start は、残りの3つから選ぶ(要件 1.3、6.1)。ゲームの途中で人が抜けて2人になっても、続ける(要件 6.14)
3. **`story` のお題を、誰でも知っている昔話・童話にする。** 今のお題は盛り上がらず、何を描けばよいか分かりにくかったため。4コマ(Beginning、Middle、Twist、Ending)で描ける話で、著作権の切れた昔話・童話だけにする。特定の会社の映画や作品の名前・キャラクターは使わない(要件 4.8)
4. **投票の場面では、下の画面のキャンバスを隠し、上の画面の絵を大きく見られるようにする**(要件 10.8)
5. **結果の画面は、すべてのモードで、勝者と点数(勝ち負けのないモードは結果の要約)を一番上に出し、その下に結果の中身を並べる。** はみ出して見えない所がないよう、全部見られるようにする(要件 10.9)

### しりとりの作り直し(チェーン v3)

遊んでみて、言葉を先に宣言する形(word → draw)は面白くなかった。`picture_chain` を次の形に作り直す(要件 7 を書き直した)。

1. 番の人は、言葉を送らずに絵だけを描く。次の人は、前の絵を見て、しりとりでつながるものを描く
2. 絵が送られるたびに、AI_Reader が絵を英単語の候補(Candidates。多くて3つ。例: cat、kitten、kitty)として読む。前の絵の候補と今の絵の候補の、どれかの組み合わせがしりとりでつながれば ✓。どの組み合わせもつながらない(✗)か、つながりに使える単語が前に出た Reading と同じなら、そこでゲームの描く部分を終える
3. Reading は、ゲーム中は誰にも見せない(終わったあとで公開する)
4. AI_Reader が使えないとき(失敗、時間切れ、1日の上限、候補なし)は、つながったとみなして続け、Turn の上限で終える。読めなかった Turn があったことは、結果の要約に1行出す
5. Turn の上限: 人が2人なら6、3人なら9、4人以上なら人数×2(2周。最大16)
6. 描く部分が終わったら、1番目の Turn から順に、その絵を描いた人が、何を描いたつもりだったか(Intent)を文字で送る(20文字、2秒に1回、禁止語の制限は今までどおり。45秒で飛ばせる)
7. 結果: 絵を順に並べ、それぞれに Intent、Reading、つながり(✓/✗)を出す。どこで、なぜ終わったか(✗、同じ単語、上限まで続いた)を出す。結果の画面は、要約(何ターン続いたかと終わった理由)が上、中身が下の形(要件 10.9)

### 前提(依存)

- Spec「local-prototype」の `RoomService`、`RoomStore`、メッセージ型・パーサー、画面(`apps/web`)が実装済みであること
- Spec「aws-deploy」の `DynamoDbRoomStore`、`DynamoDbConnectionStore`、Lambda ハンドラーが実装済みであること。この Spec は、それらに手を加える
- Spec「ai-host」の `BotService`、`bot-ports`、事前に用意した絵(`BOT_DRAWINGS`、各絵に `subject` がある)が実装済みであること。この Spec は、ゲーム中のボットを止める(ボットの数と、lobby と finished での動きは変えない)
- スクロールで過去の絵を見返すことは、すでに実装済み(共有ボードは縦にスクロールでき、部屋ごとに直近50枚を保持して、入室した人にも送る)。この Spec では、そのまま使う

### 範囲外

- 部屋の目的の変更、ゲームのやり直し(同じ部屋で2回目)、複数ラウンド制の長いゲーム
- 文字のチャット。文字は、`whats_this` と `picture_chain` の答えだけ
- AI による判定。ただし、描いて投票の同点を AI の審査員が決めることは範囲内(要件 5.9〜5.14)。AI の司会(`ai_comment`)は、`lobby` と `finished` では今までどおりで、`playing` の間は止める(要件 11.6)
- ボットがゲームに加わること(絵、投票、答え、しりとりの言葉)。ボットを部屋に入れること(プレイテスト 1 で止めた)。`find_the_one` を遊べるようにすること(プレイテスト 1 で外した。違いを出せたときに戻す)。1人でゲームを遊べること。AI(Bedrock)が、人の絵を見て、ボットとして `whats_this` の答えを送る機能は、任意のタスク(タスク 6.4)で、ゲームがすべて終わった後にだけ検討する。入れるときは、ゲーム中の AI の規則(要件 11.6、12.6)を、そのとき改めて決める
- 常駐のタイマー(Lambda にはないため)。進行は、メッセージを受けたときだけ進む
- 日本語の「ん」で終わると負け、長音や小さい仮名の細かい規則(基本の規則だけ)
- 部屋の一覧(`room_list`)にモードを出すこと

## Glossary

- **Room_Mode**: 部屋の目的。`theme_contest`、`picture_chain`、`whats_this`、`story`、`find_the_one` のどれか1つ。部屋の作成時には決まっておらず(`null`)、Game_Start を受けたときに決まる。決まったあとは、部屋が消えるまで変わらない
- **Min_Humans**: Game_Start に必要な、人の参加者数。2。ボットは数えない。Mode_Min_Humans の最小値と同じ
- **Mode_Min_Humans**: モードごとに、そのモードを Start で選べる人の参加者数の下限。`whats_this` は 3、ほかのモードは 2(プレイテスト 2)
- **Human_Participant**: 参加者のうち、ボットでないもの(接続 ID が `bot:` で始まらない)。ゲームに加わるのは、Human_Participant だけである
- **Game**: 1つの部屋で行う、Room_Mode に沿った1回きりのミニゲーム。状態は `lobby`、`playing`、`finished` のどれか
- **Lobby**: ゲームの開始前。今までどおり自由に描ける
- **Game_Start**: ゲームを始める操作。人の参加者が `game_start` を送る
- **Turn_Order**: ゲームの開始時にランダムに決める、Human_Participant の順番(ボットは入らない)
- **Spectator**: ゲームの途中で部屋に入った人。公開された情報はすべて見られるが、操作はできない
- **Drawing_Phase**: 絵を描いて送る場面
- **Voting_Phase**: 他の人の絵に1票ずつ入れる場面
- **Guessing_Phase**: `whats_this` で、出題者の絵に対して答え(Comment)を送る場面
- **Prompt**: `theme_contest` のお題(例: a cat)、または `find_the_one` の条件(例: something round)。英語の固定の一覧から、ゲームの開始時に1つ選ぶ。全員に見せる
- **Secret_Word**: `whats_this` の出題者だけが知る答え。サーバーが一覧から選ぶ
- **Alias**: Secret_Word と同じと認める別の表記(例: cat に対する kitty、ねこ、猫)
- **Comment**: 参加者が文字で送る短いテキスト。`whats_this` では答え(Guess)、`picture_chain` では、描く部分が終わったあとの自分の絵の Intent(ゲーム中は誰にも見せない)
- **Comment_Overlay**: 拡大した絵の上に、Comment を右から左へ流す表示
- **Comment_Max_Chars**: Comment の最大文字数。20(Unicode のコードポイント)
- **Comment_Interval**: 同じ接続が Comment を送れる最短の間隔。2秒
- **Banned_Words**: Comment に含めてはいけない言葉の一覧(英語と日本語。チームが管理する)
- **Panel**: `story` の1コマ。人が順番に1コマずつ描く(人が4人未満のときは、順番を繰り返して、同じ人が2コマ以上描く)
- **Story_Prompt**: `story` のお題。物語の出だしを表す、英語の短い文(例: "A cat goes on an adventure")。英語の固定の一覧から、ゲームの開始時に1つ選び、全員に見せる
- **Panel_Label**: Panel に付く、物語の段階の名前。Beginning、Middle、Twist、Ending(起承転結)
- **Hint_Char**: `picture_chain` で、つながりを判定するための文字。前の単語の最後の文字(英語は最後の1文字。最後の「ー」を除き、小さい仮名は大きくする)。ゲーム中は、誰にも見せない
- **Turn**: `picture_chain` の1番。番の人が絵を1枚描く(言葉は送らない)
- **AI_Reader**: `picture_chain` で、絵1枚を英単語の候補(多くて3つ)として読む AI(Amazon Bedrock、または固定のモック)。ai-host の AI 司会者とも AI_Judge とも別のインターフェース(`AiWordReader`)で、1日の上限(Ai_Daily_Cap)だけを共有する。`ai_comment` は送らない
- **Candidates**: AI_Reader が1枚の絵について返した単語(多くて3つ。もっともらしい順)。それぞれ整形して、小文字の英字だけにしたもの。重複と、整形して空になるものは除く。1つも残らなければ、その Turn は「読めなかった」(null)
- **Reading**: その Turn の読み。前の Turn の候補とつながった組み合わせの、今の Turn の側の単語(つながりを使わないときは、候補のうち最初の使えるもの)。結果に出す。読めなかった Turn は null
- **Intent**: `picture_chain` で、描いた人が、その絵を何のつもりで描いたかを、描く部分が終わったあとに送る文字(Comment)
- **Chain_End**: `picture_chain` の描く部分が終わった理由。`broken`(つながらない)、`repeat`(前に出た Reading と同じ)、`limit`(Turn の上限)、`left`(人が2人未満になった)のどれか
- **Link**: `picture_chain` で、前の Turn の候補と今の Turn の候補の、どれかの組み合わせがしりとりの規則でつながっていること(✓)。どれもつながらなければ ✗。どちらかの Turn が読めなかった(候補なし)ときは、つながったとみなす
- **Judging_Phase**: 描いて投票で、最多票が2人以上の同点になったときの場面(`step = 'judging'`、Game は `playing` のまま)。AI_Judge の答えを待つ
- **AI_Judge**: 同点の絵の中から勝者を1人選び、理由を英語で1行返す AI(Amazon Bedrock、または固定のモック)。呼ぶのは、Judging_Phase に入ったときの1回だけ。ai-host の AI 司会者とは別のインターフェース(`AiJudge`)で、1日の上限(Ai_Daily_Cap)だけを共有する
- **Skip_After**: `game_skip` が使えるようになるまでの待ち。その場面の開始から45秒
- **Game_State**: サーバーが保存する、ゲームの全状態(秘密を含む)
- **Game_View**: Game_State から秘密を除いた、全員に見せてよい部分。`game_state` メッセージで配る
- **Version**: Game_State の更新ごとに1ずつ増える整数。更新の衝突を防ぐ
- **Room_Service**: local-prototype の部屋ロジック(この Spec で拡張する)
- **Game_Service**: この Spec で足す、ゲームの進行ロジック
- **Bot_Service**: ai-host の、ボットを動かすロジック(この Spec では、ゲーム中に止めるだけ)
- **Web_App**: `apps/web`

---

## Requirements

### Requirement 1: モードの決定と表示

**User Story:** As a participant, I want the game to be chosen at random when someone presses Start, so that each game is a surprise for everyone in the room.

#### Acceptance Criteria

1. THE Game_Service SHALL use one Min_Humans for all Room_Modes: 2. A Game is played by human participants only (requirement 2.3), so every mode can be played with Min_Humans human participants.
2. WHEN a Room is created, THE Room SHALL have no Room_Mode, and THE Room_Service SHALL send `mode: null` in `room_created`, and in `room_joined` while the Game is `lobby`.
3. WHEN a `game_start` is accepted (requirement 2.3), THE Game_Service SHALL choose exactly one of the Room_Modes in `ENABLED_MODES` at random with equal probability, and SHALL NOT change it for the life of the Room. `ENABLED_MODES` has 4 modes (`story`, `theme_contest`, `whats_this`, `picture_chain`); `find_the_one` is not in it (playtest 1), but stays in `ROOM_MODES`. THE Game_Service SHALL choose only among the modes of `ENABLED_MODES` whose Mode_Min_Humans is at most the number of Human_Participants (playtest 2): with two Human_Participants, it chooses one of `story`, `theme_contest` and `picture_chain` with equal probability, and with three or more, one of the 4 modes. IF no mode is left (only possible with a test setting of `ENABLED_MODES`), THEN THE Game_Service SHALL reject `game_start` with `not_enough_players` and SHALL NOT change the Game.
4. THE Game_Service SHALL write the chosen Room_Mode in the same atomic update that sets the Game to `playing`, so that nobody can see a `playing` Game without its Room_Mode.
5. THE Game_Service SHALL take the random number generator as an injected dependency, so that tests can fix the chosen Room_Mode.
6. WHILE the Game is `playing` or `finished`, THE Room_Service SHALL include the Room_Mode in `room_joined`, and THE Game_View SHALL carry it; WHILE the Game is `lobby`, the Game_View SHALL carry `mode: null`.
7. WHILE a participant is in a Room whose Game is `lobby`, THE Web_App SHALL show in the upper screen, below the header, an English banner that says the game is chosen when someone presses Start, and SHALL NOT show a mode name. WHILE the Game is `playing` or `finished`, THE Web_App SHALL show the mode name and a one-line rule in English in the same place.
8. WHILE a Room has no Game (a Room created before this feature), THE Web_App SHALL NOT show the banner, and the Room SHALL behave as it did before.
9. THE `room_list` message and its entries SHALL NOT change.

### Requirement 2: ロビーとゲームの開始

**User Story:** As a participant, I want to start the game when everyone is ready, so that the game does not begin before people arrive.

#### Acceptance Criteria

1. WHEN a Room is created, THE Game SHALL be in `lobby`, and drawing SHALL work as in local-prototype.
2. WHILE the Game is in `lobby`, THE Game_Service SHALL reject mode actions (`comment_submit`, `vote_submit`, `game_skip`) with the error code `wrong_phase`.
3. WHEN a human participant sends `game_start` while the Game is in `lobby` and the Room has at least Min_Humans Human_Participants (bots are not counted), THE Game_Service SHALL decide the Room_Mode as in requirement 1.3, decide the Turn_Order at random among the Human_Participants only, set the Game to `playing`, and send the Game_View to every participant. THE Bot_Service SHALL NOT add bots for this.
4. IF `game_start` is sent while the Game is not in `lobby`, THEN THE Game_Service SHALL reject it with `wrong_phase`, and SHALL NOT change the Game.
5. IF `game_start` is sent by a connection that is not a participant of the Room, THEN THE Game_Service SHALL reject it with `invalid_field`.
6. WHEN a participant joins a Room whose Game is `playing`, THE Room_Service SHALL make that participant a Spectator, and SHALL send the Game_View right after `room_joined`.
7. WHEN the Game is `finished`, THE Room SHALL allow free drawing again, and THE Game SHALL NOT be restarted in the same Room.
8. IF `game_start` is sent while the Game is in `lobby` and the Room has fewer than Min_Humans Human_Participants (bots are not counted), THEN THE Game_Service SHALL reject it with the error code `not_enough_players`, and SHALL NOT change the Game.

### Requirement 3: ゲーム進行の共通の規則

**User Story:** As a participant, I want the game to keep going even when someone leaves or is slow, so that it does not get stuck.

#### Acceptance Criteria

1. THE Game_Service SHALL be the only place that changes the Game_State, and SHALL write each change with the expected Version, so that two simultaneous actions can never both succeed when only one is allowed.
2. WHILE the Game is `playing`, THE Room_Service SHALL accept a `drawing_submit` only from a participant who may draw at that moment, and SHALL reject any other with `wrong_phase` without storing or delivering the drawing.
3. WHEN the participant who must act leaves the Room or disconnects, THE Game_Service SHALL skip that participant's action and continue.
4. WHEN the last human participant leaves a Room whose Game is `playing`, THE Game_Service SHALL set the Game to `finished` with no winner.
5. WHEN a human participant sends `game_skip` at least Skip_After after the current step began, THE Game_Service SHALL end the current step as defined by the mode; otherwise it SHALL reject it with `wrong_phase`.
6. THE system SHALL NOT use timers to advance a Game; every change SHALL be caused by a message of a human participant.
7. WHILE a Game is not `lobby`, THE Room_Service SHALL NOT give a newly joined participant the Participant_Identity of anyone who took part in that Game, even if that participant has left.
8. WHEN the Game becomes `finished`, THE Game_State SHALL keep the result until the Room expires.

### Requirement 4: 物語(story)

**User Story:** As a participant, I want to draw one panel of a story with the others, so that we make one story together without typing.

#### Acceptance Criteria

1. WHEN a `story` Game starts, THE Game_Service SHALL set the number of Panels to the larger of 4 and the number of Human_Participants (4 to 8), and the Human_Participants SHALL draw the Panels one at a time in the Turn_Order, repeating the Turn_Order from its start when it runs out (two participants draw A, B, A, B; three draw A, B, C, A).
2. THE Game_Service SHALL give the i-th Panel (counting from 0) of N Panels (N is 4 to 8) a Panel_Label number (0 Beginning, 1 Middle, 2 Twist, 3 Ending) of `floor(i * 4 / N)`, so that for N = 4 each label is used exactly once (Beginning, Middle, Twist, Ending). For every N from 4 to 8, the numbers SHALL never decrease, the first Panel SHALL be Beginning, and the last Panel SHALL be Ending.
3. THE Web_App SHALL show the participant who must draw the Story_Prompt, the number and the Panel_Label of the current Panel (for example "Panel 3 of 4: Twist"), and the previous Panel enlarged when there is one; and SHALL show the participants who are waiting the Story_Prompt and whose turn it is (for example "<name tag> is drawing panel 3: Twist").
4. WHEN a Panel is accepted, THE Game_Service SHALL move to the next Human_Participant in the Turn_Order who is still in the Room; WHEN the last Panel is accepted, THE Game_Service SHALL set the Game to `finished`.
5. IF a participant's Panel is skipped, THEN THE Game_Service SHALL keep the Panel_Labels of the other Panels unchanged, and the result SHALL show a blank place for the skipped Panel.
6. WHEN the Game is `finished`, THE Web_App SHALL show the Story_Prompt as the heading and the Panels in order with their Panel_Labels and the name tag of who drew each one, as one story.
7. THE story Game SHALL NOT use any text input.
8. WHEN a `story` Game starts, THE Game_Service SHALL choose one Story_Prompt at random from a fixed English list of about 20 well-known folk tales and fairy tales whose stories can be drawn in four panels (Beginning, Middle, Twist, Ending), such as "The Three Little Pigs" or "The Tortoise and the Hare" (playtest 2). The list SHALL contain only tales in the public domain (old folk tales, fables and fairy tales), SHALL NOT contain the name of a film or work of a particular company or any of its characters, and SHALL be suitable for children. THE Game_Service SHALL choose it using only the random number generator given to the Game, and SHALL show it to every participant in the `prompt` field of `GameView` (a field that already exists).
9. WHEN a participant leaves while the Game is `playing`, THE Game_Service SHALL skip that participant's turns and go on with the remaining Human_Participants in the Turn_Order; if it is the leaving participant's turn, that Panel is left blank. WHEN fewer than 2 Human_Participants remain, THE Game_Service SHALL set the Game to `finished` with the Panels drawn so far.

### Requirement 5: お題で競う、条件に当てはまる人(描いて投票)

**User Story:** As a participant, I want everyone to draw the same prompt and then vote, so that we find who drew it best.

#### Acceptance Criteria

1. WHEN a `theme_contest` or `find_the_one` Game starts, THE Game_Service SHALL choose one Prompt at random from a fixed English list for that mode (a theme such as "a cat" for `theme_contest`, a condition such as "something round" for `find_the_one`), and SHALL show it to every participant.
2. THE Game_Service SHALL let every participant submit exactly one drawing in the Drawing_Phase, and SHALL reject a second drawing from the same participant with `wrong_phase`.
3. WHEN every participant has submitted a drawing, or a participant sends `game_skip` as in Requirement 3, THE Game_Service SHALL move to the Voting_Phase if at least 2 drawings were submitted; otherwise it SHALL set the Game to `finished` with no winner.
4. THE Game_Service SHALL let each participant who submitted a drawing vote exactly once, for any drawing of the Game, the voter's own drawing included (playtest 2), using `vote_submit`, and SHALL reject a second vote with `wrong_phase` and a vote for a drawing that is not in the Game with `invalid_field`.
5. WHEN every voter has voted, or a participant sends `game_skip` in the Voting_Phase, THE Game_Service SHALL count the votes. IF exactly one drawing has the most votes, THEN THE Game_Service SHALL set the Game to `finished` and name the owner of that drawing as the only winner. IF no vote was cast, THEN it SHALL set the Game to `finished` with no winner. IF two or more drawings share the most votes (a tie), THEN it SHALL move the Game to the Judging_Phase (criterion 9) instead of finishing it. With two Human_Participants, the votes tie one to one whenever the two vote for different drawings (each for their own, or each for the other), and the Game goes to the Judging_Phase; when both vote for the same drawing, its owner wins.
6. WHILE the Game is in the Voting_Phase, THE Game_View SHALL show only how many votes have been cast and how many are needed, and SHALL NOT show who voted for what.
7. THE Web_App SHALL show the winners by their name tags and the vote counts when the Game is `finished`.
8. THE two modes SHALL NOT use any text input.
9. WHEN the Game moves to the Judging_Phase, THE Game_Service SHALL keep the Game `playing` with `step = 'judging'`, SHALL send the new Game_View to everyone, and SHALL call the AI_Judge exactly once for that Game. The input of the AI_Judge SHALL be the Prompt and the tied drawings only (at most 8 images, each with an opaque id); it SHALL NOT include names, identities, who voted for what, or the vote counts. The Room's `roomId` MAY be passed for logs only and SHALL NOT reach the model.
10. IF the AI_Judge picks one of the tied drawings, THEN THE Game_Service SHALL set the Game to `finished` with the owner of that drawing as the only winner, and SHALL put `judge: { winner, reason }` into the result, where `reason` is one line of English text of at most `MAX_AI_TEXT_LENGTH` characters. The write SHALL be one atomic update (requirement 3.1).
11. IF the AI_Judge cannot be used, THEN THE Game_Service SHALL set the Game to `finished` as a tie, as in criterion 5 before this feature (all tied participants are winners) and with `judge: null`. "Cannot be used" means: the call failed, took longer than 8 seconds, the answer was not valid (not JSON of the agreed form, a number outside the range, an empty reason), the AI_Judge judged the drawings inappropriate (unsafe), the Ai_Daily_Cap was reached, or fewer than two of the tied drawings were available as images.
12. THE AI_Judge call SHALL count against the Ai_Daily_Cap in the same way as an `ai_comment` (one Ai_Slot claim), SHALL NOT use the Ai_Call_Window of the Room, and SHALL NOT send `ai_comment`. The AI_Judge SHALL NOT be called in any other situation (not in `lobby`, `finished`, a Room without a Game, or any other step or mode).
13. WHILE the Game is in the Judging_Phase, THE Game_Service SHALL reject `drawing_submit`, `vote_submit` and `comment_submit` with `wrong_phase`, and SHALL accept `game_skip` at least Skip_After after the Judging_Phase began, which sets the Game to `finished` as a tie with `judge: null`. A result of the AI_Judge that arrives after the Game left the Judging_Phase SHALL be discarded. WHEN the last human participant leaves, the Game becomes `finished` with no winner (requirement 3.4); a human who leaves during the Judging_Phase SHALL NOT stop the judging.
14. WHILE the Game is in the Judging_Phase, THE Web_App SHALL show everyone "The AI judge is deciding…". WHEN the Game is `finished` with a `judge`, THE Web_App SHALL show the winner's name tag with "AI judge's pick" and the `reason`, as plain text (never as HTML). WHEN `judge` is `null`, THE Web_App SHALL show the result as before (the tied winners and the vote counts).
15. THE Game_Service SHALL NOT start a `find_the_one` Game, because `find_the_one` is not in `ENABLED_MODES` (requirement 1.3). The rules of criteria 1 to 14 for `find_the_one` stay in the code, and `find_the_one` SHALL stay in `ROOM_MODES` and in what the parser reads, so that a stored Game or a `game_state` of that mode (from a Room created earlier) is still read and shown.

### Requirement 6: このやつなんでしょう(whats_this)

**User Story:** As a participant, I want to guess what someone draws by typing, with my guess floating over the picture, so that the game feels lively.

#### Acceptance Criteria

1. WHEN a `whats_this` Game starts, THE Game_Service SHALL run one round per Human_Participant, and each Human_Participant SHALL be the Drawer in exactly one round, in the Turn_Order. THE Mode_Min_Humans of `whats_this` SHALL be 3 (playtest 2): with two Human_Participants there is only one answerer in each round and no race to guess first, so THE Game_Service SHALL NOT start a `whats_this` Game with fewer than three Human_Participants (requirement 1.3).
2. WHEN a round starts, THE Game_Service SHALL choose a Secret_Word at random from a fixed word list, and SHALL send it only to the Drawer in a `game_secret` message.
3. THE Game_Service SHALL let the Drawer submit exactly one drawing in the round; WHEN it is accepted, the Guessing_Phase SHALL begin.
4. WHILE the Guessing_Phase is on, THE Game_Service SHALL accept `comment_submit` from every participant except the Drawer, and SHALL deliver each accepted Comment to every participant in a `comment_added` message tied to the round's drawing.
5. THE Game_Service SHALL judge a Comment as correct when its normalized form (Unicode NFKC, lower case, without spaces and symbols, katakana folded to hiragana) equals the normalized Secret_Word or one of its Aliases.
6. WHEN a correct Comment is accepted, THE Game_Service SHALL record it as the round's winner by one atomic update, so that only the first correct Comment wins; THE Game_Service SHALL give 1 point to the winner and 1 point to the Drawer, reveal the Secret_Word to everyone, and start the next round (or finish the Game after the last round).
7. WHEN a participant sends `game_skip` as in Requirement 3 during a round, THE Game_Service SHALL reveal the Secret_Word, give no points, and move on as in criterion 6.
8. IF the Drawer sends `comment_submit`, or a Comment arrives before the drawing is accepted, THEN THE Game_Service SHALL reject it with `wrong_phase`.
9. WHEN the Game is `finished`, THE Web_App SHALL show each participant's points and name the participants with the most points as winners (a tie names all).
10. THE Web_App SHALL keep every Comment of a round as an answer list, in the order received, in addition to the flowing overlay (requirement 9.3): each entry shows the name tag of the sender and the text, and SHALL NOT disappear when its flow ends. The list SHALL be shown in the upper screen to every participant, the Drawer and the Spectators included, while the Guessing_Phase is on.
11. THE `comment_added` message SHALL carry `correct: true` for the Comment that won the round (criterion 6), and `correct: false` for every other Comment. THE Web_App SHALL make that entry stand out in the list (a check mark and a "Winner" label next to the name tag), so that everyone can see who answered what and who guessed it. A round that ended by `game_skip` or by the Drawer leaving has no such entry.
12. WHEN a round ends, THE Web_App SHALL keep the list of that round visible with the revealed Secret_Word while the next round's Drawing_Phase is on. The next round's Guessing_Phase SHALL start with an empty list. THE Web_App SHALL keep the lists of every round of the Game (up to one round per Human_Participant, at most `MAX_PARTICIPANTS`), and WHEN the Game is `finished`, SHALL show all of them on the result screen with the points, one after another in round order, each under a heading `Round <n>`, so that the participant can scroll through every round.
13. THE scoring SHALL NOT change: 1 point to the first correct Comment's sender and 1 point to the Drawer, one round per Human_Participant, the most points win. THE limits of Requirement 8 (20 characters, one Comment per 2 seconds per connection, Banned_Words) SHALL apply as before, and the Secret_Word SHALL NOT reach anyone but the Drawer before the round ends (Requirement 12); the Comment that won the round is delivered at the moment the round ends.
14. WHEN a participant leaves a `whats_this` Game and two Human_Participants remain, THE Game_Service SHALL go on with the remaining rounds (the Drawer leaving skips that round, as before), because the Game was valid when it started and stopping would throw away the points; Mode_Min_Humans applies only to the start. WHEN fewer than two Human_Participants remain, THE Game_Service SHALL set the Game to `finished` with the points so far (as before).

### Requirement 7: 絵しりとり(picture_chain。チェーン v3)

**User Story:** As a participant, I want to draw something that continues the chain from the previous drawing, and have an AI read each drawing as a word, so that we find out together how far our drawings carry the chain.

#### Acceptance Criteria

1. WHEN a `picture_chain` Game starts, THE Game_Service SHALL set the maximum number of Turns to 6 with two Human_Participants, 9 with three, and twice the number of Human_Participants with four or more (at most 16), and SHALL give the Turns to the Human_Participants in the Turn_Order, repeating the Turn_Order. In every Turn, the participant SHALL only draw one picture; THE Game_Service SHALL NOT ask for a word before drawing.
2. THE participant of a Turn SHALL see the previous Turn's drawing (the first participant sees none and may draw anything), and is expected to draw something whose English word starts with the last letter of the previous drawing's word. THE Web_App SHALL NOT show any Reading, Intent or Hint_Char while the Game is `playing`.
3. WHEN a drawing of a Turn is accepted, THE Game_Service SHALL move the Game to the `reading` step, SHALL call the AI_Reader exactly once for that drawing with that drawing only (the previous words are not given, so that the AI reads what it sees), and SHALL NOT accept a drawing for the next Turn until the reading has been applied. The reading SHALL be done while handling the `drawing_submit` message, and the whole handling, with the reading of at most 8 seconds, SHALL fit the time limit of the Lambda function (15 seconds; design, decision 33). WHILE the Game is in the `reading` step, THE Web_App SHALL show everyone that the AI is looking at the drawing.
4. WHEN the AI_Reader returns words, THE Game_Service SHALL normalize them into the Candidates of that Turn (requirement 7.10). IF both the previous Turn and this Turn have Candidates, THEN a pair (a candidate of the previous Turn, a candidate of this Turn) links when the existing Hint_Char rule holds (`hintChar` of the previous word, `startsWithHint` of this word; for English, the last letter); IF no pair links, THEN THE Game_Service SHALL end the drawing part with Chain_End `broken` at that Turn. Among the linking pairs (or, when the Turns cannot be compared, among all the Candidates of this Turn), THE Game_Service SHALL take the first candidate of this Turn, in the AI's order, that is not equal to the Reading of an earlier Turn, SHALL record it as the Reading of this Turn, and SHALL record the previous word of its pair as `linkedFrom`; IF every such candidate equals an earlier Reading, THEN it SHALL end the drawing part with Chain_End `repeat` at that Turn. OTHERWISE it SHALL go on to the next Turn, or end with Chain_End `limit` after the last Turn.
5. IF the AI_Reader cannot be used (no reader, the call failed, took longer than 8 seconds, the answer was not valid, the drawing was judged unsafe, the Ai_Daily_Cap was reached, the drawing has no image data, or no candidate is left after normalization), THEN THE Game_Service SHALL record no Candidates (null) and no Reading for that Turn, SHALL treat the Turn as linked, and SHALL go on as in criterion 4. A Turn without Candidates is counted as "not read". The Turn after it has no previous Candidates to compare with, so it is checked only for `repeat` (criterion 4).
6. WHEN a participant sends `game_skip` as in Requirement 3 during the drawing of a Turn, THE Game_Service SHALL skip that Turn (no drawing, no Reading, treated as linked) and go on. WHEN `game_skip` is sent during the `reading` step (the AI answer did not arrive), THE Game_Service SHALL treat the reading as unavailable (criterion 5). An answer of the AI_Reader that arrives after the step has changed SHALL be discarded.
7. WHEN the participant of the current Turn leaves, THE Game_Service SHALL skip that Turn as in criterion 6 (without waiting). WHEN fewer than 2 Human_Participants are left, THE Game_Service SHALL end the drawing part with Chain_End `left` and go on to the naming part with the remaining participants (or finish when none is left).
8. WHEN the drawing part ends, THE Game_Service SHALL move the Game to the `naming` step: from the first Turn in order, the participant who drew that Turn's drawing SHALL send its Intent with `comment_submit` (the limits of Requirement 8 apply). Turns without a drawing, and Turns whose drawer has left, are passed over. `game_skip` at least Skip_After after the current naming began passes over that Intent (it stays empty). WHEN every drawn Turn has been named or passed over, THE Game_Service SHALL set the Game to `finished`.
9. WHILE the Game is `playing`, THE Game_Service SHALL NOT send any Candidates, Reading or Intent to anyone: the Game_View, `game_state`, `comment_added`, `room_joined`, `ai_comment`, error messages and logs SHALL NOT contain them (the server does not even send an Intent back to the participant who wrote it). WHEN the Game is `finished`, THE Game_View SHALL publish, for every Turn in order, the drawing, the drawer, the Intent, the Reading with the word it linked from, the other Candidates, and whether it linked to the previous Turn; and the Chain_End with the Turn where it happened, and the number of drawn Turns that were not read. There SHALL be no winner.
10. THE Game_Service SHALL normalize each word of the AI_Reader as follows: Unicode NFKC, lower case, trim; remove a leading article ("a", "an", "the"); remove every character that is not a letter from "a" to "z" (so "ice cream" becomes "icecream"); IF the result is empty or longer than 24 letters, THEN that word is dropped. THE Candidates are the remaining words in the AI's order, without duplicates, at most 3 (extra words are ignored). Two words are the same when their normalized forms are equal.
11. WHEN the Game is `finished`, THE Web_App SHALL show the result as in requirement 10.9: the summary (how many Turns were drawn, and why the chain ended: "Not linked" with the Turn, "Same word" with the Turn of the earlier word, "All turns done", or "Too few players"; and, when some drawn Turns were not read, one line such as "AI couldn't read some drawings") at the top, and below it, every Turn in order with the drawing, the drawer's name tag, the Intent, the Reading (or "?" when it was not read) with the word it linked from (for example "cat → tiger"), and a ✓ or ✗ to the previous Turn.
12. With two Human_Participants, the Game has at most 6 Turns and can be played to the end, including the naming part.
13. THE AI_Reader SHALL be a separate interface from the AI host and from the AI_Judge (requirement 11.6): it SHALL NOT send `ai_comment`, SHALL count one Ai_Slot claim per call against the Ai_Daily_Cap (shared with the AI host and the AI_Judge), SHALL NOT use the Ai_Call_Window of the Room, and SHALL NOT retry. It returns at most 3 candidate words for one drawing. A Game calls it at most 16 times.
14. A Room whose `picture_chain` Game was stored before chain v3 SHALL still be readable, and SHALL NOT go on as chain v3 (a Room lasts about 3 hours): a stored `playing` Game of the old form (`word` / `draw` steps) SHALL be turned into a `finished` Game from the drawings it already has, with Chain_End `limit`, its old Words in place of the Intents, no Readings and no links; a stored `finished` Game of the old form SHALL be shown with its drawings, its old Words in place of the Intents, its old links, no Readings, and Chain_End `limit`.
### Requirement 8: Comment の制限と安全

**User Story:** As a participant and as the owner of a public demo, I want text to be short and rate-limited and bad words to be blocked, so that the room stays friendly.

#### Acceptance Criteria

1. THE Game_Service SHALL accept a Comment only through `comment_submit`, only in a Room whose Room_Mode is `whats_this` or `picture_chain`, and only in a step that asks for text (for `picture_chain`, the `naming` step, from the participant whose Intent is asked for; chain v3); otherwise it SHALL reject it with `wrong_phase`.
2. THE Game_Service SHALL remove control characters (including line breaks) from a Comment, collapse repeated spaces, and trim it; IF the result is empty or longer than Comment_Max_Chars, THEN THE Game_Service SHALL reject it with `invalid_field` and SHALL NOT shorten it silently.
3. THE Game_Service SHALL reject a Comment sent by a connection less than Comment_Interval after that connection's last accepted Comment, with `rate_limited`.
4. IF the normalized Comment contains a Banned_Word, THEN THE Game_Service SHALL reject it with `comment_blocked`, and SHALL NOT deliver, store, or log it.
5. THE system SHALL NOT log the text of any Comment, and SHALL NOT store a `whats_this` Comment on the server after it has been delivered (the answer list of requirement 6.10 lives only in the memory of each device, and is lost when the participant leaves the Room); the Intents and Readings of a `picture_chain` Game SHALL be kept in the Game_State until the Room expires, because the result shows them; WHILE the Game is `playing`, no Intent or Reading SHALL be sent to anyone (requirement 7.9), and they SHALL be published only when the Game is `finished`.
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
8. THE answer list of requirement 6.10 SHALL NOT replace the Comment_Overlay: the Comments keep flowing over the enlarged drawing, and the list is a separate part of the upper screen. WHILE the participant's device asks for reduced motion, the list SHALL look the same.

### Requirement 10: 画面(役割ごとの下の画面)

**User Story:** As a participant, I want the bottom screen to show what I should do now, so that I am never confused.

#### Acceptance Criteria

1. WHILE the Game is `lobby` or `finished`, THE Web_App SHALL show the canvas, and in `lobby` SHALL also show a Start button.
2. WHILE the Game is `playing`, THE Web_App SHALL show in the bottom screen: the canvas and toolbar for a participant who may draw; the answer input (without the canvas) for a participant who must send a Comment; voting instructions for a participant who must vote; and a status message for anyone else, including a Spectator.
3. THE Web_App SHALL show who the game is waiting for, by name tag, and SHALL show a Skip button only when `game_skip` is allowed.
4. THE answer input SHALL use a font size of at least 16 px, so that iOS does not zoom the page, and SHALL keep the send button visible while the on-screen keyboard is open.
5. THE Web_App SHALL show all labels in English only, and SHALL keep the rules for the landscape message and the screen split of local-prototype.
6. WHEN the participant has to vote, THE Web_App SHALL let the participant choose a drawing on the shared board, enlarge it, and vote from the enlarged view.
7. WHILE the Game is `lobby` and the Room has fewer than Min_Humans Human_Participants (the participant list without bots), THE Web_App SHALL disable the Start button and SHALL show an English guidance next to it: "Need 2 or more players. Open this room in another tab or device." WHEN the Room has Min_Humans Human_Participants, THE Web_App SHALL enable the Start button and SHALL NOT show the guidance. The Web_App SHALL take the number of Human_Participants from the Game_View (requirement 13.10), because no wire message marks which participant is a bot (ai-host requirement 1.8).
8. WHILE the Game is in the Voting_Phase or the Judging_Phase, THE Web_App SHALL NOT show the canvas in the bottom screen; it SHALL show only the voting status there (what to do, the votes cast, the Skip button), and SHALL give the freed height to the upper screen, so that the drawings of the Game can be seen larger (playtest 2). The enlarged view and voting from it (criterion 6) stay as before.
9. WHEN the Game is `finished`, THE Web_App SHALL show the result of every mode in the upper screen in this order (playtest 2): first a summary at the top (the winners and the points or votes; for `story` the Story_Prompt; for `picture_chain` how many Turns were drawn and why the chain ended (chain v3)), then the contents (the drawings with their votes, the answer lists of every round, the panels, the chain of drawings with their Intents, Readings and links). THE summary SHALL stay at the top without scrolling, and THE contents SHALL be scrollable, so that no part of the result is cut off. THE layout SHALL be checked on a PC and on a phone held upright.

### Requirement 11: ボットは部屋に入らない(プレイテスト 1)

**User Story:** As a participant, I want no bot in the Room, so that "2 or more players" in the lobby means the people I see, and the game is played by people only.

#### Acceptance Criteria

1. WHEN a human participant creates a Room or joins one, THE Bot_Service SHALL NOT add a Bot_Participant (ai-host requirement 1.1). A setting of the Bot_Service (`botJoinsRooms`) decides this; it is off in the local server and in the Lambda handler, and the code, the Prepared_Drawings and the test tools of the bot stay in the repository, so that the setting can be turned on again with no other change. THE AI host SHALL keep commenting on human drawings in `lobby` and `finished`, and in a Room without a Game, as in ai-host (the Ai_Call_Window of 20 seconds per Room and the Ai_Daily_Cap unchanged), whether or not a Bot_Participant is in the Room; the absence of a bot SHALL NOT stop a comment.
2. WHEN `game_start` is accepted, THE Bot_Service SHALL NOT add bots, and SHALL NOT remove a bot while the Game is `playing`. The code that supports several bots per Room (task 1.7) stays as it is and is not used by this Spec.
3. IF a Bot_Participant is in a Room anyway (the setting is on, or a Room made by an older version), THEN, WHILE the Game is `playing`, it SHALL stay in the Room and SHALL NOT act: it SHALL NOT draw, vote, answer, or send a Word, and SHALL NOT reply to a human drawing. THE Turn_Order, the Panels, the Drawers, the voters, the scores, and the winners SHALL be made of Human_Participants only, and no bot SHALL appear in them.
4. WHEN the last human participant has left, THE Bot_Service SHALL remove any bot (ai-host requirement 1.6).
5. THE system SHALL NOT send any message to a bot (the existing guard remains).
6. WHILE the Game is `playing`, THE Bot_Service SHALL NOT call the AI host of ai-host (neither Bedrock_Ai_Host nor Mock_Ai_Host), SHALL NOT claim an Ai_Slot, and SHALL NOT send `ai_comment`, because an AI comment names what a drawing shows, which is the answer in `whats_this` and what the next participant should continue from in `picture_chain` (requirement 12.2). This applies to the drawings of bots and of humans alike. IF an AI host call that began before the Game became `playing` returns while the Game is `playing`, THEN THE Bot_Service SHALL discard its result and SHALL NOT send `ai_comment`. WHILE the Game is `lobby` or `finished`, and in a Room without a Game, THE AI host SHALL work as in ai-host, with the Ai_Call_Window (20 seconds per Room) and the Ai_Daily_Cap unchanged. The exceptions are the single AI_Judge call of the Judging_Phase (requirement 5.9 to 5.12) and the AI_Reader calls of `picture_chain` (requirement 7.3, 7.13; chain v3). Neither is the AI host, neither gives an `ai_comment`, and their answers are not shown while the Game is `playing` (the Reading is published only when the Game is `finished`). The AI_Reader sees one drawing of a `picture_chain` Game, where no secret word exists.

### Requirement 12: 秘密の扱い

**User Story:** As a participant, I want the secret word to stay secret until the round ends, so that the game is fair.

#### Acceptance Criteria

1. THE Game_Service SHALL send the Secret_Word only to the Drawer's connection, in `game_secret`.
2. THE Game_View, `room_joined`, `ai_comment`, error messages, logs, and every message sent to anyone except the Drawer SHALL NOT contain the Secret_Word before the round ends.
3. WHEN a participant joins in the middle of a round, THE system SHALL NOT give that participant the Secret_Word.
4. THE Game_View SHALL NOT contain any participant's `connectionId`.
5. WHILE the Game is in the Voting_Phase, THE system SHALL NOT reveal who voted for which drawing, to anyone, until the Game is `finished`; after that, only the vote counts SHALL be shown.
6. WHILE the Game is `playing`, THE system SHALL NOT let the AI host comment on any drawing, so that the answer of a drawing cannot be read from an `ai_comment` (requirement 11.6). The one AI_Judge call of the Judging_Phase is the only exception (requirement 5.9); it returns no text about a drawing except the `reason` of the pick, which is shown only after the Game is `finished`.
7. WHILE a `picture_chain` Game is `playing`, THE system SHALL NOT send any Reading or Intent to anyone (the server does not even send an Intent back to the participant who wrote it): the Game_View, `game_state`, `comment_added`, `room_joined`, `ai_comment`, error messages and logs SHALL NOT contain any Reading or Intent. They are published in the Game_View when the Game is `finished` (requirement 7.9).

### Requirement 13: 契約・保存・実行環境

**User Story:** As a developer, I want the change to be additive and to behave the same locally and on AWS, so that nothing breaks.

#### Acceptance Criteria

1. THE change to the existing messages SHALL only add `mode` to `room_created` and `room_joined`; no existing field SHALL change its name, type, or meaning.
2. THE contract SHALL add the client messages `game_start`, `game_skip`, `comment_submit`, `vote_submit` and the server messages `game_state`, `game_secret`, `comment_added`, and the error codes `rate_limited`, `comment_blocked`, `wrong_phase`, `invalid_word`, `not_enough_players`.
3. THE `ConnectionState` SHALL gain an optional `lastCommentAt`; a stored state without it SHALL be read as "no Comment yet".
4. THE `Room` SHALL gain `game` (with a Version); once decided, the Room_Mode SHALL be kept inside `game` and SHALL NOT be stored anywhere else; a Room stored without `game` SHALL be readable and SHALL be treated as having no Game (no banner, behaving as before).
5. THE `RoomStore` SHALL gain one atomic compare-and-set operation for the Game_State; the in-memory and the DynamoDB implementations SHALL pass the same contract tests, including concurrent updates.
6. THE `local-server` and the Lambda handler SHALL use the same Room_Service, Game_Service, and Bot_Service code.
7. THE parser SHALL validate every new message (`missing_field`, `invalid_field`, `unknown_type`), SHALL drop unknown fields, and SHALL keep the rule that no message carries a latitude or longitude; `MESSAGE_SPECS` and the README table of the core package SHALL list the new messages.
8. THE Game_View message SHALL stay within `MAX_MESSAGE_BYTES`.
9. WHEN a Room expires, THE system SHALL delete its Game_State with it.
10. THE Game_View SHALL carry `humans`, the number of Human_Participants of the Room (bots not counted), and WHILE the Game is `lobby`, THE Room_Service SHALL send an updated `game_state` to every participant whenever that number changes (a human joins or leaves). THE Game_View SHALL NOT show which participant is a bot, and no other message SHALL mark a bot (ai-host requirement 1.8).
11. THE `comment_added` message SHALL gain a field `correct` (boolean; requirement 6.11). THE parser SHALL read a `comment_added` without it as `correct: false`, and `MESSAGE_SPECS` and the README table of the core package SHALL list it. No other existing field of any message changes.
12. THE contract SHALL change for `picture_chain` (chain v3) only by additions: `GameStep` gains `reading` and `naming` (the old `word` stays readable); `GameResult` gains an optional `chain` (the Turns with drawing, drawer, Intent, Reading, `linkedFrom`, the other Candidates and link; the Chain_End with its Turn; the number of drawn Turns that were not read), read as `null` when it is missing. THE `words` and `links` of `GameResult` stay in the contract and are `null` for a chain v3 Game. No message carries a Candidate, a Reading or an Intent while the Game is `playing`.

### Requirement 14: テスト

**User Story:** As a developer, I want automated tests for the rules, so that I can change them safely.

#### Acceptance Criteria

1. THE project SHALL have Vitest tests for each mode's rules as pure functions of the state, including property-based tests with fast-check for: the Panel_Label split, vote counting and ties, the Hint_Char rule, the normalization of answers, and "only the first correct Comment wins".
2. THE project SHALL have a test that serializes every message sent to a connection other than the Drawer during a `whats_this` round, `ai_comment` included, and asserts that none contains the Secret_Word. The test SHALL use an AI host that returns the Secret_Word as its comment, so that it also proves that no `ai_comment` is sent while the Game is `playing`.
3. THE project SHALL have contract tests for the compare-and-set operation of the Game_State, run against the in-memory store and the DynamoDB store (with the existing test double), including two simultaneous updates with the same Version.
4. THE project SHALL have tests for the Comment rules with a manual clock: length, control characters, rate limit, Banned_Words, and the steps and modes in which text is refused.
5. THE project SHALL have tests that show that no bot joins a Room by default (a human creating or joining a Room, a second human joining, the last human leaving), that the AI host still comments on a human drawing in `lobby` and `finished` without a bot in the Room, and that bots do not take part in a Game when the setting is on: with a bot in the Room, `game_start` adds no bot and is refused with `not_enough_players` when only one human is in the Room; while the Game is `playing`, the bot takes no action after a human message; the Turn_Order, the Panels, the voters and the scores contain no bot; and the bot is removed when the last human leaves.
6. THE project SHALL have tests for the Web_App: the reducer for each new message, the banner, the bottom screen for each role, the answer input only in the two modes (a static check replaces the old "no input anywhere" check), the Comment_Overlay with a fake clock, and reduced motion.
7. THE project SHALL have a check that the source of the Web_App does not use `dangerouslySetInnerHTML`.
8. THE project SHALL have tests for the choice of the Room_Mode with a fixed random number generator: for every value of the generator one of the modes of `ENABLED_MODES` is chosen and `find_the_one` is never chosen, moving the generator evenly from 0 to 1 chooses each of the 4 modes the same number of times, and the chosen Room_Mode does not change until the Room expires. THE project SHALL also have tests for `game_start`: with one human participant (a bot in the Room is not counted) it is refused with `not_enough_players` and the Game does not change; with two or more it is accepted.
9. THE project SHALL have tests for the AI host while the Game is `playing`: a drawing of a human or of a bot causes no call to the AI host (a spy on Mock_Ai_Host and on a fake Bedrock client both see 0 calls), no Ai_Slot claim, and no `ai_comment`; a result that returns after the Game became `playing` is discarded; in `lobby`, in `finished` and in a Room without a Game, the AI host works as before.
10. THE project SHALL have tests that each mode can be played to the end by two human participants (`story` with 4 Panels, A, B, A, B, a vote that ends in a tie, which the AI_Judge settles, and the same tie finishing as a tie when the AI_Judge fails, `picture_chain` with at most 6 Turns, ending as `broken`, `repeat` or `limit`, and its naming part (chain v3); `whats_this` with three human participants and 3 rounds, and a `whats_this` Game that goes on when one of three leaves), and that the Panel_Label rule of requirement 4.2 holds for every N from 4 to 8.

11. THE project SHALL have tests for the AI_Judge: the rules of the Judging_Phase as pure functions (a tie goes to `judging`, the judged and failed events, skip, leaving), the Game_Service (one call per Game, the prompt and at most 8 images only, the daily cap, every kind of failure ends as a tie, a late result is discarded), the Mock_Ai_Judge (deterministic), the Bedrock_Ai_Judge with a fake client (the request, the JSON answer, 8 seconds, no retry, logs without images, prompt or reason), and the Web_App (the waiting text, the result with the reason as text).
12. THE project SHALL have tests for the answer list of `whats_this`: `comment_added` carries `correct: true` only for the Comment that won the round and `correct: false` for every other Comment (a Comment that arrives after the round ended gets `wrong_phase` and no `comment_added`); the parser reads a `comment_added` with and without `correct`; the Web_App reducer keeps every Comment of a round in order with its `correct` flag and the round number, starts a new round's list empty, and keeps the lists of every round (at most `MAX_PARTICIPANTS` rounds); the result screen shows every round's list under `Round <n>` headings; the list shows the name tag and the text of every entry as plain text and marks the winning entry; the scoring and the limits of Requirement 8 do not change; and no message to a participant other than the Drawer contains the Secret_Word before the round ends (Property 12).
13. THE project SHALL have tests for playtest 2: a vote for the voter's own drawing is accepted and counted, a second vote is refused; with two Human_Participants `whats_this` is never chosen and the other three modes are chosen equally, with three it can be chosen; Mode_Min_Humans of each mode; the Story_Prompt list has about 20 entries, all different; the voting screen has no canvas; and the result screen of every mode shows the summary before the contents.
14. THE project SHALL have tests for chain v3: the Turn limit for 2 to 8 Human_Participants; the link between Candidates (any pair; a pair through a non-first candidate, such as cat and kitten, links); the choice of the Reading and `linkedFrom` (the first candidate that is not an earlier Reading); no linking pair ends the chain as `broken`; every linking candidate equal to an earlier Reading ends it as `repeat`; Turns without Candidates (every kind of AI_Reader failure) count as linked, are counted as not read, and the Game ends with `limit`; the normalization of words (case, articles, spaces and symbols, empty, too long, duplicates, at most 3); skip and leaving in the drawing, reading and naming parts; a late AI answer is discarded; one Ai_Slot claim per reading and no retry; no Candidate, Reading or Intent in any message while `playing` (with an AI_Reader that returns words); the naming part in Turn order; a stored old `playing` Game becomes `finished` with `limit`, and an old `finished` Game is shown; the Mock_AI_Reader can make linked, broken, repeated and unreadable chains; and the Bedrock AI_Reader with a fake client (the request with one image, the JSON answer with up to 3 words, 8 seconds, no retry, logs without images or words).
15. THE local server and Lambda tests that choose a mode SHALL fix it with `enabledModes`, not with the random number generator, so that they do not depend on the number and the order of the modes.

### Requirement 15: 方針と文書の更新

**User Story:** As a team, I want the written rules to match the product, so that nobody is surprised by the text feature.

#### Acceptance Criteria

1. THE team SHALL update `.kiro/steering/product.md` so that the rule "no text input" has one exception: the answers of `whats_this` and the Words of `picture_chain`; the description of the pull request SHALL say so.
2. THE team SHALL update requirement 1.3 of local-prototype to the same exception, and the tests that check it.
3. THE team SHALL describe the four modes in `docs/judges.md` (after playtest 2: voting for your own drawing, `whats_this` with three or more people, examples of the Story_Prompts), and how a single judge can try the app: on one device the AI comments (there is no bot, and the game does not start with one human), and the games in two browser tabs or on two devices.
4. THE team SHALL record the change to ai-host (the AI host stopped while the Game is `playing`) in the requirements and the design of ai-host.
5. THE team SHALL update `.kiro/steering/product.md` so that the rule "a judge can try the app with one device" says that the games are tried in two tabs. After playtest 1, the rule says that one device is enough for the AI comments only (there is no bot), and that the games need two tabs or two devices.
6. THE team SHALL record the playtest 1 changes (the bot does not join, `find_the_one` is not started) in the requirements and the design of ai-host and in `.kiro/steering/product.md`, and SHALL NOT delete the bot code or the `find_the_one` code for it.
7. THE team SHALL update the `picture_chain` description in `docs/judges.md` and the one-line rule of the `picture_chain` banner (`apps/web/src/labels.ts`) to chain v3.
