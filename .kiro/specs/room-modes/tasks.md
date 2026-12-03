# Implementation Plan: room-modes

## Overview

人が Start を押したときに、5つのモード(`theme_contest`、`picture_chain`、`whats_this`、`story`、`find_the_one`)のうち1つを、同じ確率でランダムに決め、その部屋で1回きりのミニゲームが始まるようにする。**ゲームは人だけで遊ぶ。** Start には人の参加者が2人以上必要で(ボットは数えない)、1人のときは `not_enough_players` で断り、画面は Start を押せなくして案内を出す。ボットは、ゲーム中も部屋にいるが何もしない(順番、コマ、投票、答え、言葉に加わらない)。**プレイテスト 1 のあとは、ボットは部屋に入らず、Start で選ぶのは `find_the_one` を除く4つで、`whats_this` の答えは一覧に残る(段階7)。**ロビーの間は、上の画面に「Start で遊ぶゲームが決まる」ことを出し、決まったあとに目的を表示する。文字入力は、`whats_this` の答えと `picture_chain` の言葉だけに許す。ゲーム中は、AI 司会者(ai-host)のコメントを出さない。1台だけで試す審査員は、AI のコメントを試せる(段階7のあとは、ボットはいない)。ゲームは、タブ2つ(または2台)で試す。

新しく書くのは、`packages/core` のモードと定数(必要最低人数 `MIN_HUMANS` を含む)、ゲームの規則(純関数 `reduceGame`。`start` でモードを決める)、`GameService`、`RoomStore.updateGame`、新しいメッセージ、ゲーム中の AI 司会者の停止、`DynamoDbRoomStore` と `ConnectionStore` の属性、`apps/web` のバナー・役割ごとの下の画面・答えの入力・投票・拡大表示・流れるコメント・結果である。CDK の変更は要らない。

CI(lint / typecheck / test / synth)は、各タスクの終わりに通る状態を保つ。Windows では `npm` を `npm.cmd` で呼ぶ。

### 段階と PR

段階ごとに、別の PR にする。1つの段階の中のタスクは、1タスク1コミットにする。

| 段階 | 内容                                                                                              | グループ |
| ---- | ------------------------------------------------------------------------------------------------- | -------- |
| 0    | 方針の更新(`product.md` の例外)                                                                 | 0        |
| 1    | 土台: モードの割り当てと表示(段階1は作成時に割り当てる実装。段階2のタスク 2.0 で、Start のときに決める形へ直す)、`updateGame`、新しいメッセージ(受け取るだけ)、ボットを複数にする仕組み(この Spec では使わない) | 1        |
| 2    | モードの決定を Start のときへ移す(2.0)、`GameService`、Start ボタン、`story`(文字なし。最初に動くゲーム)、ゲーム中の AI 司会者の停止 | 2        |
| 3    | `theme_contest` と `find_the_one`(描いて投票)                                                    | 3        |
| 4    | `whats_this`(Comment の整形・制限・禁止語、拡大表示、流れるコメント、秘密の言葉)                 | 4        |
| 5    | `picture_chain`(言葉の入力、しりとりの規則、結果の並び)                                          | 5        |
| 6    | 仕上げ: 文書、Spec の追記、実機の確認                                                            | 6        |
| 7    | プレイテスト 1 の変更: `find_the_one` を Start で選ばない、ボットを部屋に入れない、`whats_this` の答えの一覧 | 7        |
| 8    | プレイテスト 2 の変更: 自分の絵への投票、モードごとの人数(`whats_this` は3人以上)、`story` のお題、投票の場面と結果の画面 | 8        |
| 9    | しりとりの作り直し(チェーン v3): 絵だけを描く、AI が絵を英単語として読む、つながらない・同じ単語で終わる、終わったあとに Intent を送る | 9        |
| 10   | プレイテスト 3 の変更: 60 秒で自動スキップ、ゲーム中は部屋に入れない、もう1回(Leave か Stay) | 10       |
| 11   | プレイテスト 4 の変更: 結果の画面を1つのスクロールに、AI 司会者のコメントの廃止、しりとりで文字を打たせない、60 秒、時間切れの前の描きかけの絵、残り時間 | 11       |

**公開(デプロイ)するのは、段階2が終わってからにする。** 段階1だけでは、目的が表示されるだけで、Start を押してもゲームが始まらないため。段階1を `main` に入れても、`cd.yml` が自動でデプロイする場合は、段階2を続けて入れる。

### 前提

- Spec「local-prototype」(`RoomService`、`RoomStore`、`MemoryRoomStore`、パーサー、画面)、Spec「aws-deploy」(`DynamoDbRoomStore`、`DynamoDbConnectionStore`、Lambda ハンドラー)、Spec「ai-host」(`BotService`、`bot-ports`、`BOT_DRAWINGS`)が、すべて `main` にある。この Spec は、それらに手を加える
- **段階1の実装は、モードを部屋の作成時に決めている**(`pickRoomMode(random)`、`Room.roomMode`、`room_created.mode`、`toGameView(state, roomMode)`)。この方針は変わった: モードは Start のときに、5つから1つ決める。ゲームは人が2人以上で遊び、ボットは加わらない(要件 1、2、11)。段階2の最初のタスク 2.0 で、`MIN_HUMANS`(2)を足し、`Room.roomMode` を廃止して、モードを `game` の中に持つ形へ直す。段階1のタスク(1.1、1.4、1.5、1.6、1.7)は、完了のまま残し、直す点を各タスクに書き足した
- **規則がまだない段階のモードを、Start で選ばない。** 選ぶ対象は `ENABLED_MODES`(規則が実装済みのモード)に絞る。段階2は `story` だけで、段階3、4、5で足し、段階5のあとに `ROOM_MODES` と同じになる。足し忘れは、5.5 のテストが検出する
- **`RoomStore` に `updateGame` を足すと、`DynamoDbRoomStore` が typecheck で落ちる。** そのため、タスク 1.4 で interface、`MemoryRoomStore`、`DynamoDbRoomStore` を**同じタスク・同じコミット**で更新する(ai-host の `claimAiSlot` と同じやり方)
- **`ClientMessage` に新しいメッセージを足すと、`RoomService` の `switch`(`never` の網羅検査)が落ちる。** そのため、タスク 1.2 で `RoomService` に、新しい4つのメッセージを `wrong_phase` で返す仮の分岐を入れる。タスク 2.3 で、`GameService` への配線に置き換える
- **段階1で入れた複数ボットの仕組み(タスク 1.7)は、コードを残して、使わない。** ボットはゲームに加わらず、`game_start` のためにボットを足すこともない(要件 11.2)。`MIN_PLAYERS`、`GAME_BOT_DELAY_MS`、`MAX_BOT_ACTIONS` は使わなくなったので、タスク 2.0 で消す
- AWS のリソースを作る・消す操作、デプロイ、実際の DynamoDB を使う契約テスト(opt-in)は、所有者の認証情報を使うので、**実行の前に所有者に確認する**。操作は ap-southeast-2 だけで行う
- `git push` と pull request の作成は行わない(指示があったときだけ)。Spec(requirements.md、design.md、tasks.md)を直したときは、その修正だけで別のコミットにする
- ステアリング(`.kiro/steering/`)を変えたら、PR の説明に書く(タスク 0.1)

### 必須のテスト

| #   | 必須のテスト                                                                                                              | タスク                | 満たす要件                      |
| --- | ------------------------------------------------------------------------------------------------------------------------- | --------------------- | ------------------------------- |
| ①   | モードの選び方(5つが等確率。Property 1)と、コマの段階の計算(N = 2〜8。Property 3) | 1.1、2.0、2.1 | 1.1、1.3、1.4、1.5、4.2、14.8 |
| ②   | 新しいメッセージの往復と拒否(Property 17)                                                                                 | 1.2                   | 13.7                            |
| ③   | `updateGame` の契約テスト(メモリと DynamoDB の両方。Property 13)                                                         | 1.4                   | 13.5、14.3                      |
| ④   | 古い部屋が今までどおり動くこと(Property 18) | 1.5、2.0、2.3 | 1.8、13.4 |
| ⑤   | 4つのゲームの規則の例示テストとプロパティテスト(Property 2〜10、14)                                                      | 2.1、3.1、4.3、5.2    | 2〜7                            |
| ⑥   | `GameService` の CAS の衝突、連投制限、禁止語、場面と、モードによる拒否(Property 11、13)                                  | 2.2、4.4              | 3.1、8.1〜8.4                   |
| ⑦   | 秘密の言葉が、出題者以外へ送られるメッセージ(`ai_comment` を含む)に含まれないこと(Property 12) | 4.4 | 6.2、12.1〜12.3、12.6、14.2 |
| ⑧   | 識別が、ゲーム中に使い回されないこと(Property 15)                                                                         | 2.3                   | 3.7                             |
| ⑨   | ボットがゲームに加わらないこと(Property 16) | 2.4 | 11.2、11.3、11.5、14.5 |
| ⑩   | 画面のテスト(リデューサー、役割ごとの下の画面、入力欄がある場面と無い場面、`CommentOverlay`、`prefers-reduced-motion`)  | 1.6、2.6、3.3、4.6、5.5 | 9、10、14.6、14.7             |
| ⑪   | 実機での確認(手動)                                                                                                       | 6.3                   | 10.4、9                         |
| ⑫   | ゲーム中は、AI 司会者を呼ばず、`ai_comment` も送らないこと(Property 19) | 2.4、2.5 | 11.6、12.6、14.9 |
| ⑬   | Start に人が2人以上必要なこと(`not_enough_players`。ボットは数えない)と、画面の Start の無効化と案内 | 2.2、2.6 | 1.1、2.3、2.8、10.7、13.10、14.8 |
| ⑭   | 2人でも、4つの規則が最後まで進むこと(Property 20) | 2.1、3.1、4.3、5.2 | 4.1、5.5、6.1、7.1、14.10 |
| ⑮   | Start で選ぶのは4つで、`find_the_one` は選ばれないこと(Property 1)。古い `find_the_one` の状態が読めること | 7.1 | 1.3、5.15、14.8 |
| ⑯   | 既定ではボットが部屋に入らず、AI 司会者はボットなしでもコメントすること(Property 24) | 7.2 | 11.1、14.5 |
| ⑰   | `whats_this` の答えの一覧: `comment_added.correct`、リデューサー、一覧の表示(Property 23)。秘密が漏れないこと(Property 12) | 7.4、7.5 | 6.10〜6.13、9.8、13.11、14.12 |
| ⑱   | 自分の絵への投票(Property 5)、モードごとの人数(Property 25)、`whats_this` が途中で2人になっても続くこと(Property 20)、`story` のお題の一覧 | 8.1、8.2、8.3 | 1.3、4.8、5.4、5.5、6.1、6.14、14.10、14.13 |
| ⑲   | 投票の場面にキャンバスがないこと、結果の画面で要約が中身より先にあること | 8.4 | 10.8、10.9、14.13 |
| ⑳   | しりとり(チェーン v3)の規則と終わり方(Property 26)、Reading の整形(Property 27)、`AiWordReader`(Mock と Bedrock)、`GameService` の読み取り(Property 28) | 9.1〜9.4 | 7.1〜7.14、12.7、14.14 |
| ㉑   | local-server と Lambda のテストが、乱数ではなく `enabledModes` でモードを固定すること | 9.5 | 14.15 |
| ㉒   | 自動スキップ(重複と早い送信が静かに捨てられ、場面が1回だけ進む。`reading` のまま止まっても進む。画面の予約・取り消し・再送・あきらめ。Property 29) | 10.5、10.7 | 3.5、3.6、16 |
| ㉓   | ゲーム中は新しい人が入れないこと、再参加、一覧の `inGame`(Property 30) | 10.1、10.4、10.5、10.7 | 2.6、17 |
| ㉔   | Stay の条件、ロビーへの戻り、絵の削除、2回目のゲーム(Property 31) | 10.2、10.3、10.5、10.6、10.7 | 3.8、18 |
| ㉕   | しりとりは描く部分が終わったらすぐ `finished`、`naming` に入らない、`comment` は `wrong_phase`、保存の `naming` は `finished`、`intent` は常に `null`(Property 32) | 11.1、11.7 | 7.8、7.15、8.1、13.14 |
| ㉖   | 60 秒の境目(全モード・全場面) | 11.2 | 3.5、16 |
| ㉗   | AI 司会者が呼ばれず、`ai_comment` も司会者の Ai_Slot もないこと(Property 33) | 11.3、11.4、11.5 | 11.6、12.6、19、14.9 |
| ㉘   | 結果の画面が1つのスクロールで、`finished` の下の画面にキャンバスがないこと。描きかけの絵(Property 34)と残り時間(Property 35) | 11.5、11.6、11.7 | 10.1、10.9、18.1、20 |

必須のテスト以外は、任意(`*`)にする。任意にするのは、6.4(AI が `whats_this` で答える)だけである。

## Tasks

- [ ] 0. 【段階0】方針の更新
  - [x] 0.1 `product.md` に、テキストの例外を足す
    - 触るファイル: `.kiro/steering/product.md`
    - 「文字入力は作らない」に、例外を1つ足す: 「このやつなんでしょう」の答えと「絵しりとり」の言葉だけは、短い文字(20 文字以内)を送れる。ほかの場面と、自由なチャットは作らない。「主な体験の流れ」に、部屋ごとにランダムな目的(5つのミニゲーム)があることを足す
    - **ステアリングの変更なので、PR の説明に、どのファイルを何のために変えたかを書く**(`implementation-workflow.md` のルール)
    - 完了の確認: `npm.cmd run lint`(Prettier)
    - _Requirements: 15.1_

  - [x] 0.2 `product.md` に、ゲームはタブ2つで試せることを足す(ステアリングの変更)
    - 触るファイル: `.kiro/steering/product.md`
    - 「審査員が**1人・1台でも試せる**こと」に、「1台では、ボットと AI のコメントを試せる。ゲームは人が2人以上で遊ぶので、ブラウザのタブ2つ(または2台)で試す」ことを足す。「AI ボット参加者が自動で入って絵を描く」は、ロビーと終了後の動きだと分かるようにする
    - **ステアリングの変更なので、PR の説明に、どのファイルを何のために変えたかを書く**
    - 完了の確認: `npm.cmd run lint`(Prettier)
    - _Requirements: 15.5_

- [ ] 1. 【段階1】土台: モードの割り当てと表示、保存、メッセージ、ボットを複数にする仕組み
  - [x] 1.1 モードと定数を作る
    - 触るファイル(新規): `packages/core/src/room-modes.ts`、`packages/core/src/room-modes.test.ts`。`packages/core/src/index.ts`(再エクスポート)
    - `ROOM_MODES`、`RoomMode`、`MIN_PLAYERS`(4)、`COMMENT_MAX_CHARS`(20)、`COMMENT_INTERVAL_MS`(2,000)、`SKIP_AFTER_MS`(60,000)、`GAME_BOT_DELAY_MS`(500〜1,200)、`MAX_BOT_ACTIONS`(5)、`PANEL_LABELS`、`pickRoomMode(random)`、`panelLabelIndex(i, n)`(`floor(i * 4 / n)`)
    - テスト: Property 1(`random()` を等間隔に動かすと、5つが同じ数ずつ選ばれる。結果は `ROOM_MODES` のどれか)、Property 3(N が 4〜8 で、値が減らない。0 から 3 がすべて現れる。N = 4 では各値が1回。N = 5 は 0,0,1,2,3)
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`
    - ※ 方針の変更(完了済みのタスクの記録): `pickRoomMode(random)` は、部屋の作成時に呼ぶ形で実装した。モードは Start のときに決める形になったので、タスク 2.0 で `pickRoomMode(random, enabled)`(`ENABLED_MODES` から等確率)と `MIN_HUMANS`(2)に直す。`MIN_PLAYERS`、`GAME_BOT_DELAY_MS`、`MAX_BOT_ACTIONS` は使わなくなったので、2.0 で消す
    - _Requirements: 1.3, 1.5, 4.2_

  - [x] 1.2 新しいメッセージとエラーコードを足す(契約。3人のレビュー対象)
    - 触るファイル: `packages/core/src/messages.ts`、`parser.ts`、`message-specs.ts`、`packages/core/README.md`(メッセージの表)、各 `*.test.ts`、`packages/core/src/room-service.ts`(仮の分岐と `ERROR_TEXT`)、`apps/web/src/error-messages.ts`
    - クライアント → サーバー: `game_start`、`game_skip`、`comment_submit`(`text` は 200 文字まで)、`vote_submit`。サーバー → クライアント: `game_state`(`view` は `GameView` の概形。型は 1.3 で確定する)、`game_secret`、`comment_added`。`room_created` と `room_joined` に `mode`(`RoomMode | null`)。`ErrorCode` に `rate_limited`、`comment_blocked`、`wrong_phase`、`invalid_word`
    - `GameView` は、このタスクでは、最小の形(`mode` と `phase` と `version` だけ)で足し、1.3 で広げる。パーサーは、未知のフィールドを捨てる
    - `RoomService.handleMessage` の `switch` に、新しい4つのクライアントメッセージを `wrong_phase` で返す**仮の分岐**を入れる(2.3 で置き換える)。`ERROR_TEXT` と画面の `error-messages.ts` に、新しい4つのコードの文言を足す(型が足し忘れを知らせる)
    - テスト: 新しいメッセージごとの有効な例、`missing_field`、`invalid_field`、反対方向は `unknown_type`、未知のフィールドが捨てられること。Property 17(fast-check の往復)。`MESSAGE_SPECS` と README の表の一致(既存のテスト)
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`
    - _Requirements: 13.1, 13.2, 13.7_

  - [x] 1.3 ゲームの状態の型と、見せる形を作る
    - 触るファイル(新規): `packages/core/src/game/types.ts`、`packages/core/src/game/view.ts`、`packages/core/src/game/view.test.ts`。`packages/core/src/messages.ts`(`GameView` を広げる)
    - `PlayerKey`、`GameData`(lobby / playing / finished と、4つのモードの状態。同名のメッセージ型 `GameState` と区別するため)、`GameResult`、`GameEvent`、`GameEffect`、`Reduced`。`toGameView(state, roomMode)`(人の情報は `PlayerKey` から復元するので `identityOf` は不要。`skipAvailableAt` は `stepStartedAt` から決まるので `now` も不要。lobby の状態には `mode` がないので `roomMode` を受け取る): 秘密(`secretWord`、`aliases`)、`connectionId`、票の中身を含まない公開用の形にする。`GameView` の型は、design の概形に合わせて広げる
    - テスト: Property 6(`votes` は `cast` と `needed` だけ)、秘密の言葉と Alias が JSON に含まれないこと、`connectionId` が含まれないこと、`game_state` が `MAX_MESSAGE_BYTES` に収まること(最大人数の `picture_chain`)
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`
    - _Requirements: 5.6, 12.2, 12.4, 12.5, 13.8_

  - [x] 1.4 `Room`、`ConnectionState`、`RoomStore.updateGame` を足す(メモリと DynamoDB を同じコミットで)
    - 触るファイル: `packages/core/src/room-types.ts`、`room-store.ts`、`memory-room-store.ts`、`testing/room-store-contract.ts`、`memory-room-store.test.ts`。`backend/lambdas/src/dynamo-keys.ts`、`dynamodb-room-store.ts`、`connection-store.ts`、それぞれのテスト
    - `Room` に `roomMode: RoomMode | null` と `game: GameData | null`。`ConnectionState` に `lastCommentAt?: number | null`。`RoomStore.updateGame(roomId, expectedVersion, next)`(原子的な CAS。部屋がなければ `not_found`、Version が違えば `conflict`。`game` がない古い部屋は `expectedVersion = -1` のときだけ書ける)
    - DynamoDB: `RoomItem` に `roomMode?`、`game?`(Map。中に `version`)。`ConnectionItem` に `lastCommentAt?`。`updateGame` は1回の条件付き `UpdateItem`(条件: `#game.#version = :expected`、または `game` がなく `:expected = -1`)。属性名は `mode` を避ける(予約語の可能性)。古い項目(属性なし)は読める
    - 契約テストに追加: 同じ Version で2回書くと1回目だけ成功する(Property 13)、`not_found`、古い部屋への書き込み、`createRoom` で `roomMode` と `game` が保存される、`deleteExpired` で `game` も消える。**メモリと DynamoDB(既存のテスト用の偽物)の両方で同じテストを通す**。実際の DynamoDB での確認は opt-in(所有者に確認)
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`
    - ※ 方針の変更(完了済みのタスクの記録): `Room.roomMode` と DynamoDB の `roomMode` 属性は、タスク 2.0 で廃止する(モードは `game` の中に持つ)
    - _Requirements: 13.3, 13.4, 13.5, 13.9, 14.3_

  - [x] 1.5 `RoomService` で、モードを割り当て、`mode` と lobby の状態を送る
    - 触るファイル: `packages/core/src/room-service.ts`、`room-service.create.test.ts`(追記)、`room-service.join.test.ts`(新規。なければ既存の適切なテスト)
    - `handleCreateRoom`: `pickRoomMode(this.random)` で `roomMode` を決め、`game: { phase: 'lobby', version: 0, involved: [] }` を持つ `Room` を作る。`room_created` に `mode`。`room_joined` に `mode`。絵の再送のあとで、`game` があれば `game_state`(`toGameView`)を、入室した人へ送る。`roomMode` が `null` の古い部屋は、`mode: null` を送り、`game_state` は送らない
    - テスト: 作成のたびにモードが付く(乱数を固定)、`room_created`/`room_joined` が同じ `mode`、2人目の入室でも同じ `mode`、`game_state` が lobby、古い部屋(`roomMode` なし)は今までどおり(Property 18)、`roomMode` が部屋の間は変わらないこと(Property 1 の後半)
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`
    - ※ 方針の変更(完了済みのタスクの記録): 作成時にモードを決めて `room_created.mode` に入れる部分は、タスク 2.0 で、「モードは決めない(`mode: null`)。`game` が `playing` か `finished` になってから `mode` を送る」に直す。`game_state` を送る条件も、`roomMode` と `game` の両方から、`game` だけに変わる
    - _Requirements: 1.2, 1.6, 1.8, 2.1, 13.4_

  - [x] 1.6 画面: モードのバナーと、新しいメッセージの受け取り
    - 触るファイル: `apps/web/src/state/app-state.ts`、`app-state.test.ts`、`apps/web/src/labels.ts`、`apps/web/src/components/mode-banner.tsx`(新規)、`mode-banner.test.tsx`(新規)、`room-screen.tsx`、`room-screen.test.tsx`、`apps/web/src/styles/room.css`
    - `room.mode`、`room.game`(`GameView | null`)を足し、`room_created`、`room_joined`、`game_state` を処理する。`ModeBanner`: 上の画面のヘッダーの下に、モード名と一行の説明(英語)を出す。`mode` が `null` の部屋では出さない。バナーを足しても、上下の画面の比(要件 1.1。各 45〜55%)は変えない
    - テスト: 5つのモードのそれぞれの表示、`null` で出ないこと、リデューサーが `mode` と `game_state` を取り込むこと、既存のテストが通ること
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`。見た目は PC とスマホで目視する
    - ※ 方針の変更(完了済みのタスクの記録): ロビーの間にモード名を出す部分は、タスク 2.6 で、「The game is chosen when someone presses Start」(モード名なし)に直す。`playing` と `finished` で、`game.mode` のモード名と説明を出す
    - _Requirements: 1.7, 1.8_

  - [x] 1.7 ボットを複数にする仕組み
    - 触るファイル: `packages/core/src/bot-ports.ts`、`bot-service.ts`、`bot-ports.test.ts`、`bot-service.test.ts`(追記)
    - `botConnectionId(roomId, n = 1)`(`n = 1` は今までどおり `bot:<roomId>`、`n >= 2` は `bot:<roomId>:<n>`)。`isBotConnectionId` は変えない。`BotService` に `ensureBotsAtLeast(roomId, total)`(参加者数が `total` になるまで、人と同じ `join_by_code` の経路でボットを足す。いない番号の最小から使う。満員なら止める)。人が0人になったら、**すべての**ボットを退出させる
    - 今までの動き(人の参加で1体、人の絵に1枚返す)は変えない。`ensureBotsAtLeast` は、この Spec では呼ばない(方針の変更: ボットはゲームに加わらない。コードは残して、使わない)
    - テスト: 補充の人数(1人 → 4、3人 → 4、5人 → 変わらない、満員)、ID が重複しない、既存の `bot:<roomId>` が1体目のまま、全員退出で全ボットが消える、ボットへ送信されない(Property 16 の一部。既存の遮断のテスト)
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`
    - _Requirements: 11.1, 11.4, 11.5_

  - [x] 1.8 チェックポイント(段階1)
    - `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`、`npm.cmd run build`、`npm.cmd run synth -w infra` がルートで通ること。ローカルで、部屋を作ると上の画面にバナーが出て、2台目で入っても同じモードが出ること。古い部屋(`roomMode` なし)が今までどおり動くこと
    - この段階の PR を出す前に、`main` を取り込み、上の確認をやり直す

- [ ] 2. 【段階2】モードの決定の修正、`GameService`、Start、`story`、ゲーム中の AI 司会者の停止
  - [x] 2.0 モードの決定を、部屋の作成時から Start のときへ移す(段階1の実装の修正。契約の変更。3人のレビュー対象)
    - 前提: 段階1が `main` にあること。段階2の最初に行う(2.1 以降が、この形を前提にする)
    - 経緯: 最初の実装(`59881d3`)は、モードごとの必要人数(`whats_this` だけ 2)と `playableModes(humans)` を持つ形だった。ゲームを人だけで遊ぶ方針(要件 1、2、11)に変えたので、次の形へ直す(別のコミット)
    - 触るファイル: `packages/core/src/room-modes.ts`、`room-modes.test.ts`、`messages.ts`、`parser.ts`、`packages/core/README.md`(メッセージの表)、`game/view.ts`、`game/view.test.ts`、`room-types.ts`、`room-store.ts`、`memory-room-store.ts`、`testing/room-store-contract.ts`、`room-service.ts`、`room-service.mode.test.ts` ほかの既存テスト、`backend/lambdas/src/dynamo-keys.ts`、`dynamodb-room-store.ts`、それぞれのテスト、`apps/web/src`(型の追従と、`error-messages.ts` の文言)
    - `room-modes.ts`: `MIN_HUMANS = 2`(定数1つ。モードごとに分けない)、`ENABLED_MODES`(規則が実装済みのモード。段階2は `['story']`)、`pickRoomMode(random, enabled = ENABLED_MODES)`(`enabled` から等確率で1つ。`enabled` には、モードを必ず1つ以上入れる)。`playableModes` と、`pickRoomMode` の `humans` 引数は、なくす。使わなくなった `MIN_PLAYERS`、`GAME_BOT_DELAY_MS`、`MAX_BOT_ACTIONS` を消す
    - 契約: `GameView.mode` を `RoomMode | null` にする(`lobby` は `null`)。`GameView.humans`(人の参加者数。ボットを数えない。0 以上の整数)を足す。`ErrorCode` に `not_enough_players` を足す。パーサーは、`view.mode` の `null` と `view.humans` を検査する。`room_created` と `room_joined` の `mode` は、型を変えない(`RoomMode | null`)。README の表と `MESSAGE_SPECS` を直す
    - `toGameView(state, humans)`: 第2引数は、人の参加者数(`roomMode` は外す)。`lobby` は `mode: null`、`playing` と `finished` は状態の `mode`
    - `Room.roomMode` を廃止する(型、`MemoryRoomStore`、`DynamoDbRoomStore` の `roomMode` 属性、契約テスト)。DynamoDB は、書かず、読んでも無視する(段階1の項目が残っていても読める)。古い部屋かどうかは、`game` がないことで見分ける
    - `RoomService`: `handleCreateRoom` は、モードを決めず、`game`(lobby)だけを持つ `Room` を作る。`room_created.mode` は `null`。`room_joined.mode` は、`game` が `playing` か `finished` ならそのモード、それ以外は `null`。`game_state` を送る条件は、`game` があること。`game_state` の `humans` は、参加者のうち接続 ID が `isBotConnectionId` を満たさないものの数。`game` が lobby のとき、人が入室または退出したら、`humans` を載せた `game_state` を、ほかの参加者全員へ送る(ボットの出入りでは送らない)。`ERROR_TEXT` に `not_enough_players` の文言を足す
    - `apps/web`: 型の追従(`GameView.mode` が `null`、`humans` が増えても、typecheck が通る)と、`error-messages.ts` の `not_enough_players` の英語の文言。バナーと Start の表示は 2.6 で直す。2.0 から 2.6 までの間、ロビーでバナーは出ない
    - テスト: `pickRoomMode` を乱数を固定して検査する(Property 1)。`enabled` に `ROOM_MODES` を渡して `random()` を 0 から 1 未満まで等間隔に動かすと、5つが同じ数ずつ選ばれる。`random()` が 0 のとき最初、1 に近いとき最後。範囲外の値は端に収める。`enabled = ['story']` では必ず `story`。`MIN_HUMANS` は 2。作成した部屋の `room_created.mode` は `null` で、`game` は lobby。`room_joined.mode` は、lobby の間は `null`(2人目の入室でも)、`playing` と `finished` の部屋(保存先に直接置く)ではそのモード。`game_state` の `humans`: 人1人 + ボットで 1、人2人 + ボットで 2。lobby の間、人の入室と退出で、ほかの参加者に `humans` が変わった `game_state` が届く。ボットの入室では届かない。`game` のない古い部屋は、今までどおり(`game_state` を送らない。Property 18)。`toGameView` の `mode`(lobby は `null`)、`humans`、秘密を含まないこと、`MAX_MESSAGE_BYTES` に収まること(1.3 のテストを維持)。契約テスト(メモリと DynamoDB の両方): `createRoom` で `game` が保存される、`roomMode` 属性を持つ段階1の項目が読めて、無視される。パーサー: `view.mode` の `null` と5つのモード、`view.humans` の検査(負の数、小数、欠けは拒否)、`error` の `not_enough_players`
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`、`npm.cmd run synth -w infra`
    - _Requirements: 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 13.1, 13.2, 13.4, 13.10, 14.8_

  - [x] 2.1 ゲームの共通の入口と `story` の規則を作る
    - 触るファイル(新規): `packages/core/src/game/index.ts`(`reduceGame`)、`game/story.ts`、`game/story.test.ts`、`game/reduce.test.ts`。`packages/core/src/room-modes.ts`、`room-modes.test.ts`(`panelLabelIndex`)
    - `reduceGame(state, event, ctx)` の入口: lobby の `start`(`players` は人の参加者だけ。`players.length` が `MIN_HUMANS` 未満なら `not_enough_players` で、状態を変えない。`pickRoomMode(ctx.random, ctx.enabledModes)` でモードを決め、順番を乱数で並べ、`involved` を設定し、決めたモードの規則の `start` へ進む。モードは `playing` の状態に入れる。`GameContext` に `enabledModes` を足す)、`skip`(`SKIP_AFTER_MS` の判定)、`left`(今の人が抜けたら進める。人が0人なら `finished`)の共通部分。`story`: コマ数 = 人の数(2〜8)、順番に1コマずつ、`panelLabelIndex` で段階を付ける、飛ばしたコマは `null`、最後で `finished`
    - `panelLabelIndex(i, n)`: n が 4 以上は `floor(i * 4 / n)`(今のまま)。n = 3 は 0, 2, 3、n = 2 は 0, 3 にする(最初が Beginning、最後が Ending。要件 4.2)
    - テスト: 例示(2人、3人、4人、5人、8人。スキップ、退出)、2人の `story`(コマは2つ。Beginning と Ending。最後まで進む)、モードの決定(`enabledModes` に `ROOM_MODES` を渡して、乱数を細かく動かすと、5つが同じ数ずつ選ばれる。`enabledModes = ['story']` では必ず `story`。決めたモードが `playing` と `finished` の状態に入り、途中で変わらない)、人が1人の `start` は `not_enough_players`、Property 2(`start` は lobby で、人が2人以上のときだけ。`order` は人の並べ替え。モードは5つのどれか)、Property 3(N が 2〜8 で、値が減らず、最初が 0、最後が 3。N = 4 は各1回。N = 3 は 0,2,3、N = 2 は 0,3)、Property 4(1人が描くコマは高々1つ)、Property 14(抜けても進む。人が0人で `finished`)、Property 20 の `story`。時計と乱数は固定する
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`
    - _Requirements: 1.3, 1.4, 1.5, 2.3, 2.4, 2.8, 3.3, 3.4, 3.5, 3.6, 4.1, 4.2, 4.4, 4.5, 14.10_

  - [x] 2.2 `GameService` を作る
    - 触るファイル(新規): `packages/core/src/game-service.ts`、`game-service.test.ts`。`packages/core/src/index.ts`
    - `handle`(`game_start`、`game_skip`。`game_start` では、部屋の参加者のうち、接続 ID が `isBotConnectionId` を満たさないもの(人)から `players` を作る。人が `MIN_HUMANS`(2)未満なら、`reduceGame` を呼ばずに `not_enough_players` を返す(ボットが何体いても同じ。状態は変えない)。それ以外は `start` を渡す。モードを選ぶ乱数と `enabledModes`(既定 `ENABLED_MODES`)は、`GameServiceOptions` で受け取り、`GameContext` に入れる)、`gateDrawing`(`drawingId` を決めて CAS で状態を進め、`drawingId` を返す。ゲームがない・lobby・finished では `null`)、`onLeft`、`sendViewTo`。読む → `reduceGame` → `updateGame` → 送る(`game_state` の `humans` は、人の参加者数)。CAS が衝突したら、読み直して最大3回やり直す。3回負けたら `internal_error`。送信の失敗は、ほかの参加者への送信を止めない
    - テスト(偽の `RoomStore` と偽の送信先): 開始(決めたモードが、`game` に書かれ、`game_state` の `mode` で全員に届く。`order` は人だけで、ボットを含まない)、人が1人のとき `not_enough_players` で、状態も送信も変わらない(ボットが1体、3体いても同じ)、人が2人で成功する(ボットがいても、人だけが `order` に入る)、モードの決定(乱数を固定し、`enabledModes` に `ROOM_MODES` を渡す: 乱数を動かすと5つが同じ数ずつ選ばれる。決めたあと、どんなメッセージの列でも変わらない)、`wrong_phase`(lobby でない、60 秒より前のスキップ)、`invalid_field`(参加者でない)、2つの同時の更新で片方だけが成功して、負けた側が読み直すこと、3回の衝突で `internal_error`、`gateDrawing` が許されない絵を拒否して、保存も配信もしないこと
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`
    - _Requirements: 1.3, 1.4, 1.5, 1.6, 2.2, 2.3, 2.4, 2.5, 2.8, 3.1, 3.2, 3.5, 11.3, 14.8_

  - [x] 2.3 `RoomService` を `GameService` につなぐ
    - 触るファイル: `packages/core/src/room-service.ts`、`room-service.game.test.ts`(新規)、`room-service.create.test.ts` ほかの既存テスト(必要なら)
    - 1.2 の仮の分岐を、`GameService.handle` への配線に置き換える。`handleDrawingSubmit`: 既存の検査のあとで `gateDrawing`。`wrong_phase` なら、エラーを返して、保存も配信もしない。`drawingId` があれば、それで `appendDrawing` する。`leaveRoom` のあとで `onLeft`。`pickIdentity` に渡す `taken` に `game.involved` を足す。`GameService` を渡さない構成(既存のテスト)でも、今までどおり動く
    - 入室した人が、`playing` の部屋では Spectator になる(操作は `wrong_phase`)
    - テスト: Property 15(ゲーム中は、参加者だった人の識別を、新しい参加者に割り当てない)、描く番でない人の絵は保存も配信もされない、lobby と finished の自由な描画は今までどおり、古い部屋は今までどおり(Property 18)、`GameService` なしの構成
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`
    - _Requirements: 2.6, 2.7, 3.2, 3.7, 13.4_

  - [x] 2.4 ゲーム中は AI 司会者を止める(ボットはゲームに加わらない)
    - 触るファイル: `packages/core/src/bot-service.ts`、`bot-service.ai-host.test.ts`(新規)、`bot-service.game.test.ts`(新規)
    - **ゲーム中の AI 司会者の停止**(要件 11.6、ai-host の要件 3.8、3.9): AI 司会者を呼ぶ唯一の場所 `askAiHost` の最初で、`store.getRoomById` で部屋を読み、`game?.phase === 'playing'` なら、PNG の検査も `claimAiSlot` も `aiHost.comment` も行わず、`null`(主題なし)を返す。`sendAiComment` は、送る直前に読み直した部屋が `playing` なら、送らずに捨てる(呼び出しの途中でゲームが始まった場合。使った枠は戻さない)。`lobby`、`finished`、`game` のない古い部屋は、今までどおり(部屋ごとの 20 秒と1日の上限もそのまま)
    - **ボットはゲーム中に何もしない**(要件 11.3): `playing` の間は、人の絵にボットが返さない(`afterHumanDrawing` が、`playing` なら何もしない)。`game_start` のために、ボットを足さない(`ensureBotsAtLeast` は呼ばない)。`game_start` は、`BotService` を素通りして `RoomService` に渡る。`lobby` と `finished` は、今までどおり(人の絵に、ボットが1枚返す)
    - テスト(AI 司会者。`bot-service.ai-host.test.ts`): `MockAiHost` と偽の Bedrock クライアントの両方に、呼び出しの記録を付ける。`playing` の部屋で、人の絵を送っても、`aiHost.comment`、`claimAiSlot`、`ai_comment` が 0 回(Property 19)。`lobby` で始まった呼び出しが、`playing` になったあとに返っても、`ai_comment` が送られない。`lobby`、`finished`、`game` のない部屋では、今までどおり呼ばれ、`ai_comment` が届く(20 秒の間隔と1日の上限も守る。ai-host の既存のテストが通る)
    - テスト(ボット。`bot-service.game.test.ts`、Property 16): `game_start` でボットが増えない。`playing` の間、人の絵のあとに、ボットが何も送らない。人が1人 + ボットで `game_start` は `not_enough_players` で、ボットは増えず、ゲームは始まらない。人2人 + ボットで始めると、`order` にボットが入らない。人が全員退出したら、ボットが消える(今のまま)
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 12.6, 14.5, 14.9_

  - [x] 2.5 `local-server` と Lambda に配線する
    - 触るファイル: `packages/core/src/bot-services.ts`(工場)、`apps/local-server/src/server.ts`、`server.test.ts`、`backend/lambdas/src/handler.ts`、`index.ts`、`handler.test.ts`
    - 工場で `GameService` を作り、`RoomService` に渡す。`local-server` と Lambda は、同じ工場を使う。`local-server` のログに、`comment_submit` の本文が出ないこと(今のログは type とバイト数だけ)をテストで固定する
    - テスト: `local-server` で、人2人(`ws` のクライアント2つ。ボットが部屋にいる)で `story` が完成する(統合テスト)。そのとき、ロビーの間の `room_created` と `room_joined` の `mode` は `null` で、`game_state`(Start のあと)の `mode` が `story`、`order` は人の2人だけ。人1人(+ ボット)の `game_start` は `not_enough_players` で、ゲームは始まらない。ゲーム中(`playing`)は、絵を送っても `ai_comment` が届かず、`MockAiHost` が呼ばれない。ゲームが `finished` になったあとは、絵を送ると、今までどおり `ai_comment` が届く。Lambda ハンドラーの回帰(`game_start` のあと、`playing` の間に AI 司会者が呼ばれないことを含む)
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`、`npm.cmd run synth -w infra`
    - _Requirements: 1.2, 1.6, 2.8, 3.6, 11.6, 13.6, 14.9_

  - [x] 2.6 画面: Start、役割ごとの下の画面、`story` の進行と結果
    - 触るファイル: `apps/web/src/game/role.ts`(新規)、`role.test.ts`、`apps/web/src/components/game-panel.tsx`(新規)、`story-result.tsx`(新規)、`mode-banner.tsx`、`mode-banner.test.tsx`、`room-screen.tsx`、`apps/web/src/state/app-state.ts`、`labels.ts`、`styles/room.css`、各テスト
    - `ModeBanner`(1.6 で作ったもの)を直す(要件 1.7、1.8): `game` が lobby のときは、「The game is chosen when someone presses Start」(英語。モード名は出さない)。`playing` と `finished` のときは、`game.mode` のモード名と一行の説明(英語)。`game` がない古い部屋では出さない。モードは `game.mode` を正とし、`room.mode` は使わない(`game_state` が届く前は、バナーを出さない)。バナーを足しても、上下の画面の比(各 45〜55%)は変えない
    - `roleOf(view, you)`(`drawer` / `answerer` / `voter` / `waiting` / `spectator` / `lobby` / `finished`)。`GamePanel`: lobby は、キャンバスと Start ボタン(`view.humans` が 2 未満のときは、押せなくして、英語で「Need 2 or more players. Open this room in another tab or device.」を出す。2 以上のときは、押せて、案内は出さない)。`drawer` は、既存のキャンバスとツールバー(コマの段階の名前を出す)。`waiting` と `spectator` は、状況の表示(待っている人の名札)。スキップは `skipAvailableAt` 以降だけ出す。`finished` は、キャンバス(自由な描画)と、結果(コマを順番に並べ、段階の名前を付ける。飛ばしたコマは空き)
    - テスト: `roleOf` の全部の場合、役割ごとの下の画面、Start は lobby だけ、人が2人未満(`view.humans`)のときは Start が押せず案内が出ること、2人以上では押せること、スキップの出る条件、結果の並び、文字入力欄が無いこと。バナー: lobby ではモード名が出ず Start の案内が出ること、`playing` と `finished` では5つのモードそれぞれの名前と説明が出ること、`game` がなければ何も出ないこと
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`。見た目は PC とスマホで目視する
    - _Requirements: 1.6, 1.7, 1.8, 2.1, 2.8, 4.3, 4.6, 4.7, 10.1, 10.2, 10.3, 10.5, 10.7, 13.10_

  - [ ] 2.7 チェックポイント(段階2)
    - 5つの確認コマンド(1.8 と同じ)が通ること。ローカルで、1つのタブでは(ボットがいても)Start が押せず、「Need 2 or more players. Open this room in another tab or device.」が出ること。同じ部屋に2つ目のタブで入ると、Start が押せるようになり、案内が消えること。ロビーの間は「The game is chosen when someone presses Start」が出て、Start のあとにモード名が出ること。2つのタブで `story` を最後まで遊べること。ゲーム中、ボットは何もせず、人の絵にも返さないこと。ゲーム中は絵を送っても AI のコメントが出ず、ゲームが終わると出ること。途中で1人が抜けても進むこと。段階2の PR を出す前に、`main` を取り込み、確認をやり直す
    - ※ 確認コマンド(lint、typecheck、test、build、synth)は、すべて通った(954 件)。画面での確認(1つのタブで Start が押せず案内が出ること、2つのタブで story を最後まで、途中で1人が抜けても進むこと)は、所有者が行う。
    - 段階2の PR をマージしたあとは、デプロイしてよい(要件のとおり、`story` が動くため)。デプロイは、所有者に確認してから行う

  - [x] 2.8 `story` を、お題つきの4コマ以上の物語にする(規則。Spec の修正に続くタスク)
    - 背景: 所有者が遊んだ結果、`story` は、お題がなく、2人だと2コマで終わるので、何を描けばよいか分からなかった。要件 4(4.1、4.2、4.3、4.6、4.8、4.9)と design の 4.1 を直した
    - 触るファイル: `packages/core/src/game/content.ts`(`STORY_PROMPTS` を 20 個ほど。英語の短い文で、子ども向け。`promptsFor('story')`)、`game/story.ts`、`game/types.ts`(`story` の状態に `prompt`、`turn`、`left`。`finished` に story だけが入れる任意の `prompt`)、`game/view.ts`(`prompt`、今の人、コマ数)、`game/index.ts`(`modeStart` と、`finished` へ `prompt` を引き継ぐ)、`packages/core/src/room-modes.ts`(`PANEL_LABELS` の `Development` を `Middle` に)と、それぞれのテスト。`game-service.test.ts` ほか、`story` を2コマ前提にしているテスト、`apps/local-server/src/server.game.test.ts`
    - 規則: コマ数は `max(人の数, 4)`(最大 8)。順番を繰り返す(2人は A, B, A, B)。`start` でお題を `ctx.random` だけで選び、`GameView.prompt` に入れる。抜けた人の番は飛ばして、残りの人で回す。今の人が抜けたコマは空。残りが 2 人未満なら、そこまでで `finished`。`GameService` は変えない(`reduceGame` の結果を使うだけ)
    - テスト: 4コマの名前が Beginning、Middle、Twist、Ending になること。2人は A, B, A, B で `finished`。3人は A, B, C, A。5〜8人は人数分。スキップと退出(今の人、ほかの人、残りが 2 人未満)。お題が一覧のどれかで、`playing` から `finished` まで変わらないこと。Property 3(N = 4〜8)と Property 4(fast-check)。2人で最後まで進むこと(Property 20)
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`
    - _Requirements: 4.1, 4.2, 4.4, 4.5, 4.8, 4.9, 14.10_

  - [x] 2.9 `story` の画面(お題、今のコマ、前のコマ、結果)
    - 触るファイル: `apps/web/src/components/game-panel.tsx`、`room-screen.tsx`、`story-result.tsx`、`apps/web/src/labels.ts`、それぞれのテスト
    - 描く人の下の画面に、お題、「Panel 3 of 4: Twist」のような今のコマ、前のコマの絵の拡大(あれば)を出す。ほかの人には、「<名札> is drawing panel 3: Twist」とお題を出す。結果は、お題を見出しにして、コマを、段階の名前と描いた人の名札つきで順番に並べる。文字は英語で、React のテキストだけで出す
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`。見た目は PC とスマホで目視する(所有者)
    - _Requirements: 4.3, 4.6, 10.2_

  - [ ] 2.10 チェックポイント(`story` のお題つき4コマ)
    - 5つの確認コマンド(1.8 と同じ)が通ること。ローカルで、2つのタブで `story` を最後まで遊べること(お題が出る、A, B, A, B で4コマ、結果にお題とコマの名前)。途中で1人が抜けたときに、そこまでで終わること
    - 画面での確認は所有者が行うので、このタスクは `[x]` にしない
    - ※ 確認コマンド(lint、typecheck、test、build、synth)は、すべて通った(1198 件)。画面での確認(2つのタブで `story` を最後まで、お題と4コマ、結果のお題と名札、途中で1人が抜けたとき)は、所有者が行う。

- [ ] 3. 【段階3】描いて投票(`theme_contest`、`find_the_one`)
  - [x] 3.1 お題と条件の一覧、描いて投票の規則
    - 触るファイル(新規): `packages/core/src/game/content.ts`(お題 30 個以上、条件 20 個以上。英語の短い文)、`game/draw-and-vote.ts`、`game/draw-and-vote.test.ts`、`game/content.test.ts`
    - 規則: design の 4.2 の表のとおり。勝者は、票が最大の絵の持ち主全員。票が0なら勝者なし。2人は互いに相手へ票を入れ、1票ずつの同点で、両方が勝者になる。自分の絵への票、2票目、2枚目の絵は受け付けない
    - テスト: 例示(2人の相互投票で両方が勝者、同数、票なし、絵が1枚だけ、スキップ、退出)、Property 20 の投票、Property 5(1人が提出する絵は高々1枚、票は高々1つ、自分の絵に票を入れない、勝者は票の最大の持ち主全員)、一覧に重複と空が無いこと
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6_

  - [x] 3.2 `GameService` の投票
    - 触るファイル: `packages/core/src/game-service.ts`(`vote_submit`)、`game-service.test.ts`
    - `vote_submit` を処理する(投票する人は、人の参加者だけ)
    - テスト: 投票の `wrong_phase` と `invalid_field`、2人が互いに票を入れて両方が勝者になる、3人以上の投票が完了して `finished` になる
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`
    - _Requirements: 5.4, 5.5_

  - [x] 3.3 画面: お題の表示、拡大表示、投票、結果
    - 触るファイル: `apps/web/src/components/enlarged-drawing.tsx`(新規)、`vote-result.tsx`(新規)、`shared-board.tsx`、`game-panel.tsx`、`app-state.ts`、各テスト、`styles/board.css`
    - 共有ボードの絵をタップすると拡大して、閉じられる。`voter` のときは、拡大表示から投票できる。お題または条件を、全員に見せる。投票の進み(`cast / needed`)を出す。結果は、勝者の名札と票数。画面が整ったら、`ENABLED_MODES` に `theme_contest` と `find_the_one` を足す(ここから、Start で選ばれる)。テスト: `ENABLED_MODES` が `story`、`theme_contest`、`find_the_one` になること
    - テスト: 拡大と閉じる、投票のボタンが `voter` だけに出ること、自分の絵には出ないこと、結果の表示、文字入力欄が無いこと
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`。見た目は PC とスマホで目視する
    - _Requirements: 5.7, 5.8, 9.2, 10.6_

  - [ ] 3.4 チェックポイント(段階3)
    - ※ 確認コマンド(lint、typecheck、test、build、synth)は、すべて通った(1088 件)。画面での確認(2つのタブで、描いて投票の2つのモードを最後まで)は、所有者が行う。
    - 5つの確認コマンドが通ること。ローカルで、2つのタブで、2つのモードを最後まで遊べること(モードは、乱数を固定して選ぶ)。`main` を取り込み、確認をやり直す

  - [x] 3.5 規則: 同点の `judging`
    - 触るファイル: `packages/core/src/game/types.ts`(`step` に `judging`、`GameResult.judge`、出来事 `judged`、`judge_failed`)、`game/draw-and-vote.ts`、`game/index.ts`、`game/view.ts`、`messages.ts`、`parser.ts`、`message-specs.ts` の関連、各テスト
    - 最多票が2人以上のとき `judging` に進む。`judged`(同点の絵の drawingId と reason)は、持ち主1人を勝者にして `finished`(`result.judge`)。`judge_failed` と `skip` は、同数の全員が勝者で `judge = null`。`judging` では `drawing`、`vote` は `wrong_phase`。`left` は審査を止めない。`tiedDrawings(state)` を足す。`GameResult` に `judge` を足す(ほかのモードは `null`)。`GameView.step` に `judging` を足し、パーサーも通す(古い部屋の `judge` の欠けは `null` として扱う)
    - テスト: 例示(2人の同点は `judging`、3人の同点、単独の最多は `finished`、票なし、`judged`、同点でない id、`judge_failed`、`skip`、`left`、`judging` の `drawing` と `vote`)、Property 5、20、21(規則の部分)、パーサーの往復
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`
    - _Requirements: 5.5, 5.9, 5.10, 5.11, 5.13_
  - [x] 3.6 AI 審査員: `AiJudge`、`MockAiJudge`、`BedrockAiJudge`
    - 触るファイル(新規): `packages/core/src/ai-judge.ts`、`ai-judge.test.ts`、`backend/lambdas/src/ai/bedrock-ai-judge.ts`、`bedrock-ai-judge.test.ts`、`select-ai-judge.ts`、`select-ai-judge.test.ts`。`packages/core/src/index.ts`(export)
    - design の 11 のとおり。Bedrock のクライアントは偽物で。本物は呼ばない
    - テスト: Mock が入力から決まること、リクエスト(モデル ID、画像の数と順、`maxTokens: 200`、お題)、答えの検査(Property 22)、8 秒、再試行しない、ログに画像・お題・reason が出ないこと、`selectAiJudge`(`AI_MODE` が `bedrock` のときだけクライアントを作る)
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`
    - _Requirements: 5.9, 5.10, 5.11, 5.12_
  - [x] 3.7 `GameService` と配線
    - 触るファイル: `packages/core/src/game-service.ts`、`bot-services.ts`、`apps/local-server/src/*`、`backend/lambdas/src/handler.ts`、`index.ts`、各テスト
    - `publish` の最後で `judging` に入ったことを見て、`AiJudge` を1回呼び、`judged` か `judge_failed` を反映して `publish` する。1日の上限は `claimAiSlot(roomId, now, { windowMs: 0, dailyCap })`。local-server は Mock、Lambda は `selectAiJudge`。IAM は変えない(変える必要があれば、理由を書いて止まる)
    - テスト: 1回だけ呼ぶこと、渡すものがお題と絵だけであること、あらゆる失敗が同点で終わること、上限、`skip` のあとの遅れた答えの破棄、同点でないときは呼ばないこと、`ai_comment` を送らないこと。local-server で、2人が `theme_contest` を最後まで遊び、Mock の審査で勝者が1人になる(`Math.random` を固定してモードを選ぶ)
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`
    - _Requirements: 5.9, 5.10, 5.11, 5.12, 5.13, 11.6, 12.6_
  - [ ] 3.8 画面と確認
    - ※ 確認コマンド(lint、typecheck、test、build、synth)は、1つずつ順に実行して、すべて通った(1248 件)。画面での確認(2つのタブで 	heme_contest を最後まで。Mock の審査員が勝者を1人選ぶ)は、所有者が行う。本物の Bedrock での確認は、CONFIRM_BEDROCK=yes AWS_REGION=<Region> npx tsx tests/smoke/bedrock-judge.ts(呼び出しは2回まで。実行していない)。
    - 触るファイル: `apps/web/src/components/game-panel.tsx`、`room-screen.tsx`、`vote-result.tsx`、`labels.ts`、各テスト
    - `judging` の間は全員に「The AI judge is deciding…」(スキップが使えるときは、ボタンも)。結果は、勝者の名札に「AI judge's pick」と reason(React のテキストだけ)。`judge` が `null` のときは今までどおり
    - テスト: 待ちの表示、結果の表示、`judge = null` のときの表示、reason が HTML として解釈されないこと
    - 完了の確認: `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`、`npm.cmd run build`、`npm.cmd run synth -w infra` を1つずつ順に。画面での確認(2つのタブで `theme_contest` を最後まで)は所有者が行う(`[x]` にしない)
    - _Requirements: 5.14, 10.6_
- [ ] 4. 【段階4】`whats_this`(テキストと流れるコメント)
  - [x] 4.1 Comment の整形・制限・禁止語
    - 触るファイル(新規): `packages/core/src/game/text.ts`、`game/banned-words.ts`、`game/text.test.ts`
    - `normalizeAnswer`(NFKC → 小文字 → 空白と記号を除く → カタカナをひらがな)、`sanitizeComment`(制御文字を除き、連続する空白を1つにし、前後を削る)、`isValidCommentLength`(1 以上 20 以下のコードポイント)、`containsBannedWord`。禁止語の一覧は、英語と日本語の短いもの。**一覧の中身は、チームがレビューする**
    - テスト: Property 8(`normalizeAnswer` は冪等。大文字小文字、全角半角、空白、カタカナの違いが結果に影響しない)、Property 10(`sanitizeComment` は冪等。結果に制御文字、連続する空白、前後の空白がない)、20 文字ちょうどと21文字、サロゲートペア(絵文字)の数え方、禁止語の検出
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`
    - _Requirements: 8.2, 8.4, 6.5_

  - [x] 4.2 秘密の言葉の一覧(Alias つき)
    - 触るファイル: `packages/core/src/game/content.ts`(追記)、`game/content.test.ts`
    - 描きやすい名詞を 50 個以上。各言葉に、英語と日本語の Alias を付ける。不適切になるものは入れない
    - テスト: 各言葉に Alias が1つ以上ある、正規化したあと言葉と Alias が重複しない、空がない、禁止語を含まない、Property 8 の後半(言葉も Alias も、答えると正解になる)
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`
    - _Requirements: 6.2, 6.5_

  - [x] 4.3 `whats_this` の規則
    - 触るファイル(新規): `packages/core/src/game/whats-this.ts`、`game/whats-this.test.ts`
    - design の 4.3 の表のとおり。ラウンド数 = 人の数(2人なら2ラウンドで、答える人は、どちらも相手の1人)。出題者が順番に交代。正解は、最初の1通だけが勝つ。正解者と出題者に +1。スキップと退出の扱い
    - テスト: 例示(2人で2ラウンド最後まで、正解、不正解、出題者の Comment は `wrong_phase`、絵の前の Comment は `wrong_phase`、スキップ、全ラウンド後の `finished` と得点)、Property 7(最初の正解だけが勝つ。出題者は各ラウンドで高々 +1)
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9_

  - [x] 4.4 `GameService` の Comment と、秘密の扱い
    - 触るファイル: `packages/core/src/game-service.ts`、`game-service.comment.test.ts`(新規)、`game-service.secret.test.ts`(新規)、`apps/local-server/src/server.test.ts`
    - `comment_submit`: モードと場面の検査(`wrong_phase`)→ 連投制限(`ConnectionState.lastCommentAt`。受け付けたときだけ更新。`rate_limited`)→ 整形と長さ(`invalid_field`)→ 禁止語(`comment_blocked`。配信しない、保存しない、ログに出さない)→ `reduceGame`。間違いは状態を変えず、全員へ `comment_added`。正解は CAS で書く。`game_secret` は、出題者の接続だけへ送る。`sendViewTo` は、途中参加者に秘密を渡さない
    - テスト(手動の時計): Property 11(2,000 ミリ秒の境目。拒否は記録を更新しない)、禁止語、モードと場面による拒否(`whats_this` と `picture_chain` 以外)、2人の同時の正解で1人だけが勝つ(Property 13 の一部)、**Property 12**(ゲームの進行を再現し、出題者以外の接続へ送られた、`ai_comment` を含むすべてのメッセージの JSON に、秘密の言葉も Alias も含まれない。途中参加者も含む。AI 司会者の偽物が、秘密の言葉をそのままコメントとして返すようにして、それでも漏れないこと、つまりゲーム中に `ai_comment` が送られないことも確かめる)、`local-server` のログに本文が出ない
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`
    - _Requirements: 6.4, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 12.1, 12.2, 12.3, 12.6, 14.2, 14.4_


  - [x] 4.6 画面: 答えの入力、流れるコメント、自動の拡大、結果
    - 触るファイル(新規): `apps/web/src/components/answer-bar.tsx`、`comment-overlay.tsx`、`scores-result.tsx`、各 `*.test.tsx`。`enlarged-drawing.tsx`、`game-panel.tsx`、`app-state.ts`、`index.html`、`styles/*.css`、既存のテスト(3つ)
    - `AnswerBar`: `<input type="text">`(`maxLength` は 20、`font-size: 16px`)と送信ボタン。送ったあとの2秒は、送信ボタンを無効にする。`textarea` と `contenteditable` は使わない。答える人(出題者以外)の下の画面は、キャンバスの代わりに `AnswerBar` だけにする(キーボードで画面の高さが縮むため)。`CommentOverlay`: 右から左へ約6秒、4つのレーン、同時に6つまで、`pointer-events: none`、`prefers-reduced-motion` では静止した一覧。本文は、必ずテキストとして出す。推測の場面で、今の絵を自動で拡大する。ラウンドの終わりに、答えと正解者を出す。結果は、点数と勝者
    - 画面が整ったら、`ENABLED_MODES` に `whats_this` を足す(ここから、人が2人以上のときの Start で選ばれる)。テスト: `ENABLED_MODES` が `picture_chain` 以外の4つになること
    - 「入力欄がない」ことを確認する既存の3つのテストを、「`whats_this` と `picture_chain` の答えの場面以外にはない」に直す。ソースに `dangerouslySetInnerHTML` がないことの検査を足す
    - 実機で、キーボードが出たときの送信ボタンの見え方を確かめる(`interactive-widget=resizes-content` を試す。6.3 でも確認する)
    - テスト: 入力欄がある場面と無い場面の全部、長さの上限、送信後2秒の無効、`CommentOverlay`(偽の時計。6つを超える分は出ない)、`prefers-reduced-motion`、拡大の自動と閉じる
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`。見た目は PC とスマホで目視する
    - _Requirements: 8.7, 8.8, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 10.2, 10.4, 14.6, 14.7_

  - [x] 4.7 local-prototype の要件 1.3 に例外を足す(Spec の修正。別のコミット)
    - 触るファイル: `.kiro/specs/local-prototype/requirements.md`(要件 1.3)
    - 「文字入力欄を含まない」に、「`whats_this` と `picture_chain` の答えの場面を除く」を足す。`textarea` と `contenteditable` は引き続き禁止
    - 完了の確認: `npm.cmd run lint`(Prettier)
    - _Requirements: 15.2_

  - [ ] 4.8 チェックポイント(段階4)
    - ※ 確認コマンド(lint、typecheck、test、build、synth)は、すべて通った(1165 件)。画面での確認(2つのタブで whats_this を1回、答えが絵の上を流れること。キーボードが出たときの送信ボタンの見え方)は、所有者が行う。
    - 5つの確認コマンドが通ること。ローカルで、2つのタブで `whats_this` を1回、答えが絵の上を流れること。`main` を取り込み、確認をやり直す

- [ ] 5. 【段階5】`picture_chain`
  - [x] 5.1 しりとりの文字の規則
    - 触るファイル: `packages/core/src/game/text.ts`(追記)、`game/text.test.ts`
    - `hintChar(word)`(整形したあと、末尾の「ー」を除き、小さい仮名を大きくして、最後の1文字)、`startsWithHint(word, hint)`
    - テスト: Property 9(`startsWithHint` は、整形した最初の文字が `hint` と等しいときだけ真)、例(`りんご` → `ご`、`ラーメン` → `ン` を `ん` に、`コーヒー` → `ひ`、`ちゃ` → `や`、`cat` → `t`、空文字)
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`
    - _Requirements: 7.2, 7.3_

  - [x] 5.2 `picture_chain` の規則
    - 触るファイル(新規): `packages/core/src/game/picture-chain.ts`、`game/picture-chain.test.ts`
    - design の 4.4 の表のとおり。1人目は何でも描く。以降は、前の絵の言葉を答えてから、次の絵を描く。最後に、1人目が最後の絵の言葉を答える。言葉は、最初の言葉以外、`hint` で始まらなければならない(`invalid_word`。もう一度送れる)。スキップは、言葉を `'-'`、`hint` をなしにする。言葉は状態に保存する(`comment_added` は送らない)
    - テスト: 例示(2人で最後まで進む、4人、全員の言葉、`invalid_word`、スキップ、退出)、Property 9 の受け付けた言葉の部分
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`
    - _Requirements: 7.1, 7.3, 7.5_

  - [x] 5.3 `GameService` で、言葉を受け付ける
    - 触るファイル: `packages/core/src/game-service.ts`、`game-service.comment.test.ts`(追記)
    - `picture_chain` の `comment_submit` は、同じ整形・連投制限・禁止語の検査を通して、`reduceGame` へ渡し、CAS で書き、`game_state` を全員へ送る
    - テスト: 同じ検査(長さ、連投、禁止語)が効くこと、`invalid_word`、言葉が `game_state`(`panels[].word`)で配られて、`comment_added` が送られないこと、`lobby` での `wrong_phase`
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`
    - _Requirements: 7.3, 7.6, 8.1, 8.5_


  - [x] 5.5 画面: しりとりの進行と結果
    - 触るファイル: `apps/web/src/components/answer-bar.tsx`、`game-panel.tsx`、`chain-result.tsx`(新規)、`app-state.ts`、`labels.ts`、各テスト
    - 言葉を答える人には、`AnswerBar`(4.6 と同じ)と、「Draw something that starts with X」の案内(`hint` があるとき)。`invalid_word` の文言。結果は、絵と言葉を交互に並べる。画面が整ったら、`ENABLED_MODES` に `picture_chain` を足す。このとき `ENABLED_MODES` が `ROOM_MODES` と同じ5つになることを、`room-modes.test.ts` のテストで固定する(足し忘れを検出する)
    - ※ 遊び方を作り直すため、ENABLED_MODES から一時的に外した(5.10 で戻した)
    - テスト: 案内の表示、`AnswerBar` が言葉の場面だけにあること、結果の並び、`invalid_word` の表示
    - 完了の確認: `npm.cmd test`、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`。見た目は PC とスマホで目視する
    - _Requirements: 7.4, 7.6, 10.2_

  - [ ] 5.6 チェックポイント(段階5)
    - ※ 確認コマンド(lint、typecheck、test、build、synth)は、すべて通った(1171 件)。画面での確認(2つのタブでしりとりを1周)は、所有者が行う。
    - 5つの確認コマンドが通ること。ローカルで、2つのタブでしりとりを1周できること。`main` を取り込み、確認をやり直す
  - [x] 5.7 【しりとりの作り直し】規則: `game/picture-chain.ts`
    - 背景: 実機で遊ぶと、答えた言葉から必ずつながるので、「絵で伝わったか」のおもしろさがなかった。要件 7 と design の 4.4 を、新しい遊び方に直した(別のコミット)。このタスクから 5.10 までは、`ENABLED_MODES` から `picture_chain` を外したまま進める
    - 触るファイル: `packages/core/src/game/picture-chain.ts`、`picture-chain.test.ts`、`types.ts`(`picture_chain` の状態と `GameResult.links`)、`view.ts`(`playing` の間は言葉を出さない)、`index.ts`(`left` に残りの人数を渡す)、`parser.ts`(`result.links`)と、`GameResult` を作る他のモードの `links: null`
    - 遊び方: Turn の数は `max(人数, 4)`。同じ人が `word` → `draw` の順に行う。番の人は前の絵だけを見る。つながっていない言葉も受け付ける(`invalid_word` を使わない)。`skip` は Turn ごと飛ばす(言葉 `'-'`、絵 `null`)。番の人が抜けたら `skip` と同じ。残りが 2 人未満なら、そこまでで `finished`
    - 結果に `links`(boolean の配列。`words.length - 1` 個)を持つ。`links[i]` は `startsWithHint(words[i + 1], hintChar(words[i]))`。どちらかが `'-'` なら偽
    - テスト: 例示(2人で4 Turn、描くのが4回、言葉が4回、つながり3つ。つながる / 切れる、`-`、飛ばし、退出、2人未満)。プロパティ(任意の言葉の列で `links` が規則と一致する、`playing` の `GameView` に言葉が入らない、Turn の数と番の人)
    - 完了の確認: `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`、`npm.cmd run build`
    - ※ `apps/web` の `chain-flow.test.tsx` は、5.9 で新しい画面に合わせて書き直し、`describe.skip` を外した。`GameService` の `picture_chain` のテスト(`game-service.comment.test.ts`)は、このタスクで新しい遊び方に直した
    - _Requirements: 7.1, 7.2, 7.3, 7.5, 7.6, 7.7, 7.9, 14.1_
  - [x] 5.8 【しりとりの作り直し】`GameService` と local-server
    - 触るファイル: `packages/core/src/game-service.ts`、`game-service.comment.test.ts`、`apps/local-server/src/server.game.test.ts`(または同じ形のテスト)
    - `playing` の間は、言葉をどのメッセージにも入れない(`comment_added`、`game_state`、`room_joined`、`ai_comment`)。`finished` の `game_state` で `result.words` と `result.links` を送る。言葉の本文をログに出さない
    - テスト: 言葉を送っても、全接続(途中参加者を含む)へのメッセージに言葉がないこと。`finished` で `words` と `links` が届くこと。`local-server` で、2人が `picture_chain` を最後まで遊ぶこと(`Math.random` を固定して、モードを選ぶ)
    - 完了の確認: `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`、`npm.cmd run build`
    - _Requirements: 7.4, 8.5, 12.7, 14.2, 14.10_
  - [x] 5.9 【しりとりの作り直し】画面
    - 触るファイル: `apps/web/src/components/answer-bar.tsx`、`game-panel.tsx`、`chain-result.tsx`、`app-state.ts`(または同じ役割のファイル)、`labels.ts`、各テスト
    - `word` の場面: 「Write what you will draw (only you can see it)」の入力欄(16px 以上。`textarea` と `contenteditable` を使わない)。送った言葉は、画面が手元に覚える。`draw` の場面: 前の絵の拡大と「You are drawing: <word>」。拒否されたら、覚えた言葉を捨てる。ほかの人の番は「<名札> is drawing…」だけ
    - 結果: 絵と言葉を順に並べ、間に ✓/✗、「Links: n / m」を出す。React のテキストだけで出す(`innerHTML` を使わない)
    - 完了の確認: `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`、`npm.cmd run build`
    - _Requirements: 7.2、7.4、7.8、8.7、8.8、10.2_
  - [ ] 5.10 【しりとりの作り直し】チェックポイント
    - `ENABLED_MODES` に `picture_chain` を戻す(`room-modes.test.ts` も、ROOM_MODES と同じ5つに戻す)。`npm.cmd run lint`、`typecheck`、`test`、`build`、`synth -w infra` を1つずつ順に実行して通す
    - ローカルで、2つのタブでしりとりを最後まで遊べること(画面での確認は所有者が行う。確認されるまで [x] にしない)
    - ※ 結果(2026-12-01): `ENABLED_MODES` に `picture_chain` を戻し、`room-modes.test.ts` も、ROOM_MODES と同じ5つを確かめる形に戻した。`npm.cmd run lint`、`typecheck`、`test`(1185 件が成功、49 件はスキップ)、`build`、`synth -w infra`(AWS の認証情報なし)は、1つずつ順に実行して、すべて通った
    - ※ **所有者の確認が必要**: 2つのタブで、Start を押して `picture_chain` が選ばれ、word → draw を最後まで遊べること、結果に ✓/✗ と「Links: n / m」が出ること。まだ確認されていないので、5.10 は [x] にしない

- [ ] 6. 【段階6】仕上げ
  - [x] 6.1 `docs/judges.md` に、モードの説明を足す
    - 触るファイル: `docs/judges.md`(英語)
    - 5つのモードの遊び方、テキストが使われる場面と制限(20 文字、2 秒に1回、禁止語)。1台では、ボットと AI のコメントを試せること(人が1人のとき、Start は押せず、案内が出ること)。ゲームは、ブラウザのタブ2つ、または2台で試すこと(ゲームは人が2人以上で、ボットは加わらない)。モードは Start を押したときに、5つから1つが決まること。ゲーム中は AI のコメントが出ないこと
    - 完了の確認: `npm.cmd run lint`(Prettier)
    - _Requirements: 15.3_

  - [x] 6.2 ai-host の Spec の design に、ゲーム中の AI 司会者の停止を追記する(Spec の修正。別のコミット)
    - 触るファイル: `.kiro/specs/ai-host/design.md`
    - ゲーム中の AI 司会者の停止は、requirements.md に、要件 3.8、3.9、7.8 として足し済み(room-modes の Spec の修正と同じコミット)。ここでは `design.md` に、`askAiHost` の門(`playing` の間は何も呼ばない)と、呼び出しの途中で `playing` になった結果を捨てることを書く(room-modes の design の「8. ボット」と同じ内容)。複数ボットは書かない(この Spec では使わない)
    - 完了の確認: `npm.cmd run lint`(Prettier)
    - _Requirements: 15.4_

  - [ ] 6.3 実機で確認する(手動。コーディングのタスクではない)
    - iPhone で、答えの入力欄にキーボードが出ても、送信ボタンが隠れないこと。拡大表示と流れるコメント。1台では、AI のコメントが動き(段階7のあとは、ボットはいない)、人が1人のとき Start が押せず案内が出ること。ゲームは、タブ2つ、または2台で、4つのモードを1回ずつ遊べること(段階7のあと。`find_the_one` は選ばれない)。`whats_this` で、答えの一覧に、誰が何と答えたか、誰が当てたかが残ること。ロビーで「The game is chosen when someone presses Start」が出て、Start のあとにモード名が出ること。ゲーム中は AI のコメントが出ず、ボットが何もしないこと。位置情報を許可しない端末でも遊べること
    - **完了の条件**: 2つのタブ(または2台)で、4つのモードがそれぞれ最後まで遊べること。2台で、`whats_this` の答えが相手の絵の上に流れること
    - _Requirements: 9.1, 9.2, 9.3, 10.4_

  - [ ]\* 6.4 AI(Bedrock)が人の絵を見て、ボットとして `whats_this` の答えを送る(任意)
    - **5つのゲームがすべて終わった後にだけ行う。** 時間が余ったときの任意のタスク
    - 触るファイル: `packages/core/src/bot-service.ts`、テスト。(必要なら)`packages/core/src/game/`
    - 人の出題者の番に、ボットが、AI(`AiHost`)が人の絵から読み取った主題で、答え(`comment_submit`)を送る。枠(`claimAiSlot`)が取れないときは、答えを送らない。実際の Bedrock の呼び出しは、所有者に確認してから
    - **ゲーム中の AI の規則(要件 11.6、12.6、ai-host の要件 3.8、3.9)を、このとき改めて決める**: いまは、ゲーム中は AI を呼ばない。この機能は、ゲーム中に AI を呼ぶので、先に requirements と design を直す(別のコミット)。AI の答えが、秘密の言葉の漏えいにならないことも、そこで決める。ボットは、ゲームの参加者(Turn_Order、点数)には入れない案を、最初に検討する
    - この Spec の範囲外(後続)
    - _Requirements: (範囲外)_

  - [ ] 6.5 最終チェックポイント
    - `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`、`npm.cmd run build`、`npm.cmd run synth -w infra` がルートで通ること。`npm.cmd ci` が成功すること。すべての Property(1〜28)に、テストがあること。保留しているタスクがあれば報告する
    - デプロイは、所有者に確認してから行う

- [ ] 7. 【段階7】プレイテスト 1 の変更
  - 背景: みんなで遊んだ結果、(1) `find_the_one` は `theme_contest` と違いが分からない、(2) ボットがいても Start が押せず分かりにくい、(3) `whats_this` の答えが流れて消え、誰が当てたか分からない、の3つを直す。requirements と design は、先に直した(別のコミット。要件 1.3、5.15、6.10〜6.13、8.5、9.8、11、13.11、14.5、14.8、14.12、15.3、15.5、15.6。判断 22〜24。Property 1、23、24)
  - [x] 7.1 `find_the_one` を Start で選ばない
    - 触るファイル: `packages/core/src/room-modes.ts`(`ENABLED_MODES` から外す。コメント)、`room-modes.test.ts`、`game-service` と `reduceGame` のテストで、`find_the_one` を Start で選ぶことを前提にしたもの(`enabledModes: ROOM_MODES` を渡す形に直す)
    - `ROOM_MODES`、パーサー、`reduceGame` の `find_the_one` の規則、お題の一覧、画面のモード名(`labels.ts`)は残す
    - テスト: Property 1(既定の `ENABLED_MODES` で、4つが等確率で、`find_the_one` は選ばれない。`ENABLED_MODES` は `ROOM_MODES` から `find_the_one` を除いたものと同じ)。`find_the_one` の状態がパーサーと `toGameView` で読めること(既存のテストが通ること)
    - 完了の確認: `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`
    - _Requirements: 1.3, 5.15, 14.8_
  - [x] 7.2 ボットを部屋に入れない
    - 触るファイル: `packages/core/src/bot-service.ts`(`BotServiceOptions.botJoinsRooms`。既定は偽。偽のとき `maintainBot` は `ensureBot` を呼ばない)、`bot-test-support.ts`(既存のボットのテストのため、既定で真を渡す)、`bot-services.ts`(設定を通す)、テスト
    - ボットのコード、手描きの絵、テストの部品は消さない(判断 23)。local-server と Lambda は、設定を渡さない(偽)
    - テスト: Property 24(既定で、人が部屋を作る・入る・2人目が入る・全員が出る、のどれでもボットが入らない。ボットのいない部屋で、`lobby` と `finished` の人の絵のあとに AI 司会者がコメントする。部屋ごとの 20 秒は守る)。`botJoinsRooms: true` で今までどおり。local-server の統合テストで、部屋の参加者が人だけであること(ボットがいる前提のテストは直す)
    - 完了の確認: `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`
    - _Requirements: 11.1, 11.2, 11.3, 14.5_
  - [x] 7.3 方針と ai-host の Spec を直す(ステアリングと Spec の修正。別のコミット)
    - 触るファイル: `.kiro/steering/product.md`(「審査員が1人・1台でも試せる」を外し、1台では AI のコメント、ゲームはタブ2つか2台、に直す。ボットは部屋に入らない。主な体験の流れの「5種類のミニゲーム」を4つに)、`.kiro/specs/ai-host/requirements.md` と `design.md`(ボットの参加は、設定 `botJoinsRooms` が偽のとき行わない。AI 司会者はボットなしで今までどおり)
    - **PR の説明に、ステアリングの変更を書く**
    - 完了の確認: `npm.cmd run lint`(Prettier)
    - _Requirements: 15.5, 15.6_
  - [x] 7.4 `comment_added.correct` を足す(契約。3人のレビュー対象)
    - 触るファイル: `packages/core/src/messages.ts`、`parser.ts`(`correct` がなければ `false`)、`message-specs.ts`、`packages/core/README.md` の表、`game-service.ts`(`comment` で、`applied.changed` を `correct` に使う。正解の `comment_added` は `game_state` の前に送る)、テスト
    - 得点、20 文字、2 秒、禁止語、秘密の扱いは変えない
    - テスト: パーサーの往復(`correct` あり、なし)。`GameService`: 間違いは `correct: false`、勝った答えだけ `correct: true`、正解のあとに届いた答えは `wrong_phase` で `comment_added` なし、スキップで終わったラウンドに `correct: true` はない(Property 23 の (a))。Property 12 のテストが通ること
    - 完了の確認: `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`
    - _Requirements: 6.11, 6.13, 13.11, 14.12_
  - [x] 7.5 画面: 答えの一覧と「4つのゲーム」
    - 触るファイル: `apps/web/src/state/app-state.ts`(`room.answers`)、`components/answer-list.tsx`(新規)、`components/room-screen.tsx`、`styles/game.css`、テスト
    - 推測の場面は今のラウンドの一覧(拡大表示の中)、次のラウンドの描く場面は前のラウンドの一覧。結果の画面は、全ラウンドの一覧を `Round <n>` の見出し付きでラウンドの順に並べ、スクロールで全部見られるようにする。勝った答えに ✓ と「Winner」。本文はテキストとして出す。流れるコメントは残す
    - テスト: リデューサー(届いた順、同じ `commentId` は1回、`correct` の印、1ラウンド 50 件、全ラウンド(最大 8)、ラウンドの番号、退出で捨てる。Property 23 の (b)(c))。一覧の表示(名札とテキスト、勝った答えの印、HTML として解釈しない)。画面の場面ごとに、どの一覧が出るか
    - 完了の確認: `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`、`npm.cmd run build`
    - _Requirements: 6.10, 6.11, 6.12, 9.8, 14.12_
  - [x] 7.6 `docs/judges.md` を直す
    - 触るファイル: `docs/judges.md`(英語)
    - 4つのゲーム(`find_the_one` の行を消す)。ボットの節を消し、1台では AI のコメントを試せること、ゲームはタブ2つ(または2台)で試すことにする。`whats_this` の答えが一覧に残り、誰が当てたか分かること
    - 完了の確認: `npm.cmd run lint`(Prettier)
    - _Requirements: 15.3_
  - [ ] 7.7 チェックポイント(段階7)
    - ※ 結果: `npm.cmd run lint`、`typecheck`、`test`(1318 件が成功、49 件はスキップ)、`build` が通った。ボットが入らないこと、ボットなしで AI のコメントが出ること、答えの一覧は、自動のテスト(core、local-server、Lambda、画面)で確かめた。画面での確認(1つのタブでボットが入らない、2つのタブで `whats_this` の答えの一覧が残る)は、所有者が行う。まだ確認されていないので、7.7 は [x] にしない
    - `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`、`npm.cmd run build` がルートで通ること。ローカルで、1つのタブで部屋を作るとボットが入らず、絵を送ると AI のコメント(モック)が出ること。2つのタブで、4つのモードのどれかが選ばれ、`whats_this` で答えの一覧が残ること(画面での確認は所有者が行う)

- [ ] 8. 【段階8】プレイテスト 2 の変更
  - 背景: プレイテスト 1 の残り。(1) 2人の投票が毎回同点になる、(2) `whats_this` は2人だと競争がない、(3) `story` のお題が分かりにくい、(4) 投票の場面で絵が小さい、(5) 結果の画面で勝者を見るのにスクロールが要る、の5つを直す。requirements と design は、先に直した(別のコミット。要件 1.3、4.8、5.4、5.5、6.1、6.14、10.8、10.9、14.10、14.13、15.3。判断 25〜29。Property 5、20、25)
  - [x] 8.1 自分の絵にも投票できるようにする
    - 触るファイル: `packages/core/src/game/draw-and-vote.ts`(`drawAndVoteVote` の、自分の絵の拒否を外す)、`draw-and-vote.test.ts`、`game-service.vote.test.ts` ほか、自分の絵への票を拒否する前提のテスト
    - 1人1票、2票目は `wrong_phase`、ゲームにない絵は `invalid_field`、同点の `judging` と AI 審査員は変えない
    - テスト: Property 5(自分の絵への票を数える)。2人がそれぞれ自分に入れると同点で `judging`、2人が同じ絵に入れるとその持ち主が勝つ
    - 完了の確認: `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`
    - _Requirements: 5.4, 5.5, 14.13_
  - [x] 8.2 モードごとに必要な人数を持たせる(`whats_this` は3人以上)
    - 触るファイル: `packages/core/src/room-modes.ts`(`MODE_MIN_HUMANS`、`eligibleModes`)、`game/index.ts`(`start` で、人の数で選べるモードだけから選ぶ。残りがなければ `not_enough_players`)、テスト(`room-modes.test.ts`、`reduce.test.ts`、2人で `whats_this` を遊ぶ前提のテストは3人に直す)
    - `MIN_HUMANS` は 2 のまま。途中で2人になった `whats_this` は続ける(今の `whatsThisLeft` の動き。テストで固定する)
    - テスト: Property 25(2人では `whats_this` が選ばれず3つが等確率、3人以上では4つ、`MIN_HUMANS` は `MODE_MIN_HUMANS` の最小値、選べるモードがないと `not_enough_players`)。Property 20(3人の `whats_this` が最後まで進む、1人が抜けて2人で最後まで進む)
    - 完了の確認: `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`
    - _Requirements: 1.3, 6.1, 6.14, 14.10, 14.13_
  - [x] 8.3 `story` のお題を昔話・童話にする
    - 触るファイル: `packages/core/src/game/content.ts`(`STORY_PROMPTS`)、`content.test.ts`、お題の文字列を固定で比べているテスト
    - 判断 27 の基準で 20 個。英語。著作権の切れた話だけで、特定の会社の映画や作品の名前・キャラクターは使わない
    - テスト: 20 個前後で重複がない、どれも空でなく短い(既存のテスト)
    - 完了の確認: `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`
    - _Requirements: 4.8, 14.13_
  - [x] 8.4 画面: 自分の絵への投票、投票の場面の上下の配分、結果の画面の並び
    - **画面の設計を先に出し、承認を得てから実装する**(`implementation-workflow.md`)
    - 触るファイル(予定): `apps/web/src/components/room-screen.tsx`(自分の絵にも投票ボタンを出す。投票の場面の配分。結果の画面の要約と中身)、`vote-result.tsx`、`scores-result.tsx`、`story-result.tsx`、`chain-result.tsx`、`styles/room.css`、`styles/game.css`、テスト
    - PC とスマホの縦画面で確認する(所有者)
    - _Requirements: 5.4, 10.8, 10.9, 14.13_
  - [x] 8.5 `docs/judges.md` を直す
    - 触るファイル: `docs/judges.md`(英語)
    - 自分の絵にも投票できること、`whats_this` は3人以上で遊ぶこと(2人では選ばれない)、`story` のお題の例、結果の画面で勝者が一番上に出ること
    - 完了の確認: `npm.cmd run lint`(Prettier)
    - _Requirements: 15.3_
  - [ ] 8.6 チェックポイント(段階8)
    - ※ 結果: `npm.cmd run lint`、`typecheck`、`test`(1335 件が成功、49 件はスキップ)、`build` が通った。PC とスマホの縦画面での見た目の確認は、所有者が行う。まだ確認されていないので、8.6 は [x] にしない
    - `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`、`npm.cmd run build` がルートで通ること。PC とスマホの縦画面での確認は、所有者が行う

- [ ] 9. 【段階9】しりとりの作り直し(チェーン v3)
  - 背景: 遊んでみて、言葉を先に宣言する形(word → draw)は面白くなかった。絵だけを描き、AI が絵を英単語として読み、つながらない絵か同じ単語の絵が出たら終わり、終わったあとに各自が「描いたつもり」を送る形に作り直す。requirements と design は、先に直した(別のコミット。要件 7(書き直し)、8.1、8.5、10.9、11.6、12.7、13.12、14.14、14.15、15.7。判断 30〜35。Property 9、20、26〜28)
  - [x] 9.1 規則: `game/picture-chain.ts` を作り直す
    - 触るファイル: `packages/core/src/game/picture-chain.ts`、`picture-chain.test.ts`、`types.ts`(`picture_chain` の状態、`ChainEnd`、`ChainResult`、`GameEvent` の `read`)、`index.ts`(`read` の出来事を `reduceGame` に通す)、`view.ts`(`playing` の間は Reading と Intent を出さない。`reading`、`naming` の場面。`finished` の `result.chain`)、`text.ts` または `ai-word-reader.ts`(`normalizeReading`、`normalizeCandidates`)、`messages.ts`(`GameStep` に `reading`、`naming`)、`parser.ts`(新しい `step`、`result.chain`。古い `word` と `words` と `links` も読む)、`migrateChain`(古い部屋の読み替え: `playing` は、その時点の絵で `finished`(`limit`)にする。続ける仕組みは作らない。判断 35)、各テスト
    - 遊び方は、判断 30。Turn の上限、つながりの判定(`hintChar` / `startsWithHint`)、`broken`、`repeat`、`limit`、`left`、`naming`(描いた人が Turn の順に Intent)、スキップと退出
    - テスト: Property 26(候補の列から、つながり(どの組み合わせでもよい)、Reading と `linkedFrom`、終わり方、結果、読めなかった Turn の数)、Property 27(整形)、Property 9、Property 20(2人で最後まで)、古い部屋の読み替え(`playing` の `word` / `draw` は、その時点の絵で `finished`(`limit`)、`finished` の `words` / `links` は `chain` へ)。古い `word` の規則のテストは消す
    - 完了の確認: `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`
    - _Requirements: 7.1〜7.12、7.14、12.7、13.12、14.14_
  - [x] 9.2 `AiWordReader`: インターフェースと `MockAiWordReader`
    - 触るファイル: `packages/core/src/ai-word-reader.ts`(新規。`normalizeReading` はここに置いてもよい)、`index.ts`(export)、テスト
    - 判断 31、32、33。読み取りの結果は、単語の配列(多くて3つ。判断 31、32)。`MockAiWordReader` は、読みの列(候補の配列、1つの単語、または null)を呼ばれた順に返す(つながる、切れる、同じ、失敗を作れる)。引数なしは、しりとりでつながる固定の列
    - テスト: Mock が決まった順に返すこと、尽きたら最後の値、null は失敗
    - 完了の確認: `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`
    - _Requirements: 7.13、14.14_
  - [x] 9.3 `GameService`: 読み取りと `naming`、配線
    - 触るファイル: `packages/core/src/game-service.ts`(`runReader`。`GateResult.publish` が受理した絵を受け取る形に直す(`room-service.ts` も)。`comment` を `naming` の Intent に通す。`wrong_phase` の捨て方)、`bot-services.ts`(`aiWordReader` を渡す。既定は `MockAiWordReader`)、`apps/local-server/src/server.ts`(Mock)、テスト
    - 1回の読み取りにつき `claimAiSlot(windowMs: 0)` を1回。再試行なし。`ai_comment` は送らない。読めない場合はすべて null。遅れた答えは捨てる
    - テスト: Property 28(`playing` の間は Reading と Intent がどのメッセージにもない。AI の偽物が単語を返しても。`finished` で `result.chain` に入る)。上限、失敗、遅れ、1日の上限。AI 司会者の「ゲーム中は呼ばない」のテストが変わらず通ること
    - 完了の確認: `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`
    - _Requirements: 7.3、7.5、7.6、7.8、7.13、11.6、12.7、14.14_
  - [x] 9.4 `BedrockAiWordReader` と Lambda の配線
    - 触るファイル: `backend/lambdas/src/ai/bedrock-ai-word-reader.ts`(新規)、`select-ai-word-reader.ts`(新規)、`backend/lambdas/src/index.ts`、`handler.ts`、テスト
    - `BedrockAiJudge` と同じクライアント、モデル、8 秒、再試行なし。ログに画像と単語を出さない。CDK の変更は要らない(IAM と環境変数はそのまま)。実際の Bedrock の呼び出しは、所有者に確認してから(デプロイ後)
    - テスト: 偽のクライアントで、要求(画像1枚)、JSON の答え(`{"words": [...]}`、3つまで)、`unsafe`、8 秒の時間切れ、再試行なし、ログ
    - 完了の確認: `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`
    - _Requirements: 7.13、14.14_
  - [x] 9.5 local-server と Lambda のテストを、`enabledModes` でモードを固定する形に直す
    - 触るファイル: `apps/local-server/src/server.game.test.ts`、`backend/lambdas/src/handler.test.ts`、ほか、乱数と `ENABLED_MODES` の順番でモードを選んでいるテスト
    - `ENABLED_MODES.indexOf(...)` と乱数をやめ、`enabledModes: [...]`(local-server は `LocalServerOptions.enabledModes`、Lambda は `HandlerDeps` にテスト用の `enabledModes` を足す)で固定する。`picture_chain` の統合テストは、Mock の読みの列で、チェーン v3 を最後まで遊ぶ
    - 完了の確認: `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`
    - _Requirements: 14.14、14.15_
  - [x] 9.6 画面: しりとりの進行、`reading` の待ち、`naming`、結果
    - **画面の設計を先に出し、承認を得てから実装する**(`implementation-workflow.md`)
    - 触るファイル(予定): `apps/web/src/components/game-panel.tsx`、`room-screen.tsx`、`chain-result.tsx`、`answer-bar.tsx`(Intent の入力)、`labels.ts`、`state/app-state.ts`、古い word の部分(`sentWord` など)の削除、テスト
    - _Requirements: 7.2、7.3、7.8、7.11、10.9_
  - [x] 9.7 文書: `docs/judges.md` と、バナーの1行ルール
    - 触るファイル: `docs/judges.md`(英語)、`apps/web/src/labels.ts`(`modes.picture_chain.rule`。画面のタスクと同じコミットでもよい)
    - 新しい遊び方(絵だけを描く、AI が絵を単語として読む、つながらない・同じ単語で終わる、終わったあとに描いたつもりを送る)。結果の見方。AI が使えないときの扱い
    - 完了の確認: `npm.cmd run lint`(Prettier)
    - _Requirements: 15.7_
  - [ ] 9.8 チェックポイント(段階9)
    - `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`、`npm.cmd run build` がルートで通ること。実際の画面と、実際の Bedrock での確認は、所有者が行う

- [ ] 10. 【段階10】プレイテスト 3: 部屋の流れ(自動スキップ、ゲーム中は入れない、もう1回)
  - 背景: みんなで遊んで、(1)放置すると、人が Skip を押すまで進まない、(2)ゲーム中に新しい人が入れてしまう、(3)1つの部屋で1回しか遊べない、の3つを直す。requirements と design は、先に直した(別のコミット。要件 16、17、18、2.2、2.6、2.7、3.5、3.6、3.8、13.13、14.16、15.8。判断 36〜39。Property 29〜31)
  - [x] 10.1 契約: `game_stay`、`game_in_progress`、`RoomSummary.inGame`、`GameView.stay`
    - 触るファイル: `packages/core/src/messages.ts`(`GameStay`、`ErrorCode`、`RoomSummary`、`GameView`)、`error-text.ts`、`message-specs.ts`、`parser.ts`(`game_stay`、`room_list` の `inGame`、`game_state` の `stay`。`stay` がなければ空)、core の README の表、`room-service.ts`(`buildRoomList` が `inGame` を入れる。`game_stay` は `games.handle` へ渡す)、`game-service.ts`(`dispatch` に、仮の `game_stay` の分岐。何もせず捨てる)、テスト
    - `GameView.stay` は、`toGameView` が `finished` の状態から作る(状態の `stay` は 10.2 で足すので、この時点では常に空)
    - テスト: Property 17(新しいメッセージの往復と拒否)、`MESSAGE_SPECS` と README の一致
    - 完了の確認: `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`
    - _Requirements: 13.13、17.7_
  - [x] 10.2 規則: `finished` の Stay と、ロビーへの戻り
    - 触るファイル: `packages/core/src/game/types.ts`(`finished` の `stay`、`GameEvent` の `stay`)、`index.ts`(`reduceGame` の `finished`: `stay`、`left`。`shouldReturnToLobby`)、`view.ts`(`stay` を出す)、テスト
    - 判断 38 の条件。同じ人の2回目は状態が変わらない。`lobby` と `playing` の `stay` は `wrong_phase`。`left` は `stay` から外して再判定
    - テスト: Property 31(純関数。出来事の列。1人だけ Stay して残りが全員抜ける)
    - 完了の確認: `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`
    - _Requirements: 18.2〜18.5、18.7、14.16_
  - [x] 10.3 `RoomStore.clearDrawings`
    - 触るファイル: `packages/core/src/room-store.ts`、`memory-room-store.ts`、`backend/lambdas/src/dynamodb-room-store.ts`(`deleteDrawingsOf` を使う)、契約テスト(メモリと DynamoDB の偽物)
    - `RoomStore` に足すと `DynamoDbRoomStore` が typecheck で落ちるので、同じコミットで直す(`updateGame` と同じやり方)。部屋がなくても失敗しない。ほかの部屋の絵は消さない
    - 完了の確認: `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`
    - _Requirements: 18.5、13.13_
  - [x] 10.4 `RoomService`: ゲーム中は入れない
    - 触るファイル: `packages/core/src/room-service.ts`(`joinRoom`)、テスト
    - 判断 37。確認は、再参加の経路のあと、別の部屋から外す処理より前。部屋番号と一覧の `roomId` の両方で `game_in_progress`
    - テスト: Property 30(部屋番号、`roomId`、すでにいる接続、別の部屋にいる接続、`lobby`、`finished`、`game` なしの古い部屋、断られたときに部屋と送信が変わらないこと)
    - 完了の確認: `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`
    - _Requirements: 2.6、17.1〜17.6、17.8、14.16_
  - [x] 10.5 `GameService`: Stay、静かな `wrong_phase`、絵の削除、一覧の更新
    - 触るファイル: `packages/core/src/game-service.ts`(`game_stay` の `dispatch`、`handle` が `game_skip` と `game_stay` の `wrong_phase` を送らない、`publish` の `clearDrawings` と `roomsChanged`)、既存のテスト(`game_skip` の `wrong_phase` を確かめているもの)、新しいテスト
    - 判断 36〜38。`publish` は、`previous` と `state` の `phase` を比べる
    - テスト: Property 29(サーバー側: 早い送信、重複、同時の2通、`reading` のまま止まった状態、遅れて届いた読み)、Property 31(`game_stay` から `lobby`、絵の削除、期限が同じ、2回目のゲーム)、Property 30(`roomsChanged`)。AI 司会者のテスト(ゲーム中は呼ばない。ロビーに戻ったあとは呼ぶ)が変わらず通ること
    - 完了の確認: `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`
    - _Requirements: 3.5、3.6、16.3、16.4、16.6、17.7、18.2〜18.7、14.16_
  - [x] 10.6 local-server と Lambda の統合テスト
    - 触るファイル: `apps/local-server/src/server.game.test.ts`、`backend/lambdas/src/handler.test.ts`
    - 2人で1つのゲームを最後まで遊び(モードは `enabledModes` で固定)、Stay の2人でロビーに戻り、もう一度 Start して遊ぶ。ゲーム中の参加は `game_in_progress`。一覧の `inGame`。`game_skip` が60秒前は何も返さず、60秒後に進むこと(手動の時計)
    - 完了の確認: `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`
    - _Requirements: 14.10、14.16_
  - [x] 10.7 画面: 自動スキップ、参加の拒否と一覧の表示、結果の画面の Stay と Leave
    - **画面の設計を先に出し、承認を得てから実装する**(`implementation-workflow.md`)
    - 触るファイル(予定): `apps/web/src/game/auto-skip.ts`(新規。予約と再送)、`components/game-panel.tsx`(Skip ボタンは、あきらめたときだけ。`finished` の帯)、`room-screen.tsx`、`room-list` の部品、`state/app-state.ts`(`game_state` が `finished` から `lobby` に変わったときの手元の掃除、`game_in_progress` のエラー)、`labels.ts`、`styles/*.css`、テスト
    - テスト: Property 29(偽の時計)、参加を断られた表示、一覧の "In game"、Stay と Leave、`Waiting for others`
    - _Requirements: 10.1、10.9、16.1、16.2、16.5、16.7、17.2、17.7、18.1、18.5、18.8、14.16_
  - [x] 10.8 文書: `docs/judges.md`
    - 触るファイル: `docs/judges.md`(英語)
    - 60 秒で自動で進むこと(ボタンなし)、ゲーム中は入れず一覧に "In game" と出ること、ゲームのあとの Stay と Leave、部屋は作ってから約3時間で消えること
    - 完了の確認: `npm.cmd run lint`(Prettier)
    - _Requirements: 15.8_
  - [ ] 10.9 チェックポイント(段階10)
    - ※ 結果: `npm.cmd run lint`、`typecheck`、`test`(1422 件が成功、51 件はスキップ)、`build` が通った。実際の画面での確認(2つのタブで、放置、ゲーム中の参加、Stay と Leave)と、実際の DynamoDB での契約テスト(opt-in)は、所有者が行う。まだ確認されていないので、10.9 は [x] にしない
    - `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`、`npm.cmd run build` がルートで通ること。実際の画面での確認(2つのタブで、放置、ゲーム中の参加、Stay と Leave)は、所有者が行う
- [ ] 11. 【段階11】プレイテスト 4: 結果の画面、AI 司会者の廃止、しりとりで文字を打たせない、60 秒、描きかけの絵、残り時間
  - 背景: みんなで遊んで、(1)結果の画面の要約が固定で中身が狭い、(2)AI のコメントを待ってしまい人どうしで話さない、(3)しりとりの終わりに文字を打つ時間で話が止まる、(4)45 秒では描き終わらない、(5)時間切れで描きかけのコマが空になる、(6)残り時間が見えない、の6つを直す。requirements と design は、先に直した(別のコミット。要件 7.8、7.15、8、10.1、10.9、11、12、13.14、14.9、14.17、15、16.8、18.1、19、20。判断 40〜45。Property 32〜35)
  - [x] 11.1 規則(core): しりとりは、描く部分が終わったらすぐ `finished`
    - 触るファイル: `packages/core/src/game/picture-chain.ts`(`toNaming` を `finish` に、`nextNaming`、`pictureChainComment`、`chainNamer` を消す)、`types.ts`(`step` は `drawing | reading`、`intents` を消す)、`migrate.ts`(保存の `naming` を `finished` に。古い形は Intent の代わりの言葉を入れない)、`index.ts`(`picture_chain` の `comment` は `wrong_phase`)、`view.ts`(`intent` は常に `null`、`naming` の `actors` を消す)、`game-service.ts`(`comment` は `whats_this` だけ)、テスト(`picture-chain.test.ts`、`view.test.ts`、`game-service.chain.test.ts`、`game-service.stay.test.ts` の `naming` の部分)
    - web の `apps/web/src/game/test-support.ts` の `chainView` が型で落ちるときは、最小限だけ直す(9.1 と同じ扱い。画面は 11.5 で直す)
    - 判断 42。消した場面のテストは、「`naming` に入らない」「`comment` が `wrong_phase`」「保存の `naming` が `finished` になる(`version` は同じ)」「`intent` が `null`」「パーサーが `naming` の View を読める」を確かめる形に置き換える
    - テスト: Property 32、Property 26(終わり方)、Property 20(2人で最後まで)、Property 28(Reading は `finished` まで見えない)
    - 完了の確認: `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`
    - _Requirements: 7.2、7.7、7.8、7.9、7.11、7.12、7.14、7.15、8.1、8.5、13.14、14.14、14.17_
  - [x] 11.2 60 秒(core とテスト)
    - 触るファイル: `packages/core/src/room-modes.ts`(`SKIP_AFTER_MS = 60_000`)、コードのコメントの「45 秒」、`45_000` や `44_999` を直に書いているテスト(core、local-server、Lambda、web)
    - テストは、できるだけ `SKIP_AFTER_MS` から計算する形にする(値を直に書かない)。境目(1 ms 前は断られ、ちょうどで受け付ける)は、全モード・全場面で確かめる
    - 判断 43
    - 完了の確認: `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`
    - _Requirements: 3.5、16.1〜16.6、14.17_
  - [x] 11.3 AI 司会者を止める(core)
    - 触るファイル: `packages/core/src/bot-service.ts`(`aiHost?: AiHost`。ないときは `askAiHost` が何もしない)、`bot-services.ts`(`createBotRoomServices` の `aiHost` を省略できる)、テスト(`bot-service.ai-host.test.ts`、`bot-service.test.ts`、`bot-service.secret.test.ts`、`bot-services.test.ts`、`bot-test-support.ts`)
    - 判断 41。`AiHost`、`MockAiHost`、`ai-host.ts` は消さない。司会者がコメントすることを確かめていたテストは、「`aiHost` を渡さないと、どの場面でも呼ばれず、`ai_comment` も `claimAiSlot` もない」と、「わざわざ渡したときだけ呼ばれる」に置き換える。審査員と読み取りの `claimAiSlot` は変わらないこと
    - テスト: Property 33(core の部分)、Property 12(秘密は出題者だけ。司会者の偽物は、渡さない形でも、渡す形でも)
    - 完了の確認: `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`
    - _Requirements: 11.1、11.6、12.6、19.1、19.4、19.6、14.5、14.9_
  - [x] 11.4 配線(Lambda と local-server)
    - 触るファイル: `backend/lambdas/src/handler.ts`(`HandlerDeps.aiHost` を省略できるようにして、渡さない)、`index.ts`(`selectAiHost` を呼ばない。Bedrock のクライアントは、審査員と読み取りのために残す)、`apps/local-server/src/server.ts`(`MockAiHost` を渡さない)、テスト(`handler.test.ts`、`index.test.ts`、`server.test.ts`、`server.game.test.ts`)
    - `select-ai-host.ts`、`bedrock-ai-host.ts` とそのテストは残す(呼ばれないだけ)。CDK、IAM、環境変数は変えない
    - テスト: Property 33(Lambda と local-server: 1台で絵を送っても `ai_comment` が届かない。ゲームの前後、ゲーム中、ゲームのない部屋)。審査員と読み取りは今までどおり動くこと
    - 完了の確認: `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`
    - _Requirements: 19.1、19.4、19.5、14.9_
  - [x] 11.5 画面: 結果の画面を1つのスクロールに、`finished` の下の画面、AI のコメントの廃止、しりとりの結果
    - **画面の設計を先に出し、承認を得てから実装する**(`implementation-workflow.md`)。11.5、11.6、11.7 の画面の設計は、まとめて1回で出して止まる
    - 触るファイル(予定): `apps/web/src/components/room-screen.tsx`(`room-screen__scroll`、`room-screen--finished`、`AiComment` を消す)、`result-layout.tsx`、`game-panel.tsx`(`finished` で `{pad}` を出さない、`naming` の分岐を消す)、`chain-result.tsx`(Intent の行を消す)、`game/role.ts`(`naming` の分岐)、`state/app-state.ts`(`comment` の状態を消し、`ai_comment` を無視)、`labels.ts`(`modes.picture_chain.rule` と使わない文言)、`components/ai-comment.tsx` とテストを消す、`styles/game.css`、`styles/room.css`、テスト
    - 判断 40、41、42
    - テスト: ヘッダーはスクロールの外、`ModeBanner` と結果はスクロールの中(`finished`)、`finished` の下の画面にキャンバスがない、AI のコメントがどこにも出ない、しりとりの結果に Intent の欄がない(Reading か「?」、`cat → tiger`、✓/✗ はある)
    - PC と、縦に持ったスマホで確かめる(所有者)
    - _Requirements: 7.11、10.1、10.2、10.9、18.1、19.2、14.17_
  - [x] 11.6 画面: 時間切れの前に描きかけの絵を送る
    - **画面の設計は 11.5 と一緒に出して、承認を得る**
    - 触るファイル(予定): `apps/web/src/game/auto-draft.ts`(新規。予約の時刻の純関数)、`components/canvas-pad.tsx`(`draftAt`、`draftKey`。Send ボタンと同じ手順)、`game-panel.tsx`(`drawer` のときだけ渡す)、`state/app-state.ts`(`send.auto`。自動で送った絵の失敗とタイムアウトは、文言を出さずに `idle` へ)、テスト
    - 判断 44。サーバーの規則は変えない。変える必要があると分かったら、理由を書いて止まる
    - テスト: Property 34(偽の時計で、描きかけがあれば `skipAvailableAt - 2 秒` に `drawing_submit` を1回、空なら送らない、`version` が変わったら取り消す、描く番でない人は送らない、`theme_contest` のまだ出していない人それぞれ、断られても文言を出さない、ほかの人の自動スキップは今までどおり)
    - _Requirements: 16.8、20.1〜20.6、14.17_
  - [x] 11.7 画面: 残り時間
    - **画面の設計は 11.5 と一緒に出して、承認を得る**
    - 触るファイル(予定): `apps/web/src/game/countdown.ts`(新規。`secondsLeft`、`formatCountdown`、`isCountdownWarning`)、`components/countdown.tsx`(新規)、`game-panel.tsx`(役割ごとの帯に出す)、`styles/room.css`(`countdown--warn`。点滅しない)、テスト
    - 判断 45。サーバーは変えない
    - テスト: Property 35(切り上げ、0 で止まる、`m:ss`、10 秒以下で印、`skipAvailableAt` がないときは出ない)、役割ごとの帯に出ること(描く人、答える人、投票する人、待つ人、Spectator)
    - _Requirements: 20.7〜20.9、14.17_
  - [x] 11.8 文書と steering
    - 触るファイル: `README.md`、`docs/judges.md`(AI comments の節と「1台で AI コメントを試せる」の記述、`picture_chain` の説明、60 秒、描きかけの絵と残り時間、結果の画面)、`docs/deploy.md`(AI の役割は2つ。キルスイッチの説明)、`docs/how-we-used-kiro.md`(プレイテスト 4 の行と数字)、`.kiro/steering/product.md`(文字入力の例外は `whats_this` の答えだけ。審査員の試し方。体験の流れ)、`.kiro/steering/tech.md`(AI の表から司会者を外す)
    - 数字は、コマンドで数え直し、報告にコマンドを書く
    - 完了の確認: `npm.cmd run lint`(Prettier)
    - _Requirements: 15.1、15.3、15.5、15.7、15.9_
  - [ ] 11.9 チェックポイント(段階11)
    - ※ 結果: `npm.cmd run lint`、`typecheck`、`test`(1446 件が成功、51 件はスキップ。127 ファイル)、`build` が通った。実際の画面での確認(PC と縦のスマホで結果の画面、2つのタブで描きかけの絵、残り時間、AI のコメントが出ないこと、しりとりが直接結果になること)は、所有者が行う。まだ確認されていないので、11.9 は [x] にしない
    - `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`、`npm.cmd run build` がルートで通ること。実際の画面での確認(PC と縦のスマホで結果の画面、2つのタブで描きかけの絵が時間切れで送られること、残り時間、AI のコメントが出ないこと、しりとりが終わりで直接結果になること)は、所有者が行う。確認されるまで [x] にしない

- [ ] 12. 【段階12】Story の描く人の帯、入口の並び、誰もいなくなった部屋をすぐ消す
  - 背景: プレイテスト 4 のあとの確認で、(1)`story` の描く人の帯が4行(94px)になり、キャンバスが 177px 四方まで小さくなった(ブラウザの高さ 735px)、(2)入口の画面で、部屋が多いと `Join with room code` のテンキーが下のほうに開く、(3)最後の人が出た部屋が、約3時間、一覧に 0 人で出続ける、の3つを直す。requirements と design は、先に直した(別のコミット。room-modes の要件 4.3、20.7、判断 45 への追記、判断 46、47。local-prototype の要件 7.10、Property 11 の (d) と (g)、design 8.5 と `RoomStore`。aws-deploy の design 1.3、1.4)
  - [x] 12.1 画面: `story` の描く人の帯を1行に
    - 画面の設計は承認済み(`Your turn`、`1/4 Beginning`、Skip、残り時間を1行に。お題は出さない。狭いときはコマの文字だけ縮む)
    - 触るファイル: `apps/web/src/components/game-panel.tsx`(story 専用の分岐をやめ、描く人の分岐にまとめる)、`labels.ts`(`panelCount` を足し、使われなくなる `panelTitle` を消す)、`styles/game.css`(`.turn-bar--story` の縦積みを消す)、`styles/room.css`、テスト(`game-panel.test.tsx`、`countdown.test.tsx`)
    - 判断 45(段階 12 の追記)。待つ人と観戦の人の `status-panel--story` は変えない
    - テスト: 描く人の帯に `1/4 Beginning` が出て、`Story:` が出ないこと。待つ人と観戦の人には、今までどおり `Story:` が出ること。残り時間が帯の右端にあること
    - _Requirements: 4.3、20.7_
  - [x] 12.2 画面: 入口の画面で、`Join with room code` とテンキーを一覧より上に
    - 画面の設計は承認済み
    - 触るファイル: `apps/web/src/components/entry-screen.tsx`、テスト(`entry-screen` のテスト)
    - 判断 46。位置なし(`unavailable`)の並びと、`Create a new room` の位置(一覧の最後)は変えない
    - テスト: 位置ありと取得中で、`Join with room code` のボタン(と開いたテンキー)が一覧より前にあること。位置なしの並びが変わらないこと
    - _Requirements: local-prototype 5.5、5.6_
  - [x] 12.3 店: `RoomStore.deleteRoomIfEmpty`(メモリーと DynamoDB)
    - 触るファイル: `packages/core/src/room-store.ts`、`memory-room-store.ts`、`testing/room-store-contract.ts`、`backend/lambdas/src/dynamo-keys.ts`(条件と式を作る純関数)、`dynamodb-room-store.ts`、テスト(`dynamo-keys.test.ts`、`dynamodb-room-store` のテスト)
    - 型の都合で、2つの店を同じコミットにする
    - 判断 47、aws-deploy の design 1.3
    - テスト: 契約テスト(0人の部屋は消え、絵・番号・一覧から消え、番号を再利用できる。人がいる部屋とない部屋では `null` で何も変えない。参加・退出・削除の操作の列で、人がいる部屋が消えない(fast-check))。DynamoDB の式と、トランザクションの取り消し(①の条件失敗は `null`、競合は再試行)
    - _Requirements: local-prototype 7.10_
  - [x] 12.4 規則: 最後の人が出たら、部屋を消して一覧に知らせる
    - 触るファイル: `packages/core/src/room-service.ts`(`leaveRoom`)、テスト(`room-service` のテスト、Property 11)
    - 判断 47。消せたら `games.onLeft` を呼ばない。どちらでも `notifyChanged`。期限切れの掃除は変えない
    - テスト: 最後の人の Leave と切断で部屋が消え、近くの人の一覧から消えること。消したあと番号で入ると `room_not_found`。人が残っていれば消えないこと。Property 11 の (d) と (g)
    - _Requirements: local-prototype 7.10_
  - [x] 12.5 文書
    - 触るファイル: `README.md` と `docs/judges.md`(部屋の寿命。最後の人が出るとすぐ消え、遅くとも約3時間で消える)、`docs/how-we-used-kiro.md`(プレイテスト 4 の行の「Branch `room-modes/playtest-4`」を「PR #68」に。数字を PR #68 の後の `main` に合わせて数え直す。スペックの表)
    - 数字は、コマンドで数え直し、報告にコマンドを書く
    - 完了の確認: `npm.cmd run lint`(Prettier)
    - _Requirements: 15.1、15.3_
  - [ ] 12.6 チェックポイント(段階12)
    - ※ 結果: `npm.cmd run lint`、`typecheck`、`test`(1474 件が成功、58 件はスキップ。129 ファイル)、`build` が通った。スマホでの確認(`story` のキャンバスの大きさ、入口の並び、全員が出た部屋が一覧から消えること)と、実際の DynamoDB での確認(契約テストの opt-in と、公開 URL での部屋の削除)は、所有者が行う。まだ確認されていないので、12.6 は [x] にしない
    - `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`、`npm.cmd run build` がルートで通ること。スマホでの確認(`story` のキャンバスの大きさ、入口の並び、全員が出た部屋が一覧から消えること)と、実際の DynamoDB での確認(契約テストの opt-in と、公開 URL での部屋の削除)は、所有者が行う。確認されるまで [x] にしない
- [ ] 13. 【段階13】待つ人の画面(What's this? のプレイテスト)
  - 背景: 遊んだ人の意見で、(1)ほかの人の答えを待つ間、スクロールできなかった(拡大表示の中の答えの一覧が、`.enlarged` の `pointer-events: none` を受け継いでいた)、(2)ほかの人が描いている間、下の画面の Waiting の表示が半分を占め、上の画面の前のラウンドの答えと一覧が見にくかった、の2つを直す。requirements と design は、先に直した(別のコミット。要件 10.10、10.11、14.18。判断 48。Property 36)
  - [x] 13.1 規則(web): `screenLayout(game, role)`
    - 触るファイル: `apps/web/src/game/screen-layout.ts`(新規)、テスト
    - 判断 48。`normal` / `voting` / `waiting` / `finished`
    - テスト: Property 36(fast-check)、モード・場面・役割ごとの表
    - _Requirements: 10.10、14.18_
  - [x] 13.2 画面: 待つ人の画面(`room-screen--waiting` と1つのスクロール)
    - 画面の設計は承認済み
    - 触るファイル: `apps/web/src/components/room-screen.tsx`(`screenLayout` を使う)、`styles/room.css`(`--waiting` の行の高さ、`status-panel` の左右の余白、スクロールの中の盤面)、`styles/game.css`(スクロールの中の `room-screen__answers`)、テスト
    - 判断 48。答える人、描く人、投票する人、結果の画面は変えない
    - テスト: 各モードの待つ人と Spectator で `room-screen--waiting` が付き、ヘッダーがスクロールの外、バナー・reveal・答えの一覧・盤面がスクロールの中、下の帯に残り時間があること。描く人・答える人・投票する人では付かないこと。CSS の静的な確認
    - _Requirements: 10.10、20.7、14.18_
  - [x] 13.3 画面: 拡大表示の中の答えの一覧をスクロールできるようにする
    - 触るファイル: `apps/web/src/styles/game.css`(`.enlarged__footer`)、テスト
    - 判断 48。絵と背景は、今までどおりタッチを受けない
    - テスト: CSS の静的な確認(`.enlarged__footer` に `pointer-events: auto`、`.enlarged` は `none` のまま)
    - _Requirements: 10.11、14.18_
  - [x] 13.4 文書
    - 触るファイル: `docs/judges.md`(What's this? の説明に、待つ間は上の画面が1つのスクロールになることを1文)、`docs/how-we-used-kiro.md`(段階 13 の行を別に足す。Dec 3、PR #70。数字を PR #69 の後の `main` に合わせて数え直す。スペックの表)
    - 数字は、コマンドで数え直し、報告にコマンドを書く
    - 完了の確認: `npm.cmd run lint`(Prettier)
    - _Requirements: 15.1、15.3_
  - [ ] 13.5 チェックポイント(段階13)
    - ※ 結果: `npm.cmd run lint`、`typecheck`、`test`(1491 件が成功、58 件はスキップ。132 ファイル)、`build` が通った。PC と縦のスマホでの確認は、所有者が行う。まだ確認されていないので、13.5 は [x] にしない
    - `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`、`npm.cmd run build` がルートで通ること。PC と縦のスマホでの確認(What's this? の3つのタブで、答える人が拡大表示の中の一覧を指とホイールでスクロールできること、描いた人が一覧と盤面を1つのスクロールで見られること、次のラウンドの描く場面で待つ人に前のラウンドの一覧が見やすく出ること。`story` と `picture_chain`(`reading` も)の待つ人と Spectator で下の画面が帯の高さになること。残り時間が帯の中で重ならないこと。自分の番でキャンバスが元の大きさで戻り、描きかけの絵の自動送信が動くこと。流れる答えが今までどおり流れること)は、所有者が行う。確認されるまで [x] にしない
## Notes
- 各タスクは、1つ終えるごとに、チェックが通ってコミットできる大きさにしてある。コミットの手順は `.kiro/steering/git.md` に従う(チェックが通ったら、先に `tasks.md` でそのタスクを完了にして、変更を指定したファイルだけ `git add` してコミット。1行目は英語で `Task <番号>: <要約>`)
- 画面のタスクでは、設計書を先に出して承認をもらってから実装する(`implementation-workflow.md`)。サーバー側のタスクも、同じ
- モードは `game`(`GameData`)の中に持つ。段階1で足した `Room.roomMode` と DynamoDB の `roomMode` 属性は、タスク 2.0 で廃止する(書かない。読んでも無視する)
- タスク番号は、削除したタスク(段階3〜5のボットの部分。4.5、5.4)の分が空いている。番号は変えない
- 範囲外: 部屋の目的の変更、複数ラウンド制、AI による判定、常駐のタイマー、「ん」で終わると負けなどの細かい規則、部屋の一覧へのモードの表示

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["0.1", "0.2", "1.1", "1.7"] },
    { "id": 1, "tasks": ["1.2", "1.3"] },
    { "id": 2, "tasks": ["1.4", "1.6"] },
    { "id": 3, "tasks": ["1.5"] },
    { "id": 4, "tasks": ["1.8"] },
    { "id": 5, "tasks": ["2.0"] },
    { "id": 6, "tasks": ["2.1"] },
    { "id": 7, "tasks": ["2.2"] },
    { "id": 8, "tasks": ["2.3", "2.4", "2.6"] },
    { "id": 9, "tasks": ["2.5"] },
    { "id": 10, "tasks": ["2.7"] },
    { "id": 11, "tasks": ["3.1", "4.1", "5.1"] },
    { "id": 12, "tasks": ["3.2", "3.3", "4.2", "4.3"] },
    { "id": 13, "tasks": ["3.4", "4.4", "5.2"] },
    { "id": 14, "tasks": ["4.6", "4.7", "5.3"] },
    { "id": 15, "tasks": ["4.8", "5.5"] },
    { "id": 16, "tasks": ["5.6", "6.1", "6.2"] },
    { "id": 17, "tasks": ["6.3", "6.4"] },
    { "id": 18, "tasks": ["6.5"] },
    { "id": 19, "tasks": ["5.7"] },
    { "id": 20, "tasks": ["5.8", "5.9"] },
    { "id": 21, "tasks": ["5.10"] },
    { "id": 22, "tasks": ["7.1", "7.2", "7.3", "7.4"] },
    { "id": 23, "tasks": ["7.5", "7.6"] },
    { "id": 24, "tasks": ["7.7"] },
    { "id": 25, "tasks": ["8.1", "8.2", "8.3"] },
    { "id": 26, "tasks": ["8.4", "8.5"] },
    { "id": 27, "tasks": ["8.6"] },
    { "id": 28, "tasks": ["9.1", "9.2"] },
    { "id": 29, "tasks": ["9.3", "9.4"] },
    { "id": 30, "tasks": ["9.5", "9.6"] },
    { "id": 31, "tasks": ["9.7"] },
    { "id": 32, "tasks": ["9.8"] },
    { "id": 33, "tasks": ["10.1"] },
    { "id": 34, "tasks": ["10.2", "10.3", "10.4"] },
    { "id": 35, "tasks": ["10.5"] },
    { "id": 36, "tasks": ["10.6", "10.7"] },
    { "id": 37, "tasks": ["10.8"] },
    { "id": 38, "tasks": ["10.9"] },
    { "id": 39, "tasks": ["11.1", "11.2", "11.3"] },
    { "id": 40, "tasks": ["11.4"] },
    { "id": 41, "tasks": ["11.5", "11.6", "11.7"] },
    { "id": 42, "tasks": ["11.8"] },
    { "id": 43, "tasks": ["11.9"] },
    { "id": 44, "tasks": ["12.1", "12.2", "12.3"] },
    { "id": 45, "tasks": ["12.4"] },
    { "id": 46, "tasks": ["12.5"] },
    { "id": 47, "tasks": ["12.6"] },
    { "id": 48, "tasks": ["13.1"] },
    { "id": 49, "tasks": ["13.2", "13.3"] },
    { "id": 50, "tasks": ["13.4"] },
    { "id": 51, "tasks": ["13.5"] }
  ]
}
```

上のグラフは、タスク同士の依存を表す。段階をまたぐ依存は、**前の段階の PR がマージされてから、次の段階に入る**(同じファイルを触るため)。段階3〜5の内部のタスクは、段階2が終わったあとなら、波の番号どおりに進められる。6.3 は人の作業で、いつ終わるか分からないので、波の番号は目安である。
