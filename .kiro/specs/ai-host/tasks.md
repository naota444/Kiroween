# Implementation Plan: ai-host

## Overview


> **プレイテスト 4 の変更(room-modes の要件 19)**: AI 司会者のコメントを、どの場面でも止めた。local-server と Lambda は `BotService` に `aiHost` を渡さず、AI 司会者は呼ばれない(`ai_comment` を送らない、Ai_Slot も取らない)。画面もコメントを出さない。遊んでみて、AI の一言を待ってしまい、人どうしで話さなかったため。この Spec の要件 3、4(部屋ごとの間隔)、9 と、`AiHost`、`MockAiHost`、`BedrockAiHost` のコードとテストは、記録として残す(消さない)。1日の上限(要件 8)は、room-modes の AI 審査員と AI_Reader が使う。

審査員が1人・1台でも試せるように、ボット参加者と AI 司会者(Amazon Bedrock `amazon.nova-lite-v1:0`)を足す。新しく書くのは、`packages/core` のボットの判断ロジック(`BotService`、`createBotRoomServices`、`guardBotPorts`)、AI 呼び出しの制限(`claimAiSlot`、`ai-limits`、`isAcceptableForAi`)、`AiHost` の interface と `MockAiHost`、`BedrockAiHost`(`backend/lambdas`)、事前の絵のサブパス `@doodle-nearby/core/bot-drawings`、`local-server` と Lambda ハンドラーの薄い変更、CDK の IAM・環境変数・バンドルの変更である。`RoomService`、既存のメッセージ型、`RoomStore` の既存メソッドの意味は変えない。`ai_comment` は既存のメッセージをそのまま使う。

CI(lint / typecheck / test / synth)は、各タスクの終わりに通る状態を保つ。Windows では `npm` を `npm.cmd` で呼ぶ。

### 前提

- **今すぐ始められる(core)**: グループ 1〜4(`BotService`、`AiHost`、`claimAiSlot`、`guardBotPorts`、`@doodle-nearby/core/bot-drawings` の生成の仕組み)。aws-deploy の未完了のタスクに依存しない。
  - `claimAiSlot` を `RoomStore` に足すと、`DynamoDbRoomStore`(aws-deploy のタスク 3 で実装済み)が typecheck で落ちる。そのため、タスク 2.1 で interface、`MemoryRoomStore`、`DynamoDbRoomStore` を**同じタスク・同じコミット**で更新する。
- **Lambda の部分(グループ 7)は、aws-deploy のタスク 4(ハンドラー。4.1〜4.4)が終わった後に行う。** `handler.ts`、`index.ts`、`ports.ts` がまだ `main` にないため。4.5(任意)は待たなくてよい。
- **CDK の部分(グループ 8)は、aws-deploy のタスク 5(5.1〜5.5)が終わった後に行う。** `api-stack.ts` と CDK のテストがまだないため。8.3 は、さらに aws-deploy のタスク 6.2(`docs/deploy.md`)が終わっていること。
- **手描きの絵(8 枚以上)はチームが描く。** グループ 5 に「人の作業」として分けた。5.1 が終わるまで、5.2、6.1、7.3、9.1、10.2 は進められない。5.1 は最初に依頼する。それ以外のタスクは絵を待たずに進められる(`BotService` のテストはテスト用の絵を渡す)。
- AWS のリソースを作る・消すタスク、Bedrock を実際に呼ぶタスク、デプロイ(2.2、10.1、10.2)は、所有者の認証情報を使うので、**実行の前に所有者に確認する**。操作は ap-southeast-2 だけで行う。
- `git push` と pull request の作成は行わない(指示があったときだけ)。Spec(requirements.md、design.md、tasks.md)を直したときは、その修正だけで別のコミットにする。

### aws-deploy の要件 12 の受け持ち(二重にしないための取り決め)

aws-deploy の要件 12(IAM、環境変数、日次カウンターの項目、バンドル、CDK のテスト、`docs/deploy.md`)は、**インフラの受け入れ条件を aws-deploy の要件が定義し、実装はこの tasks.md のグループ 8 が行う。** 理由: aws-deploy の tasks.md は Bedrock を含まず(aws-deploy 側で、この変更のためにタスクを足さない)、`api-stack.ts` が作られた後で一度に足したほうが、ファイルの競合と食い違いが起きない。

| 要件 12 の項目 | 実装するタスク | 補足 |
|---|---|---|
| 12.1 IAM(`bedrock:InvokeModel` を1つのモデルの ARN だけに) | 8.1(`api-stack.ts`) | aws-deploy の 5.2 では入れない |
| 12.2 環境変数 `AI_MODE`、`AI_MODEL_ID`、`AI_DAILY_CAP` | 8.1(`constants.ts` と `api-stack.ts`) | 読むのは 7.3 のハンドラー |
| 12.3 日次カウンターの項目、`lastAiCallAt`、`TransactWriteItems` の権限 | コードは 2.1(`DynamoDbRoomStore.claimAiSlot`)。権限の確認は 8.2 | テーブルの定義(キー、TTL、GSI)は変えない。`grantReadWriteData` で足りるので IAM の追加はない |
| 12.4 バンドル(`@doodle-nearby/core/bot-drawings` の alias、`@aws-sdk/*` は external のまま) | 8.1 | `synth` で解決を確認する |
| 12.5 タイムアウト 15 秒以内 | 変更なし(aws-deploy の 5.2 の値を確認するだけ。8.1) | |
| 12.6 CDK のテスト | 8.2(新規ファイル `infra/lib/api-stack.ai-host.test.ts`) | aws-deploy の 5.4 のテストファイルは変えない |
| 12.7 `docs/deploy.md` の AI を止める手順 | 8.3 | aws-deploy の 6.2 が作ったファイルに追記する |
| 要件 7.3(使えるサービスに Bedrock を加える)と「範囲外」の書き換え | 済み(Spec の修正として別コミットで反映済み) | このタスクでは何もしない |

aws-deploy の 5.4 は、要件 10.2 の「12.6 の確認」を指している。5.4 を実行する人は、**12.6 の確認を 5.4 では実装せず、この tasks.md の 8.2 に任せる**。すでに 5.2 / 5.4 のどちらかに Bedrock が入っていた場合は、8.1 / 8.2 では重複して足さず、確認だけを行う。

### 必須のテスト

| # | 必須のテスト | タスク | 満たす要件 |
|---|---|---|---|
| ① | `claimAiSlot` の契約ケース(`MemoryRoomStore`、`DynamoDbRoomStore`。実際の DynamoDB は opt-in) | 2.1、2.2 | 4.2〜4.4、7.2、8.1、8.3、8.5 |
| ② | `BotService` の例示テスト(参加、再参加なし、満員、退出、絵の返信、日次上限、画像の事前検査) | 3.1、3.2 | 1.1〜1.8、2.1〜2.6、4.5〜4.8、7.1、8.4 |
| ③ | ボット宛の送信の遮断(Property 10。プロパティテスト) | 3.3 | 1.9、7.6 |
| ④ | `BedrockAiHost` のフェイククライアントのテスト、`AI_MODE` の選択 | 7.1、7.2 | 3.x、5.x、6.x、7.3、7.4 |
| ⑤ | ハンドラーの回帰と、ボットを含む例示テスト | 7.3 | 1.9、8.7 |
| ⑥ | CDK のアサーション(aws-deploy の要件 12.6) | 8.2 | 5.9 |
| ⑦ | 事前の絵のデータと、リポジトリ全体の境界の検査 | 5.2、9.1 | 2.7〜2.9、7.3、7.7 |
| ⑧ | 実環境での確認(手動。実行前に確認する) | 10.2 | 1.1、2.1、3.1、3.2、4.1、6.4 |
| ⑨ | `claimAiSlot` のプロパティテスト(Property 5、8、9。各100回以上) | 2.3 | 4.1〜4.3、7.5、8.1、8.3 |

必須のテスト以外はすべて任意(`*`)にする。任意にするのは、プロパティテスト(Property 1〜4、6、7、11、12。必須なのは Property 5、8、9、10)、実際の Bedrock の単発確認(10.1)、AI を止める操作の確認(10.3)、審査員向けの説明の追記(8.4)である。要件 7.5(Property 5、8、9を100回以上)は SHALL なので、2.3 を必須にした。

## Tasks

- [x] 1. 【今すぐ・core】AI の制限と純関数、`AiHost`、ボット宛の遮断
  - [x] 1.1 `ai-limits`、`png-guard`、`bot-ports` を作る
    - 触るファイル(新規): `packages/core/src/ai-limits.ts`、`packages/core/src/png-guard.ts`、`packages/core/src/bot-ports.ts`、それぞれの `*.test.ts`。`packages/core/src/index.ts`(export の追加)、`packages/core/src/index.test.ts`(既存。export の一覧の確認がある場合は直す)
    - `ai-limits.ts`: `AI_CALL_WINDOW_MS`(20,000)、`AI_DAILY_CAP_DEFAULT`(2,000)、`AI_DAILY_CAP_MAX`(100,000)、`parseAiDailyCap(raw)`(`/^\d+$/` に一致し、0 以上 100,000 以下の整数ならその値、それ以外は既定値)、`utcDayKey(now)`(`new Date(now).toISOString().slice(0, 10)`)
    - `png-guard.ts`: `isAcceptableForAi(imageData)`(先頭 32 文字を `atob` で復号し、PNG の署名、`IHDR`、幅と高さが 1 以上 `MAX_IMAGE_SIDE_PX` 以下のときだけ真。復号に失敗、または短い場合は偽。例外を投げない)
    - `bot-ports.ts`: `BOT_CONNECTION_PREFIX`(`bot:`)、`botConnectionId(roomId)`、`isBotConnectionId(id)`、`guardBotPorts(ports)`(`bot:` 宛の `send` を捨て、`roomsChanged` はそのまま渡す。二重に包んでも同じ)
    - 例示テスト: `parseAiDailyCap`(`undefined`、空、`'-1'`、`'1.5'`、`'100001'`、`'0'`、`'100000'`)、`utcDayKey`(前日の最後のミリ秒と翌日の 00:00:00.000)、`isAcceptableForAi`(PNG でない、署名だけで短い、512 と 513、幅または高さが 0)、`guardBotPorts`(`bot:` 宛は渡らない、通常の宛先は渡る、`roomsChanged` は渡る、二重に包んでも1回だけ)
    - `packages/core` に AWS SDK を足さない。`bot-drawings` を import しない
    - 完了の確認: `npm.cmd test`、`npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd run build`
    - _Requirements: 1.9, 4.1, 4.8, 8.2, 8.3_

  - [x] 1.2 `AiHost` の interface、`MockAiHost`、`pickBotDrawing` を作る
    - 触るファイル(新規): `packages/core/src/ai-host.ts`、`packages/core/src/bot-drawing-picker.ts`、それぞれの `*.test.ts`。`packages/core/src/index.ts`(export の追加)
    - `ai-host.ts`: `AiHostInput`、`AiHostSubject`、`AiHostResult`(`ok: false` は例外を投げずに失敗を表す)、`AiHost` interface、`MockAiHost`(`roomId` の文字コード合計で固定の英語のコメントを選ぶ。ネットワークを呼ばない。`subject` は `'other'`)。コメントは `MAX_AI_TEXT_LENGTH`(40)以下
    - `bot-drawing-picker.ts`: `BotDrawingAsset`、`pickBotDrawing(subject, prepared, random)`(主題が一致する絵があればその中から、なければ(`null` を含む)全体から選ぶ)。データは含めない
    - 例示テスト: `MockAiHost` が同じ入力で同じ結果を返す、コメントが 40 文字以下、`pickBotDrawing` の一致あり / なし / `null` / `random` が 0 と 1 に近い値のとき範囲内
    - 完了の確認: `npm.cmd test`、`npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd run build`
    - _Requirements: 2.2, 2.3, 3.3, 3.5, 3.7, 5.1_

  - [ ]* 1.3 純関数のプロパティテストを書く
    - 触るファイル: `packages/core/src/ai-limits.test.ts`、`packages/core/src/png-guard.test.ts`、`packages/core/src/bot-drawing-picker.test.ts`、`packages/core/src/ai-host.test.ts`(追記)
    - **Property 4: ボットの絵の選択**(一致する絵があればその中から、なければ全体から。返る絵は常に候補に含まれる)
    - **Property 6: コメントの長さと内容**(`MockAiHost` の結果が 40 文字以下で、`roomId` と識別の値を含まない)
    - **Property 11: AI に送る画像の事前検査**(`isAcceptableForAi` が真になるのは、署名と `IHDR` が正しく、幅と高さが 1〜512 のときだけ)
    - **Property 12: `AI_DAILY_CAP` の解釈**(任意の文字列で範囲内の整数、0〜100,000 の整数で往復)
    - 各100ケース以上。`Feature: ai-host, Property N: …` のコメントを付ける
    - **Validates: Requirements 2.2, 2.3, 3.3, 3.5, 4.8, 8.2, 8.4**
    - 完了の確認: `npm.cmd test`、`npm.cmd run lint`、`npm.cmd run typecheck`

- [x] 2. 【今すぐ・core と保存】`claimAiSlot`(部屋ごとの間隔と1日の上限を1つの原子的な操作で確保)
  - [x] 2.1 `RoomStore` に `claimAiSlot` を足し、`MemoryRoomStore`、`DynamoDbRoomStore`、契約テストを同時に更新する(必須①)
    - 前提: タスク 1.1(`utcDayKey`)。`DynamoDbRoomStore`(aws-deploy のタスク 3)は `main` に入っている。**interface を足すと `DynamoDbRoomStore` の typecheck が落ちるため、同じタスク・同じコミットで直す**
    - 触るファイル: `packages/core/src/room-store.ts`(`AiSlotLimits`、`AiSlotResult`、`claimAiSlot` を追記。既存メソッドは変えない)、`packages/core/src/memory-room-store.ts`、`packages/core/src/testing/room-store-contract.ts`、`backend/lambdas/src/dynamo-keys.ts`(日次カウンターのキーと `ttl` の純関数)、`backend/lambdas/src/dynamo-keys.test.ts`、`backend/lambdas/src/dynamodb-room-store.ts`、`backend/lambdas/src/dynamodb-room-store.claim-ai-slot.test.ts`(新規。スタブのクライアントを使い、AWS を呼ばない)、`packages/core/src/index.ts`(型の export)
    - 契約: 部屋が存在し、`lastAiCallAt` が未設定または `now - lastAiCallAt >= windowMs` で、かつ `now` の UTC 日のカウンターが `dailyCap` 未満のときだけ、両方を更新して `ok: true`。どちらかを満たさなければ何も更新しない。`reason` の優先順は `room_not_found` > `room_window` > `daily_cap`。`contention` は DynamoDB の競合で再試行しても確保できなかったとき
    - `MemoryRoomStore`: `await` を挟まず同期的に判定して更新する。古い日のカウンター(2日以上前)は削除してメモリを抑える
    - `DynamoDbRoomStore`: 1回の `TransactWriteItems`。部屋の項目(`ROOM#<roomId>` / `META`)の `lastAiCallAt` の条件付き更新と、日次カウンター項目(`AICAP#<YYYY-MM-DD>` / `COUNT`。`count` と `ttl` = その UTC 日の終わり + 48 時間)の条件付き更新。両方で `ReturnValuesOnConditionCheckFailure: ALL_OLD`。`CancellationReasons` の順(部屋、カウンター)から理由を決める(部屋が失敗で `Item` なし → `room_not_found`、`Item` あり → `room_window`、カウンターだけが失敗 → `daily_cap`)。`TransactionConflict` は 10〜50ms のランダムな待ちで最大 2 回再試行し、それでも確保できなければ `contention`。それ以外の例外は投げ直す(`BotService` が捕まえる)。IP、緯度経度、部屋の識別子以外をカウンターに入れない
    - 契約テストのケース(`runRoomStoreContract` に追記。時刻はすべて引数で与える): ① 新しい部屋で `ok: true` ② 直後は `room_window` ③ `now + windowMs - 1` は `room_window`、`now + windowMs` は `ok: true` ④ 存在しない部屋は `room_not_found` ⑤ `dailyCap: 2` で3つの部屋、同じ日は 1つ目と 2つ目が `ok: true`、3つ目が `daily_cap` ⑥ UTC 日の境界(前日の最後のミリ秒で上限でも、翌日の 00:00:00.000 では `ok: true`) ⑦ 日次上限による拒否が部屋の間隔を消費しない ⑧ 部屋の間隔による拒否が日次カウンターを消費しない ⑨ `dailyCap: 0` は常に `daily_cap`。部屋の間隔も消費しない ⑩ 両方が失敗するときの `reason` は `room_window` ⑪ 同じ部屋への N 個の同時の呼び出しで `ok: true` はちょうど1つ。M 個の別の部屋への同時の呼び出しで `ok: true` は `min(M, dailyCap)` 以下
    - **注意(⑪と DynamoDB)**: 実際の DynamoDB では、同じカウンター項目への同時のトランザクションが `TransactionConflict` になり、`contention` が混ざって `ok: true` が `min(M, dailyCap)` に届かない場合がある。「ちょうど」を満たせない場合は、契約テストを「`min(M, dailyCap)` 以下で、残りは `contention`」に緩め、design の契約テストの記述を直す(Spec の修正として別コミット)。上限を超えないことは緩めない
    - スタブのテストで確認する点: 理由の振り分け(上の3通り)、`TransactionConflict` の再試行回数(最大 2 回)と `contention`、`ttl` の値、2つの項目の更新が1回の `TransactWriteItems` に入っていること
    - `MemoryRoomStore` の契約テストが通る。`DynamoDbRoomStore` の契約テストは opt-in(`RUN_AWS_INTEGRATION` なしではスキップ)のまま、実行は 2.2
    - 完了の確認: `npm.cmd test`、`npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd run build`
    - _Requirements: 4.2, 4.3, 4.4, 7.2, 8.1, 8.3, 8.5, 8.6_

  - [x] 2.2 `claimAiSlot` の契約テストを実際の DynamoDB で実行する(所有者の認証情報。実行前に確認する)
    - 前提: タスク 2.1。aws-deploy のタスク 3.6 と同じ手順(一時テーブル `doodle-nearby-it-<ランダム>` を作って削除する)
    - `RUN_AWS_INTEGRATION=1` と `AWS_REGION=ap-southeast-2` で、ルートから `npx vitest run --project lambdas backend/lambdas/src/dynamodb-room-store.integration.test.ts` を実行する。実行の前後に `aws dynamodb list-tables` で `doodle-nearby-it-` のテーブルが残っていないことを確認する
    - 追加の確認: `TransactionConflict` が起きる同時の呼び出しで、拒否の理由が `contention` として返り、例外にならないこと。上の注意(⑪)の結果を、このタスクのコミットメッセージに書く
    - 失敗したケースは、`dynamodb-room-store.ts` の条件式と理由の振り分けを直して再実行する。**このタスクが通るまで、10.2(デプロイ)に進まない**
    - 触るファイル: 必要な場合だけ `backend/lambdas/src/dynamodb-room-store.ts`、`packages/core/src/testing/room-store-contract.ts`
    - 完了の確認: 統合テストが通り、一時テーブルが残っていない。通常の `npm.cmd test`(スキップされる)、`npm.cmd run lint`、`npm.cmd run typecheck`
    - _Requirements: 4.2, 4.4, 7.2, 8.1_

  - [x] 2.3 `claimAiSlot` のプロパティテストを書く(必須⑨)
    - 触るファイル: `packages/core/src/memory-room-store.test.ts`(追記)
    - **Property 5: 部屋ごとの AI 呼び出しの間隔(排他)**(同時の呼び出しを含め、`windowMs` の時間窓の中で `ok: true` は高々1回)
    - **Property 8: 1日の確保の回数は上限を超えない**(同じ UTC 日の `ok: true` の総数は上限以下。すべて別々の部屋への初回なら `min(呼び出し数, 上限)`。UTC 日が異なれば独立)
    - **Property 9: 拒否はどちらの枠も消費しない**(日次上限で拒否された後、翌日の最初のミリ秒に同じ部屋が `ok: true`。部屋の間隔で k 回拒否されても、その日にほかの部屋で確保できる回数は変わらない)
    - 各100ケース以上
    - **Validates: Requirements 4.1, 4.2, 4.3, 8.1, 8.3**
    - 完了の確認: `npm.cmd test`、`npm.cmd run lint`、`npm.cmd run typecheck`

- [x] 3. 【今すぐ・core】`BotService` とファクトリ
  - [x] 3.1 `BotService` の参加と退出を作る(必須②)
    - 前提: タスク 1.2、2.1
    - 触るファイル(新規): `packages/core/src/bot-service.ts`、`packages/core/src/bot-service.test.ts`。`packages/core/src/index.ts`(export の追加)
    - `BotService`(`roomService`、`store`、`ports`、`aiHost`、`preparedDrawings`(必須。既定値なし)、`aiLimits`、`random`、`clock`、`scheduleDelay`、`botDelayMs`、`log`)。`handleMessageWithBot(state, message)`、`handleDisconnectWithBot(state)`、`dispose()`。例外を投げない(内部の失敗は握りつぶして元の結果を返す)
    - ボットの `ConnectionState` は `roomId` から導出する(`{ connectionId: 'bot:<roomId>', geohash: null, roomId }`)。メモリに状態を持たない
    - 参加: `join` / `join_by_code` / `create_room` の後、`state.roomId` があり、部屋にボットがおらず、人が1人以上いるときだけ、ボットの `join_by_code` を同じ `RoomService` に投げる(識別の選び方、定員、`participant_joined` は `RoomService` に任せる。満員なら失敗して、他の参加者に影響しない)
    - 退出: `leave` と切断の後、部屋に人が0人でボットだけが残っていれば、ボットの `leave` を投げる
    - `roomService` を呼ぶ処理(`handleMessageWithBot`、`handleDisconnectWithBot`、後で足すボットの絵の送信)を、`BotService` の内部の1本の直列キューに通す
    - 例示テスト(`MemoryRoomStore` + 実物の `RoomService`、フェイク `AiHost`、注入した `scheduleDelay`): 最初の人の参加でボットが1体加わる、2人目の参加でもう加わらない、満員(人が `MAX_PARTICIPANTS`)ではボットが加わらない、ボットを含めて定員になる、最後の人が退出するとボットが退出する、ボットの識別が他の参加者と異なる、`participant_joined` が他の参加者に届く
    - 完了の確認: `npm.cmd test`、`npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd run build`
    - _Requirements: 1.1〜1.8, 7.1_

  - [x] 3.2 `BotService` の絵の返信と AI 司会者の呼び出しを作る(必須②)
    - 前提: タスク 3.1、1.1(`isAcceptableForAi`、`utcDayKey` を含む)
    - 触るファイル: `packages/core/src/bot-service.ts`、`packages/core/src/bot-service.test.ts`
    - 絵の受理の判定: `drawing_submit` で、`imageData` が non-null かつ `MAX_IMAGE_DATA_CHARS` 以下で、`store.getRoomById` の参加者に `state.connectionId` がいること(`listDrawings` は使わない)
    - 順序: `roomService.handleMessage` で絵を配る → `isAcceptableForAi` が偽なら `claimAiSlot` も `AiHost` も呼ばない → `claimAiSlot` が `ok: true` のときだけ `aiHost.comment` を呼ぶ → `ok: true` かつ `comment` が non-null なら、部屋の全参加者へ `ai_comment` を `ports.send` で送る(`unsafe: true` で `comment` が null なら何も送らない。`ok: false` なら何も送らない)。`claimAiSlot` の拒否(`room_window`、`room_not_found`、`contention`)と例外は、`AiHost` を呼ばない扱いにする。`daily_cap` のときは `log` に `{"type":"ai_daily_cap_reached","cap":<上限>}` を1行だけ出す(部屋の識別子、位置、画像を含めない)。絵の配布は `AiHost` を待たず、失敗しても変えない
    - ボットの絵: 部屋にボットがいるとき、`botDelayMs.min`〜`max` の乱数から、ここまでの経過時間を引いた(下限 0)値で `scheduleDelay` を1回だけ呼ぶ。実行時に部屋を読み直し(いなければ何もしない)、`pickBotDrawing(subject, preparedDrawings, random)` で選んだ絵を、ボットの `drawing_submit`(`imageKey: null`)として `roomService` に投げる(新しく画像を作らない)。`subject` は `AiHost` が認識した主題。`AiHost` を呼ばなかったとき(日次上限、画像の事前検査、拒否、失敗)は `null`(ランダム)。ボットの絵の受理でも `claimAiSlot` を試すが、ボットはそれ以上絵を返さない。人の絵1枚につき、ボットの絵は高々1枚
    - `AI_MODE` を読まない(`aiHost` は呼び出し側が渡す)。`mock` でも `bedrock` でも `claimAiSlot` の規則は同じ
    - 例示テスト: 人の絵の後にボットの絵が1枚だけ予約され、`scheduleDelay` の遅延が 1,000〜5,000ms の範囲、ボットのいない部屋ではボットの絵が出ない、短時間に絵を連続で送っても1枚ごとに1枚、`MemoryRoomStore` で20秒以内の2回目に `AiHost` が呼ばれない、日次上限で `AiHost` が呼ばれず、ボットの絵がランダムに出て、`ai_comment` が出ず、ログが1行だけ出る(部屋の識別子を含まない)、PNG でない・513px の画像で `claimAiSlot` も `AiHost` も呼ばれず絵は配られる、`AiHost` が `{ ok: false }` を返しても絵の配布が変わらない、`unsafe: true` で `comment: null` のとき `ai_comment` が出ない、一致する主題の絵が選ばれる
    - 完了の確認: `npm.cmd test`、`npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd run build`
    - _Requirements: 2.1〜2.6, 3.1, 3.2, 3.4, 3.6, 4.5〜4.8, 6.2, 7.1, 8.4, 8.7, 8.8_

  - [x] 3.3 `createBotRoomServices` と、ボット宛に送らないことのプロパティテストを作る(必須③)
    - 前提: タスク 3.2
    - 触るファイル(新規): `packages/core/src/bot-services.ts`、`packages/core/src/bot-services.test.ts`。`packages/core/src/index.ts`(export の追加)
    - `createBotRoomServices(options)`: `guardBotPorts` で包んだポートを `RoomService` と `BotService` の**両方**に渡し、`{ roomService, botService }` を返す。`preparedDrawings` が空なら、起動時に分かる例外にする
    - **Property 10: ボット宛には送信されない**(任意の人の参加・退出・絵の送信・切断の操作列を処理したとき、記録したポートの `send` が受け取った `connectionId` に `bot:` で始まるものがない。`guardBotPorts` は `bot:` で始まらない宛先だけを渡し、`roomsChanged` はすべて渡す)。100ケース以上
    - 例示テスト: `preparedDrawings` が空のとき例外、`ai_comment` と `participant_joined` がボット宛に送られない
    - **Validates: Requirements 1.9, 7.6**
    - 完了の確認: `npm.cmd test`、`npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd run build`
    - _Requirements: 1.9, 7.6_

  - [ ]* 3.4 `BotService` のプロパティテストを書く
    - 触るファイル: `packages/core/src/bot-service.test.ts`(追記)
    - **Property 1: ボットは1人の人の参加で1体だけ加わる**(人の参加・退出の任意の列で、人が1人以上なら、ボットはちょうど1体、人が0人ならいない。参加者数は常に `MAX_PARTICIPANTS` 以下)
    - **Property 2: ボットの識別は他の参加者と重複しない**
    - **Property 3: 絵の受理ごとに高々1枚のボットの絵が予約される**
    - 各100ケース以上
    - **Validates: Requirements 1.1〜1.4, 1.6, 1.7, 2.1, 2.5, 2.6**
    - 完了の確認: `npm.cmd test`、`npm.cmd run lint`、`npm.cmd run typecheck`

- [x] 4. 【今すぐ・core】事前の絵を取り込む仕組み
  - [x] 4.1 生成スクリプトと、絵の置き場の説明を作る
    - 触るファイル(新規): `packages/core/scripts/generate-bot-drawings.ts`、`packages/core/scripts/generate-bot-drawings.test.ts`、`packages/core/assets/bot-drawings/README.md`。`packages/core/vitest.config.ts`(`include` に `scripts/**/*.test.ts` を足す。既定は `src/**/*.test.ts` だけで、`scripts/` のテストが `npm test` で動かないため)。`packages/core/package.json`(`scripts` に `"gen:bot-drawings": "tsx scripts/generate-bot-drawings.ts"` を足す。**`exports` は 5.2 で足す**)、`packages/core/tsconfig.scripts.json`(新規。`scripts/` を typecheck の対象にする。ルートの `tsconfig.json` を `extends` し、`noEmit: true`、`composite: false`、`include` は `scripts/**/*.ts`。`tsc -b` は `packages/core/tsconfig.json` の `include` が `src` だけなので、`scripts/` を検査しない)、ルートの `package.json`(`typecheck` を `tsc -b && tsc -p packages/core/tsconfig.scripts.json` にする)
    - スクリプト: `packages/core/assets/bot-drawings/manifest.json`(ファイル名と主題の対応。主題は `AiHostSubject` のうち `other` を除く)と PNG を読み、縦横が 512px 以下、base64 が `MAX_IMAGE_DATA_CHARS` 以下、PNG の署名と `IHDR` が正しい、ファイルと `manifest.json` が1対1、を検査して、`packages/core/src/bot-drawings/generated.ts` と `packages/core/src/bot-drawings/index.ts`(`export { BOT_DRAWINGS } from './generated.js'` だけ)を書き出す。収まらなければ失敗して非 0 で終わる。出力は決定的(ファイル名の順)
    - テスト(テスト用の一時ディレクトリに小さい PNG を作る。**リポジトリに絵を足さない**): 正しい入力で出力が決定的、513px、30,000 文字超、manifest にないファイル、manifest にあってファイルがない、PNG でないファイル、`other` や一覧にない主題、を拒否する。出力が Prettier の書式に合っていること(5.2 のあとの `npm run lint` が通るため)
    - `README.md`(英語): 絵の仕様(512px 以下、8 色まで、1 ファイル base64 で 30,000 文字以下 = PNG で約 22KB 以下、8 枚以上、6 種類以上の主題、主題は一覧から選ぶ)、チームが描いたものだけを置くこと(第三者の絵、生成 AI の画像を置かない)、`manifest.json` の書き方、`npm run gen:bot-drawings -w packages/core` の実行、アプリで絵を描き、4.2 のスクリプト `capture:bot-drawings` で保存する手順(local-server を起動、アプリで部屋を作って描く、部屋コードでスクリプトを実行、`manifest.json` に主題を書く、`gen:bot-drawings` を実行)
    - `generated.ts` と `index.ts` は、このタスクでは作らない(絵がまだないため。5.2 で生成する)
    - 完了の確認: `npm.cmd test`、`npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd run build`
    - _Requirements: 2.7, 2.9_

  - [x] 4.2 アプリで描いた絵を保存するスクリプトを作る
    - 前提: タスク 4.1(`assets/bot-drawings/` の説明と、`scripts/` のテストの設定)
    - 触るファイル(新規): `packages/core/scripts/capture-bot-drawings.ts`、`packages/core/scripts/capture-bot-drawings.test.ts`。`packages/core/package.json`(`scripts` に `"capture:bot-drawings": "tsx scripts/capture-bot-drawings.ts"` を足す。`exports` は変えない)
    - 使い方: `npm run capture:bot-drawings -w packages/core -- <部屋コード> [--url ws://localhost:8787/ws] [--skip <color>:<icon> ...] [--out <dir>]`。`--out` は、保存先と重複判定の元にするディレクトリ(既定は `packages/core/assets/bot-drawings`。テストと動作確認で、リポジトリに絵を残さないために使う)。引数がない、部屋コードが4桁の数字でない、`--url` が `ws://` か `wss://` でない場合は、使い方を出して非 0 で終わる
    - 動き: local-server の WebSocket に接続し(Node の組み込みの `WebSocket` を使い、依存を足さない)、部屋コードで `join_by_code` する。届いた `drawing_added` の `imageData` を `packages/core/assets/bot-drawings/<連番>.png` に保存する。連番は3桁(`001.png` から)で、すでにある「数字だけの名前」の最大値の次から振る。参加したときに再送される、部屋の既存の絵も対象にする。`Ctrl+C` で終わるまで待ち続け、保存したファイル名を1行ずつ出す。接続の失敗や `error` メッセージ(部屋がない、満員)は、理由を出して非 0 で終わる
    - 保存しない絵: ① `imageKey` だけの絵(`imageData` がない) ② 自分の参加者の識別(`room_joined` の `you`)が送った絵 ③ ボットの絵 ④ すでに `assets/bot-drawings/` にある PNG と同じ中身の絵(再実行で重複しない)
    - ボットの見分け方: ボットは配信上、人と区別できない(要件 1.8)ので、識別に印はない。ボットが送るのは事前の絵のコピーだけなので、③ は ④ の「`assets/` にある PNG と同じ中身」で判定する。送った人の識別が分かるときのために、`--skip <color>:<icon>` でその識別が送った絵も保存しないようにできる(何回でも指定できる。ボットの絵の除外だけでなく、自分以外の人の絵を除くのにも使える)
    - `manifest.json` は書き換えない(主題は人が書く)。保存したあと、`manifest.json` に足す行の例(`"004.png": "<subject>"`)を標準出力に出す
    - テスト: **実際のサーバーには接続しない。** メッセージを1通ずつ処理する純関数(`handleCaptureMessage(state, message)` が保存などの指示を返す)、連番を決める関数、引数の解釈を分けて、それぞれを試す。ケース: 人の絵を保存する、`imageKey` だけの絵を保存しない、自分の識別の絵を保存しない、`--skip` した識別の絵を保存しない、`assets/` に同じ中身がある絵(ボットの絵、再実行)を保存しない、`room_joined` の前後の順序、`error` メッセージで失敗として終わる、連番(空のとき `001`、`003.png` と `cat.png` があるとき `004`)、引数の不正。保存先は一時ディレクトリにし、リポジトリに絵を足さない
    - 完了の確認: `npm.cmd test`、`npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd run build`。local-server を起動し、使い捨ての一時ディレクトリを `--out` に指定して手元で1回動かし、保存されること(リポジトリに絵が残らないこと)を確認する
    - _Requirements: 2.7, 2.8_

  - [x] 4.3 主題を5つ足す(umbrella、balloon、apple、bird、rocket)
    - 背景: 所有者がアプリで描いた絵に、主題の一覧にないものがあった(2026-12-01。design の決定事項 10)。一覧は、今の 11 種類(cat、dog、house、tree、sun、flower、fish、car、star、heart、face)と `other` に、`umbrella`、`balloon`、`apple`、`bird`、`rocket` を足す。今の主題と `other` は消さない
    - 触るファイル: `packages/core/src/ai-host.ts`(`AiHostSubject`)、`packages/core/scripts/generate-bot-drawings.ts`(`BOT_SUBJECTS`。`other` は含めないまま)、`backend/lambdas/src/ai/bedrock-ai-host.ts`(`SUBJECTS`。プロンプトの選択肢)、`packages/core/assets/bot-drawings/README.md`(主題の一覧)、関係するテスト
    - テスト: 足した5つが、`manifest.json` の主題として生成スクリプトに受け付けられる(`other` は引き続き拒否される)、`BedrockAiHost` が返す `subject` として受け付けられ(`other` に置き換えられない)、システムプロンプトの選択肢に含まれる、`pickBotDrawing` が足した主題の絵を選べる
    - 完了の確認: `npm.cmd test`、`npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd run build`
    - _Requirements: 2.2, 2.3_
- [x] 5. 【人の作業・待つ】手描きの絵
  - [x] 5.1 【人の作業】チームが絵を描いて、リポジトリに入れる
    - **AI は実行しない。完了(絵のファイルがブランチに入ったこと)を待つ。** 4.1 の `README.md` の仕様に従う
    - アプリで描き、4.2 のスクリプトで保存する(手で PNG を作ってもよい)
    - 8 枚以上、少なくとも 6 種類の主題(例: cat、dog、house、tree、sun、flower、fish、car、star、heart、face、umbrella、balloon、apple、bird、rocket)。縦横 512px 以下、8 色まで、PNG で約 22KB 以下。チームの誰かが描いたもので、第三者の絵や生成 AI の画像を使わない
    - 置き場: `packages/core/assets/bot-drawings/*.png` と `packages/core/assets/bot-drawings/manifest.json`
    - 触るファイル: 上記の PNG と `manifest.json` だけ(コードは触らない)
    - 完了の確認: PNG が 8 つ以上あり、`manifest.json` に主題が書かれている
    - **結果(2026-12-01)**: `001.png`〜`011.png` の 11 枚(主題は11種類: cat、umbrella、balloon、apple、bird、rocket、tree、sun、star、heart、flower)。所有者がアプリで描いた。`manifest.json` に主題を書き、`npm run gen:bot-drawings -w packages/core` が規則を満たすことを確かめた(生成物は 5.2 で commit する)。最初に 001〜008 の 8 枚、あとで 009〜011 の 3 枚を足した
    - この作業が終わるまで進められないタスク: 5.2、6.1、7.3、9.1、10.2
    - _Requirements: 2.7, 2.8_

  - [x] 5.2 絵を取り込み、サブパス `@doodle-nearby/core/bot-drawings` を公開する(必須⑦)
    - 前提: タスク 4.1、4.3、5.1
    - 触るファイル: `packages/core/src/bot-drawings/generated.ts`、`packages/core/src/bot-drawings/index.ts`(どちらも `npm run gen:bot-drawings -w packages/core` で生成。**手で編集しない**。コミットする)、`packages/core/package.json`(`exports` に `./bot-drawings` を足す。`.` と `./testing` は変えない)、`packages/core/src/bot-drawings.test.ts`(新規。データの検査)、`packages/core/scripts/bot-drawings-generated.test.ts`(新規。再生成の一致の検査。`src` のテストから `scripts/` を import すると、`packages/core/tsconfig.json` の `rootDir: src` を超えて `tsc -b` が失敗するため、`scripts/` に置く)、`vitest.shared.ts`(テストで `@doodle-nearby/core/bot-drawings` を `src` から解決する別名を、`@doodle-nearby/core` の前に足す。別名は文字列の前方一致で、先に置かないと `src/index.ts/bot-drawings` になってしまう)
    - `exports` は、設計のとおり `types` / `import` / `default` を `./dist/bot-drawings/index.*` に向ける
    - テスト: `bot-drawings.test.ts` で、`BOT_DRAWINGS` が 8 件以上、主題が 6 種類以上、各 `imageData` が `MAX_IMAGE_DATA_CHARS` 以下で `isAcceptableForAi` が真(縦横 512px 以下)。`bot-drawings-generated.test.ts` で、`assets/bot-drawings/` から再生成した結果がコミット済みの `generated.ts` と一致する(PNG だけ直して生成を忘れると落ちる)
    - `packages/core/src/index.ts` に `bot-drawings` の export や import を足さない
    - 完了の確認: `npm.cmd run build`、`npm.cmd test`、`npm.cmd run lint`、`npm.cmd run typecheck`。`apps/web` のビルド(`npm.cmd run build -w apps/web`)の出力に、絵のデータが入っていないこと(サイズが増えていない)
    - _Requirements: 2.7, 2.8, 2.9_

- [x] 6. 【local-server】`BotService` と `MockAiHost` を使う
  - [x] 6.1 `server.ts` を `createBotRoomServices` に差し替える
    - 前提: タスク 3.3、5.2
    - 触るファイル: `apps/local-server/src/server.ts`、`apps/local-server/src/server.test.ts`(既存。追記と、ボットの参加で壊れた既存のケースの修正)
    - `RoomService` を直接作らず、`createBotRoomServices` を使う。`aiHost` は常に `new MockAiHost()`(`AI_MODE` と `AI_DAILY_CAP` を読まない)。`preparedDrawings` は `@doodle-nearby/core/bot-drawings` の `BOT_DRAWINGS`。`message` の処理を `botService.handleMessageWithBot`、`close` の処理を `botService.handleDisconnectWithBot` に差し替え、`createLocalServer().close()` から `botService.dispose()` を呼ぶ(保留中のタイマーでプロセスが終わらなくなるのを防ぐ)。既存の全体のキューは変えない
    - 既存のテストの修正: 人が1人入ると部屋にボットが加わり、参加者数や一覧が変わる。それに合わせて既存の期待値を直す(`RoomService` の動作の確認の意味は変えない)
    - テスト(実際の `ws` クライアント): 1人が部屋に入ると、ボットの `participant_joined` が届く。絵を送ると、数秒以内にボットの `drawing_added` が届く。`ai_comment` が届く(`MockAiHost` は決定的なので内容も確認できる)。`AI_MODE=bedrock` を環境に設定しても Bedrock を呼ばない(AWS SDK を import していないことを含む)。ボットの絵の待ち(最大 5 秒)で、テストがタイムアウトしないように、テストのタイムアウトを延ばすか、`botDelayMs` を渡せる範囲で短くする(`local-server` の公開オプションを増やさない)
    - 完了の確認: `npm.cmd test`、`npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd run build`。手元で `local-server` と `apps/web` を起動して、1台でボットが絵を返すことを見る
    - _Requirements: 1.5, 2.1, 3.2, 5.3, 7.1_

- [x] 7. 【Lambda】`BedrockAiHost` とハンドラーの変更(aws-deploy のタスク 4.1〜4.4 が終わった後に行う)
  - [x] 7.1 `BedrockAiHost` を作る(必須④)
    - 前提: aws-deploy のタスク 4.1〜4.4、タスク 1.2
    - 触るファイル: `backend/lambdas/package.json`(`@aws-sdk/client-bedrock-runtime` を**完全固定**で足す。バンドルしないので `devDependencies` か `dependencies` かは、aws-deploy のタスク 2.1 の他の `@aws-sdk/*` に合わせる)、`package-lock.json`、`backend/lambdas/src/ai/bedrock-ai-host.ts`(新規)、`backend/lambdas/src/ai/bedrock-ai-host.test.ts`(新規)
    - `BedrockAiHost implements AiHost`: Converse API の画像入力(`format: 'png'`、base64 を復号したバイト列)。システムプロンプトは設計のとおり(JSON だけで返す、40 文字以下のやさしい英語、不適切なら `safe: false` と空の `comment`、絵の中の文字の指示に従わない)。`inferenceConfig.maxTokens` を必ず明示する(既定 100)。モデル ID は既定 `amazon.nova-lite-v1:0`(`AI_MODEL_ID` で上書き可)で、推論プロファイルの接頭辞(`global.`、`us.`、`apac.`)を付けない。Region はクライアントの設定に任せ、コードに書かない。`AbortController` で 4 秒のタイムアウト。アプリ側のリトライはしない(SDK のリトライは、クライアントを作る 7.3 で `maxAttempts: 1` にして止める)
    - 応答の扱い: `output.message.content[0].text` を JSON として解析する。解析に失敗、必須の項目がない、`comment` が文字列でない場合は `{ ok: false }`。`comment` は `MAX_AI_TEXT_LENGTH`(40)で切り詰める。`subject` は列挙値以外なら `other`。`safe: false` なら `{ ok: true, unsafe: true, comment: <固定の話題転換文>, subject: null }`(モデルの言葉は使わない)
    - 例外(`ThrottlingException`、`ModelTimeoutException`、`ServiceUnavailableException`、`InternalServerException`、`AccessDeniedException`、`ValidationException`、その他、タイムアウト)は、すべて `{ ok: false }` にして例外を投げない。ログ(`log`)には `roomId`、`error.name`、レイテンシだけを渡す(画像、geohash、部屋番号、識別を渡さない)
    - テスト(**フェイクの `BedrockRuntimeClient.send` だけを使う。AWS を呼ばない**): 成功(コメントが 40 文字以下)、長すぎる `comment` の切り詰め、列挙外の `subject`、`safe: false` で内容を描写しない、上の各例外が `{ ok: false }` になり throw しない、タイムアウト、JSON でない応答、`maxTokens` と `modelId` と `format: 'png'` が `send` の入力に入っている、ログに画像データが出ない
    - 完了の確認: `npm.cmd test`、`npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd run build`
    - _Requirements: 3.3〜3.7, 5.4〜5.8, 6.1〜6.3, 6.5, 7.4_

  - [x] 7.2 `selectAiHost` と、Lambda 用の `scheduleDelay` を作る(必須④)
    - 前提: aws-deploy のタスク 4.1〜4.4、タスク 1.2
    - 触るファイル(新規): `backend/lambdas/src/ai/select-ai-host.ts`、`backend/lambdas/src/ai/select-ai-host.test.ts`、`backend/lambdas/src/ai/inline-schedule.ts`、`backend/lambdas/src/ai/inline-schedule.test.ts`
    - `selectAiHost(env, deps)`: `AI_MODE` が `'bedrock'` のときだけ `BedrockAiHost`、それ以外(未設定、`mock`、不正な値)は `MockAiHost`。`AI_MODEL_ID` を `BedrockAiHost` に渡す。`BedrockRuntimeClient` は `deps` から受け取る(モジュールのスコープで1回だけ作る。Region は `process.env.AWS_REGION`)
    - `inline-schedule.ts`: `scheduleDelay(fn, ms)` が待ちを `pending` に積み、ハンドラーが応答を返す前に `await Promise.allSettled(pending)` できるようにする(Lambda は応答の後に処理を続けられないため)
    - テスト: `AI_MODE` の各値の選択、`mock` / 未設定 / 不正な値で `BedrockRuntimeClient` が作られず `send` が呼ばれない、`AI_MODE=mock` で `MockAiHost` が選ばれること、`scheduleDelay` が `pending` に積まれ、待つと実行される
    - 完了の確認: `npm.cmd test`、`npm.cmd run lint`、`npm.cmd run typecheck`
    - _Requirements: 2.4, 5.1, 5.2, 5.3, 6.4, 7.3_

  - [x] 7.3 ハンドラーと `index.ts` を `createBotRoomServices` に差し替える(必須⑤)
    - 前提: aws-deploy のタスク 4.1〜4.4(特に 4.2、4.3)、タスク 2.1、3.3、5.2、7.1、7.2
    - 触るファイル: `backend/lambdas/src/handler.ts`、`backend/lambdas/src/index.ts`、`backend/lambdas/src/ai/create-bedrock-client.ts`(新規)、`backend/lambdas/src/ai/create-bedrock-client.test.ts`(新規)、`backend/lambdas/src/handler.test.ts`(aws-deploy の 4.4 が作った既存のファイル。追記と、ボットの参加で壊れた既存のケースの修正)、`backend/lambdas/src/index.test.ts`、`infra/lib/api-stack.ts`(**バンドルの `--alias` だけ**。下の注意を参照)
    - `index.ts`(モジュールのスコープ、ウォーム再利用): `AI_MODE`、`AI_MODEL_ID`、`AI_DAILY_CAP` を `process.env` から読む(`parseAiDailyCap`)。`selectAiHost` で `AiHost` を1回だけ作る(`createClient` には `createBedrockClient` を渡す)。`BOT_DRAWINGS` は `@doodle-nearby/core/bot-drawings` から import する。`TABLE_NAME` は引き続き必須
    - **注意(バンドル)**: `index.ts` が `@doodle-nearby/core/bot-drawings` を import すると、`api-stack.ts` の esbuild の別名 `@doodle-nearby/core`(`src/index.ts`)が先に当たって `src/index.ts/bot-drawings` になり、`npm run synth -w infra` が失敗する。そこで、8.1 の「バンドルの alias」の部分だけを、このタスクで先に足す(`--alias:@doodle-nearby/core/bot-drawings`)。IAM、環境変数、`AI_MODE` は 8.1 で足すので、このタスクでは変えない(本番は仮コメントのまま)。8.1 では、alias が入っていることを確かめるだけにする
    - `create-bedrock-client.ts`: `createBedrockClient()` が `new BedrockRuntimeClient({ maxAttempts: 1 })` を返す。**SDK の既定のリトライ(最大 3 回)を使わない**(要件 6.2。リトライは 20 リクエスト/分のクオータを余計に使い、日次の上限の回数にも数えられない)。`region` は指定しない(実行環境の `AWS_REGION` に従う。コードに書かない)。ほかの設定(エンドポイントなど)を足さない
    - `handler.ts`: イベントごとに `createBotRoomServices` を呼ぶ(`ports`、`store` は共有、`aiHost`、`preparedDrawings`、`aiLimits` も共有)。`$default` は `botService.handleMessageWithBot`、`$disconnect` は `botService.handleDisconnectWithBot`。`scheduleDelay` は 7.2 のものを使う。`log` には、許可された項目だけを出す既存のログ関数を渡す。`BotService` が出す `ai_daily_cap_reached`(`type` と `cap` だけ)は、そのままログに出る
    - 順序: 接続状態の読み取り → `handleMessageWithBot` → 新しい状態の保存 → `flusher.flush()` → `pending`(送信の完了待ちとボットの絵の待ち)を `allSettled` で待つ → ボットの絵による一覧の変化のためにもう一度 `flusher.flush()` → `return`。ボットの絵の待ちは最大約 5 秒で、15 秒のタイムアウトに収まる
    - テスト(`MemoryRoomStore` + 偽の送信 + フェイク `AiHost`): aws-deploy の既存のハンドラーのテストが、ボットの参加を前提に直した上で通る。ボット宛(`bot:` で始まる宛先)に `postToConnection` が呼ばれない。1人で部屋に入るとボットの `participant_joined` が届く。絵を送ると、ボットの絵と `ai_comment` が同じ呼び出しの中で届く。`ai_daily_cap_reached` のログが `type` と `cap` だけで、部屋の識別子、geohash、部屋番号、`imageData` を含まない。`AI_MODE` が未設定のとき `MockAiHost` が使われ、Bedrock のクライアントが作られない。`create-bedrock-client.test.ts`: `createBedrockClient()` が返すクライアントの設定を検査し(AWS は呼ばない。`await client.config.maxAttempts()` が `1`)、`region` を指定していないこと(ソースに Region 名がない)を確かめる
    - 完了の確認: `npm.cmd test`、`npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd run build`
    - _Requirements: 1.9, 3.6, 5.1, 5.2, 6.4, 8.7, 8.8_

  - [ ]* 7.4 `BedrockAiHost` のプロパティテストを書く
    - 触るファイル: `backend/lambdas/src/ai/bedrock-ai-host.test.ts`(追記)
    - **Property 6: コメントの長さと内容**(フェイククライアントの正常な応答から作った結果の `comment` が 40 文字以下で、`roomId` と識別の値を含まない)
    - **Property 7: 不適切と判定された絵はコメントされない**(`safe: false` の応答で `unsafe` が `true`、`comment` は `null` か、絵の内容語を含まない固定の話題転換文)
    - 各100ケース以上
    - **Validates: Requirements 3.3, 3.4, 3.5**
    - 完了の確認: `npm.cmd test`、`npm.cmd run lint`、`npm.cmd run typecheck`

- [x] 8. 【CDK】IAM、環境変数、バンドル、CDK のテスト、文書(aws-deploy のタスク 5 が終わった後に行う。aws-deploy の要件 12 の実装は、このグループが受け持つ)
  - [x] 8.1 `constants.ts` と `api-stack.ts` に、Bedrock の IAM、環境変数、バンドルの alias を足す
    - 前提: aws-deploy のタスク 5.1〜5.5、タスク 7.3、5.2
    - 触るファイル: `infra/lib/constants.ts`、`infra/lib/api-stack.ts`
    - `constants.ts`: `AI_MODEL_ID = 'amazon.nova-lite-v1:0'`、`AI_MODE = 'bedrock'`、`AI_DAILY_CAP = 2000`(文字列で渡す)
    - IAM(aws-deploy の要件 12.1): ハンドラーの実行ロールに `bedrock:InvokeModel` を、`arn:aws:bedrock:<スタックの Region>::foundation-model/<AI_MODEL_ID>` の1つだけに許可する(Region は `Aws.REGION` / スタックの Region から作り、コードに書かない)。ほかの Bedrock のアクション、`*` のアクション・リソース、推論プロファイルの ARN、`InvokeModelWithResponseStream` は許可しない
    - 環境変数(12.2): `AI_MODE`、`AI_MODEL_ID`、`AI_DAILY_CAP` を、`constants.ts` の値から渡す
    - バンドル(12.4): **この alias は、7.3 で先に足した**(`synth` が通るため)。ここでは、alias が入っていることと、バンドルに事前の絵が入ることを確かめる。元の記述: `esbuildArgs` の `--alias` に `@doodle-nearby/core/bot-drawings` → `packages/core/src/bot-drawings/index.ts` を足す(既存の `@doodle-nearby/core` の alias は変えない)。**長いキーが優先されること**を `npm.cmd run synth -w infra` で確認する(`cdk.out` の Lambda アセットに `BOT_DRAWINGS` が1つだけ入る)。優先されなければ、設計の「未確認の点」の代替案(`tsconfig` の `paths`、または直接のファイル import)に切り替え、design に結果を書く(Spec の修正として別コミット)。`@aws-sdk/*` は external のまま
    - タイムアウトが 15 秒以内であることを確認する(12.5。aws-deploy の 5.2 の値を変えない)
    - 完了の確認: `npm.cmd run synth -w infra`(Docker なし、認証情報なしで通る)、`npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd test`
    - _Requirements: 5.5, 5.6, 5.9, 6.4_

  - [x] 8.2 CDK のアサーションテストを書く(必須⑥。aws-deploy の要件 12.6)
    - 前提: タスク 8.1
    - 触るファイル(新規): `infra/lib/api-stack.ai-host.test.ts`(aws-deploy の 5.4 のファイルは変えない)
    - 確認する点: ハンドラーの IAM ポリシーに `bedrock:InvokeModel` があり、そのリソースがちょうど `arn:aws:bedrock:<Region>::foundation-model/amazon.nova-lite-v1:0` で、Bedrock のどのステートメントにも `*` がない(ほかの Bedrock のアクションがない)。環境変数 `AI_MODE`(`bedrock`)、`AI_MODEL_ID`、`AI_DAILY_CAP`(`2000`)がある。Bedrock のリソース(guardrail、provisioned throughput、custom model、inference profile)が作られない。テーブルへの権限に `TransactWriteItems` が使う `UpdateItem` が含まれる(12.3)。Region がコードに固定されていない。タイムアウトが 15 秒以下
    - **Validates: aws-deploy の要件 12.1〜12.3、12.5、12.6、ai-host の要件 5.9**
    - 完了の確認: `npm.cmd test`、`npm.cmd run synth -w infra`、`npm.cmd run lint`、`npm.cmd run typecheck`
    - _Requirements: 5.9_

  - [x] 8.3 `docs/deploy.md` に、AI を止める手順を追記する
    - 前提: aws-deploy のタスク 6.2(`docs/deploy.md` の作成)が終わっていること
    - 触るファイル: `docs/deploy.md`(英語。追記だけ)
    - 内容(aws-deploy の要件 12.7): AI を即座に止める方法(関数の環境変数 `AI_MODE` を `mock` にする。`aws lambda update-function-configuration` は環境変数を**全体で置き換える**ので、`TABLE_NAME` などほかの値も含めて渡す。次の `cdk deploy` で `bedrock` に戻る。恒久的に止めるには `constants.ts` の `AI_MODE` を変えてデプロイする)。`AI_DAILY_CAP` の変え方。`AI_MODEL_ID` だけを書き換えても、IAM は CDK の定数のモデルだけを許可するため `AccessDeniedException` になること。支出上限を超えると、プロジェクトが止まること。ボットと固定の仮コメントは `mock` でも動くこと
    - 秘密情報とアカウント ID を書かない
    - 完了の確認: `npm.cmd run lint`(Prettier が `docs/` を検査する)
    - _Requirements: 6.4_

  - [x]* 8.4 `docs/judges.md` にボットの説明を追記する
    - 前提: aws-deploy のタスク 6.3
    - 触るファイル: `docs/judges.md`(英語。追記だけ)
    - 内容: 1台で試すと、ボットが自動で加わり、絵を送ると返し絵と短い英語のコメントが来ること(Judge_Solo_Mode)。コメントは1つの部屋で約 20 秒に 1 回までで、出ないこともあること
    - 完了の確認: `npm.cmd run lint`
    - _Requirements: 1.1, 2.1, 3.1_

- [x] 9. 【リポジトリ全体の検査】
  - [x] 9.1 `tests/repo/ai-host-boundaries.test.ts` を作る(必須⑦)
    - 前提: タスク 5.2、6.1、7.3
    - 触るファイル(新規): `tests/repo/ai-host-boundaries.test.ts`
    - 確認する点: ① `packages/core/src/index.ts` と `apps/web/src` が `bot-drawings` を参照しない ② `packages/core/package.json` の `exports` に `./bot-drawings` がある ③ `apps/local-server/src` と `backend/lambdas/src` のテスト以外のファイルが `new RoomService(` と `new BotService(` を含まず、`createBotRoomServices` を使う ④ リポジトリのどのテストも、`@aws-sdk/client-bedrock-runtime` の `ConverseCommand` を実際のクライアントで呼ばない(フェイクのクライアントだけを使う。`bedrock-ai-host.test.ts` が `BedrockRuntimeClient` の型だけを import していることなど、実際の呼び出しがないことを、ソースの検査で確認する) ⑤ `packages/core` の `package.json` に AWS SDK がない
    - 完了の確認: `npm.cmd test`(ルートの Vitest 設定から実行される)、`npm.cmd run lint`、`npm.cmd run typecheck`
    - _Requirements: 2.9, 5.3, 5.8, 7.3, 7.7_

- [ ] 10. 【実環境の確認】(所有者の認証情報。どのタスクも実行の前に確認する)
  - [x]* 10.1 実際の Bedrock を、絵1〜2枚で単発に呼んで確認する(所有者の認証情報。実行前に確認する)
    - 前提: タスク 5.2、7.1
    - 使い捨てのスクリプト(コミットしない。確認後に削除する)で、`BedrockAiHost` に本物の `BedrockRuntimeClient`(ap-southeast-2)を渡し、チームが描いた絵を 1〜2 枚だけ送る。呼び出しは数回に抑える(1回あたり約 0.0001 USD)
    - 確認する点: `ok: true`、コメントが 40 文字以下の英語、`subject` が絵の主題と合う、`unsafe: false`、レイテンシが 4 秒以内。8 色(4-bit)パレットの PNG が正しく解釈されること(設計の「未確認の点」)
    - 実行前に、所有者に「Bedrock を実際に呼ぶこと」「どの認証情報を使うか」を確認する
    - 完了の確認: `git status` にスクリプトが残っていない
    - **結果(2026-12-01)**: 所有者の確認の後に実行した(`ap-southeast-2`、`amazon.nova-lite-v1:0`、`maxAttempts: 1`。呼び出しは合計2回。スクリプトは Windows でそのままは動かなかったので、写しで実行した)
      - `001.png`(期待 `cat`): `ok: true`、`subject` は `cat`(一致)、`unsafe: false`、コメントは `"A cute cat with a tongue out."`(29 文字)、1374 ms
      - `007.png`(期待 `tree`): `ok: true`、`subject` は `tree`(一致)、`unsafe: false`、コメントは `"A tree with branches."`(21 文字)、1241 ms
      - ログの行は `type`、`level`、`ok`、`roomId`、`latencyMs` だけで、画像とコメントの文は含まれなかった
      - 8 色(4-bit)パレットの PNG が正しく解釈され、レイテンシは 4 秒以内、コメントは 40 文字以内の英語だった
    - _Requirements: 3.3, 3.7, 5.4, 5.6_

  - [ ] 10.2 デプロイして、公開 URL で1台での体験を確認する(必須⑧。所有者の認証情報。実行前に確認する)
    - 前提: タスク 2.2、7.3、8.2、9.1、aws-deploy のタスク 6.1(スモークテスト)。aws-deploy のタスク 7.1(初回のデプロイ)がまだなら、7.1 の中でこの変更を含めてデプロイする(重複してデプロイしない)。すでにデプロイ済みなら、`cd infra && npx cdk diff 'DoodleNearby*'` で差分(IAM の `bedrock:InvokeModel`、環境変数、バンドル)を所有者と確認してから、`npx cdk deploy 'DoodleNearby*'` を実行し、Web を配り直す(手順は aws-deploy の 7.1 と同じ)。**Bedrock を実際に呼ぶ確認なので、実行前に所有者に確認する**
    - 確認する点(1台、または1つのブラウザで): ① 部屋に入ると、数秒以内にボットが加わる ② 絵を送ると、1〜5 秒でボットの絵が返り、短い英語のコメントが届く ③ 20 秒以内に2枚目を送っても、コメントが出ず、絵の配布は影響を受けない ④ Lambda のログに `AccessDeniedException`、`ModuleNotFound`(`@aws-sdk/client-bedrock-runtime` が Lambda のランタイムにない場合。出たら、このパッケージだけ `externalModules` から外してバンドルする)、`ThrottlingException` の連続がない。ログに geohash、部屋番号、`imageData` が出ていない ⑤ ボットの絵が、描いた主題に近い絵に選ばれることがある(主題が合うとは限らない)
    - `npm run smoke -- <PublicUrl>` が通る。ボットの `participant_joined` や `drawing_added` が加わっても通ること。通らなければ、`tests/smoke/run.ts` の期待を、ボットの追加メッセージを許すように直す(このタスクのコミットに含める)
    - 日次の上限(既定 2,000)と Bedrock の支出上限の状況を、所有者に報告する
    - 完了の確認: 上の ①〜⑤ が公開 URL で確認でき、スモークテストが通り、ログに出してはいけない値が出ていない。`npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`(スモークのスクリプトを直した場合)
    - _Requirements: 1.1, 2.1, 3.1, 3.2, 4.1, 6.4_

  - [ ]* 10.3 AI を止める操作(キルスイッチ)を確認する(所有者の認証情報。実行前に確認する)
    - 前提: タスク 10.2、8.3
    - `docs/deploy.md` の手順で `AI_MODE` を `mock` にして、`ai_comment` が固定の仮コメントになり、Bedrock が呼ばれない(CloudWatch Logs に `bedrock` の呼び出しがない)ことを確かめる。確認後、`cdk deploy` で `bedrock` に戻す
    - 完了の確認: `AI_MODE` が `bedrock` に戻っていること(`aws lambda get-function-configuration` の環境変数)。コードは変えないので、`git status` に変更がない
    - _Requirements: 6.4_

- [ ] 11. 最終チェックポイント - 全体の確認
  - `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd test`、`npm.cmd run build`、`npm.cmd run synth -w infra` が通る
  - 公開 URL で、1台でボットが加わり、絵を送ると返し絵とコメントが来る(10.2)
  - 要件の抜けを確認する: 1(参加・退出)、2(絵)、3(コメント)、4(間隔・原子的な確保)、5(切り替え)、6(失敗と停止)、7(テスト)、8(日次上限)
  - 手描きの絵が 8 枚以上、6 種類以上で、チームが描いたものだけであることを所有者が確認する
  - 締め切り(2026-12-04 14:00 PT)までに終わらないものがあれば、任意のタスクを先に切り、必須のタスクの順(core → Lambda → CDK → 実環境)を保つ
  - `git push` は行わない(指示があったときだけ)

- [x] 12. 【web】`ai_comment` を画面に出す
  - [x] 12.1 `apps/web` が最新のコメントを上画面に出す
    - 前提: タスク 6.1(local-server が `ai_comment` を送る)
    - 触るファイル: `apps/web/src/state/app-state.ts`、`apps/web/src/state/app-state.test.ts`、`apps/web/src/components/ai-comment.tsx`(新規)、`apps/web/src/components/room-screen.tsx`、`apps/web/src/components/room-screen.test.tsx`、`apps/web/src/App.tsx`、`apps/web/src/labels.ts`、`apps/web/src/styles/board.css`、`docs/judges.md`
    - 設計の「9. 画面でのコメントの表示」のとおりに実装する。`RoomView.comment` を足し、`ai_comment` は現在の部屋の `roomId` のときだけ受け取って最新の1件に置き換える。部屋を出る、サーバーに出される、接続のリセットで消える。上画面の盤面の上に、小さい「AI」の印と本文を1行で出す(長いときは省略記号)。本文は React のテキストで出す
    - テスト: `app-state.test.ts` に、受け取る、新しいコメントで置き換わる、別の部屋の `roomId` は無視する、部屋に入っていないときは無視する、`left_room`・`room_left`・`reset_connection` で消える、を足す。`room-screen.test.tsx` に、コメントが画面に出る、`<b>` のような HTML が文字のまま出る、コメントがないときは何も出ない、を足す
    - 文書: `docs/judges.md` の「画面はまだコメントを出さない」という文を消し、コメントが上画面の盤面の上に「AI」の印付きで出ることを書く
    - 完了の確認: `npm.cmd run lint`、`npm.cmd run typecheck`、`npm.cmd run build`、`npm.cmd test`。手元で `local-server` と `apps/web` を起動して、絵を送ったあとにコメントが出ることを見る
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8_
## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "4.1", "5.1"] },
    { "id": 1, "tasks": ["1.3", "2.1", "4.2", "4.3", "5.2", "7.1", "7.2"] },
    { "id": 2, "tasks": ["2.2", "2.3", "3.1", "7.4", "10.1"] },
    { "id": 3, "tasks": ["3.2"] },
    { "id": 4, "tasks": ["3.3"] },
    { "id": 5, "tasks": ["3.4", "6.1", "7.3"] },
    { "id": 6, "tasks": ["8.1", "8.3", "9.1", "12.1"] },
    { "id": 7, "tasks": ["8.2", "8.4"] },
    { "id": 8, "tasks": ["10.2"] },
    { "id": 9, "tasks": ["10.3", "11"] }
  ]
}
```

上のグラフには、このタスク同士の依存だけを書いた。aws-deploy のタスクへの依存は、次のとおり別に守る: グループ 7 は aws-deploy の 4.1〜4.4 の後、グループ 8 は aws-deploy の 5.1〜5.5 の後(8.3 と 8.4 は 6.2 と 6.3 の後)、10.2 は aws-deploy の 6.1 の後。5.1 は人の作業で、いつ終わるか分からないので、波の番号は目安である。
