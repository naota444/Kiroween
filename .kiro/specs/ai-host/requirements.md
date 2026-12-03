# Requirements Document

## Introduction

審査員が1人・1台だけでも、このアプリの核心体験(近くの人と絵だけで交流する)を試せるようにする(product.md の原則)。この Spec は2つを足す。

> **プレイテスト 1 の変更(room-modes の要件 11、15.6)**: ボットは部屋に入らない。人が部屋を作る・入るときにボットを加えるかは、`BotService` の設定 `botJoinsRooms`(既定は偽)で決め、local-server と Lambda は偽のまま使う。AI 司会者のコメントは、ボットがいなくても、今までどおり出る(要件 3、4、8 は変えない)。ボットのコード、Prepared_Drawings、テストの部品は残す。この Spec のボットの要件(要件 1、2、Judge_Solo_Mode)は、設定を真にしたときの動きとして残す。1台の審査員は、AI のコメントだけを試せる。

> **プレイテスト 4 の変更(room-modes の要件 19)**: AI 司会者のコメントを、どの場面でも止めた。local-server と Lambda は `BotService` に `aiHost` を渡さず、AI 司会者は呼ばれない(`ai_comment` を送らない、Ai_Slot も取らない)。画面もコメントを出さない。遊んでみて、AI の一言を待ってしまい、人どうしで話さなかったため。この Spec の要件 3、4(部屋ごとの間隔)、9 と、`AiHost`、`MockAiHost`、`BedrockAiHost` のコードとテストは、記録として残す(消さない)。1日の上限(要件 8)は、room-modes の AI 審査員と AI_Reader が使う。

1. **ボット参加者**: 人が部屋に参加したとき、またはすでに参加している人が絵を送ったときに、ボットが自動で部屋に加わり、しばらくしてから絵を返す。ボットは人の操作をきっかけに動くだけで、タイマーでは動かない(Lambda には常駐するタイマーがないため)。ボットの絵は、チームが手描きして用意した PNG ファイルの中から、人の絵に近いものを選ぶ。
2. **AI 司会者**: 絵が部屋に送られたときに、Amazon Bedrock(`amazon.nova-lite-v1:0`、オンデマンド、ap-southeast-2)が絵を読み取り、短い英語のコメントを返す。呼び出しは、部屋ごとに最短20秒に1回、かつシステム全体で1日(UTC)あたり上限回数(既定 2,000 回)までに絞る。不適切な絵には反応せず、穏やかに話題を変える。

この Spec が足すのは次の3つである。

1. `packages/core` に、ボットの判断ロジック(`BotService` 相当)と、AI 司会者の呼び出し制限・インターフェース(`AiHost`)、`RoomStore` のレート制限操作(部屋ごとの間隔とシステム全体の1日の上限を1つの原子的な操作で確保する)の追加
2. `AiHost` の2つの実装: `MockAiHost`(固定の仮コメント、ローカル・テスト用)と `BedrockAiHost`(Bedrock Converse API、画像入力)。`BedrockAiHost` は AWS SDK を使うため `packages/core` には置かず、置き場所は design で決める
3. `local-server` と Lambda ハンドラーを、`BotService` と `AiHost` を呼ぶように拡張する薄い変更

`RoomService`、既存のメッセージ型、`RoomStore` interface の既存メソッドの意味は変えない。既存メッセージ `ai_comment` をそのまま使う(`ai_prompt` は使わない。design 参照)。Spec「room-modes」のゲームが `playing` の間は、AI 司会者を止める(要件 3.8、3.9)。

### 前提(依存)

- Spec「local-prototype」の `RoomService`、`RoomStore`、`MemoryRoomStore`、メッセージ型・パーサー、`packages/core` の構成が実装済みであること
- Spec「aws-deploy」の `DynamoDbRoomStore`、Lambda ハンドラー、CDK スタックが実装済みであること。この Spec は、それらに手を加える。Bedrock の IAM 権限、環境変数、日次カウンターの項目の形は aws-deploy の要件 12 が受け持つ(設計の「aws-deploy への影響」参照)
- Amazon Bedrock で `amazon.nova-lite-v1:0` が ap-southeast-2 でオンデマンド呼び出しできることを 2026-11-27 に確認済み(このアカウントでは Anthropic モデルは `AccessDeniedException` になる)

### 範囲外

交換カード(`ai_card` の実際の生成)、協力お題、文字入力、音、カメラ、タイマーだけで動くボット(Lambda には常駐タイマーがないため)、ボットの絵を新しく描画生成する機能(事前に用意した PNG を選ぶだけ)、Bedrock のストリーミング応答、Bedrock Guardrails(決定済み: 使わない)、Bedrock のクオータ引き上げ(決定済み: 申請しない)。

## Glossary

- **Bot_Participant**: 部屋に自動で加わる仮想の参加者。人と同じ `ParticipantIdentity`(色とアイコン)を持ち、`Room` の参加者数に数える
- **Bot_Connection_Id**: Bot_Participant の `connectionId`。必ず `bot:` で始まる固定形式 `bot:<roomId>`。サーバー内部の値でワイヤーには出ない
- **Bot_Drawing**: ボットが送る絵。事前に用意した PNG ファイル(`Prepared_Drawings`)の中から選ばれる。新たに描画生成はしない
- **Prepared_Drawings**: チームが手描きして、リポジトリに同梱する小さい PNG ファイルの集合。各ファイルは主題(例: cat、house、sun)のタグを持つ。データは `packages/core` の別のサブパス `@doodle-nearby/core/bot-drawings` からだけ読める(画面のバンドルに入れない)
- **Bot_Service**: `packages/core` に置く、ボットの参加・応答ロジック。`RoomService` のイベント(人の参加、絵の受理)をきっかけに呼ばれる
- **Ai_Host**: 絵を読み取り、短い英語のコメントを返すインターフェース。`Mock_Ai_Host`(固定の仮コメント)と `Bedrock_Ai_Host`(Amazon Bedrock Converse API)の2つの実装を持つ
- **Ai_Mode**: 環境変数 `AI_MODE`。値は `mock` または `bedrock`。`local-server` は読まず常に `mock` 相当。Lambda は CDK が `bedrock` を明示して渡し、未設定または不正な値は `mock` として扱う
- **Ai_Comment**: `Ai_Host` が返す、1枚の絵についての短い英語のコメント。既存メッセージ `AiComment`(`type: 'ai_comment'`)で配る
- **Ai_Call_Window**: 1つの部屋について、`Ai_Host` を呼んでよい最短の間隔。20秒
- **Utc_Day**: UTC の暦日(00:00:00.000 から 23:59:59.999)。日付は呼び出し時刻 `now` の UTC 日付で決める
- **Ai_Daily_Cap**: 1つの Utc_Day に、システム全体(全部屋の合計)で Ai_Slot を確保できる最大回数。既定 2,000。環境変数 `AI_DAILY_CAP` で変えられる
- **Ai_Slot**: 部屋ごとの Ai_Call_Window と、システム全体の Ai_Daily_Cap を**1つの原子的な操作**(`claimAiSlot`)で同時に確保することを表す、`RoomStore` の操作。確保できた呼び出し元だけが `Ai_Host` を呼んでよい
- **Model_Id**: Bedrock で呼ぶモデルの識別子。既定は `amazon.nova-lite-v1:0`。環境変数 `AI_MODEL_ID` で上書きできる
- **Unsafe_Drawing**: `Ai_Host` が、暴力的・性的・差別的な内容、または個人を識別できる情報を含むと判定した絵
- **Judge_Solo_Mode**: 審査員が1台の端末だけで体験できる状態。部屋に自分1人で入っても、Bot_Participant が加わり、絵を送るとコメントと返し絵が来る(プレイテスト 1 で既定では使わない。`botJoinsRooms` が真のときだけ)
- **Room_Service**: local-prototype で定義済みの部屋ロジック(変更しない)
- **Room_Store**: local-prototype で定義済みの保存先 interface。この Spec は `Ai_Slot` の操作を1つ追加する

---

## Requirements

### Requirement 1: ボットの参加

**User Story:** As a judge trying the app alone, I want a bot to join my room automatically, so that I see a second participant drawing back without needing a second device.

#### Acceptance Criteria

1. WHERE the Bot_Service setting `botJoinsRooms` is true, WHEN a human participant becomes the first human participant of a Room that contains no Bot_Participant, THE Bot_Service SHALL add exactly one Bot_Participant to that Room within 3 seconds of the join completing. WHERE `botJoinsRooms` is false (the default, and the setting of the local server and the Lambda handler after playtest 1), THE Bot_Service SHALL NOT add a Bot_Participant; THE Ai_Host SHALL still comment as in requirements 3, 4 and 8 (room-modes requirement 11.1).
2. THE Bot_Service SHALL assign the Bot_Participant a Participant_Identity using the same selection rule as a human participant (`pickIdentity`), so that the Bot_Participant's color and icon differ from every other participant in the Room.
3. THE Bot_Service SHALL count the Bot_Participant toward the Room's participant limit (`MAX_PARTICIPANTS`), so that a Room with a Bot_Participant and `MAX_PARTICIPANTS - 1` human participants is full.
4. IF a Room already contains `MAX_PARTICIPANTS` human participants when the first human joins, THEN THE Bot_Service SHALL NOT add a Bot_Participant to that Room.
5. WHEN a Bot_Participant is added to a Room, THE system SHALL send every other participant of that Room a `participant_joined` message for the Bot_Participant, using the same message as for a human join.
6. WHEN the last human participant leaves a Room that contains a Bot_Participant, THE Bot_Service SHALL remove the Bot_Participant from that Room within 3 seconds, so that no Room holds only Bot_Participants.
7. THE Bot_Service SHALL add at most one Bot_Participant per Room.
8. THE Bot_Participant SHALL be indistinguishable, in the wire messages sent to other participants, from a human participant: no message field SHALL mark a participant as a bot.
9. THE Bot_Service SHALL give every Bot_Participant a Bot_Connection_Id, and THE system SHALL NOT call `ServicePorts.send` for any connection ID that starts with `bot:`, in the local server and in the Lambda handler alike, so that no message is ever posted to a connection that does not exist.

---

### Requirement 2: ボットの描画

**User Story:** As a judge trying the app alone, I want the bot to draw something back after I send a drawing, so that the shared board feels alive.

#### Acceptance Criteria

1. WHEN a human participant's drawing is accepted into a Room that contains a Bot_Participant, THE Bot_Service SHALL cause the Bot_Participant to submit exactly one Bot_Drawing to that Room, using the same delivery path as a human-submitted Drawing (`RoomService` storing and broadcasting it).
2. THE Bot_Service SHALL select each Bot_Drawing from Prepared_Drawings; THE Bot_Service SHALL NOT generate a new image.
3. WHERE the Ai_Host (requirement 3) returns a recognized subject for the human's drawing, THE Bot_Service SHALL select a Bot_Drawing whose tag matches that subject when at least one such Prepared_Drawings file exists, and SHALL select a Bot_Drawing at random from Prepared_Drawings otherwise.
4. THE Bot_Service SHALL submit the Bot_Drawing between 1 and 5 seconds after the triggering human Drawing is accepted, so that the response feels considered rather than instantaneous.
5. IF a Room contains no Bot_Participant, THEN THE Bot_Service SHALL NOT submit a Bot_Drawing for that Room.
6. THE Bot_Service SHALL submit at most one Bot_Drawing per accepted human Drawing, so that a burst of human Drawings does not cause an unbounded number of Bot_Drawings.
7. Each Prepared_Drawings file SHALL conform to the existing Drawing size limit (`MAX_IMAGE_DATA_CHARS` base64 characters, `MAX_IMAGE_SIDE_PX` pixels per side) and SHALL use at most the app's 8 pen colors, so that a Bot_Drawing needs no run-time resizing.
8. THE repository SHALL include at least 8 Prepared_Drawings files covering at least 6 distinct subject tags, and every file SHALL be drawn by the project team (no third-party artwork).
9. THE Prepared_Drawings data SHALL be exported only through the subpath `@doodle-nearby/core/bot-drawings`, THE main entry point of `packages/core` SHALL NOT export or import the data, and THE web application SHALL NOT import the subpath, so that the data is not part of the web bundle.

---

### Requirement 3: AI 司会者のコメント(プレイテスト 4 で止めた。room-modes の要件 19)

**User Story:** As any participant, I want a short, friendly comment about drawings in my room, so that the room feels hosted even when nobody is typing.

#### Acceptance Criteria

1. WHEN a Drawing (human- or Bot_Participant-submitted) is accepted into a Room, THE Ai_Host SHALL be given the opportunity to produce one Ai_Comment for that Room, subject to the limits in requirements 4 and 8 and to criterion 8 of this requirement.
2. WHEN the Ai_Host produces an Ai_Comment for a Room, THE system SHALL send that Ai_Comment to every participant of that Room using the existing `ai_comment` message.
3. THE Ai_Host SHALL produce Ai_Comment text that is 40 characters or fewer and written in easy English.
4. IF the Ai_Host determines that the triggering Drawing is an Unsafe_Drawing, THEN THE Ai_Host SHALL NOT produce a comment about the content of that Drawing, and SHALL either produce no Ai_Comment or produce an Ai_Comment that changes the subject without describing the Drawing.
5. THE Ai_Host SHALL base its comment only on the image content of the Drawing it is given, and SHALL NOT include any participant name, color, icon, geohash, room code, or other identifying value in the comment text.
6. IF the Ai_Host call fails, times out, or is throttled, THEN THE system SHALL continue delivering the triggering Drawing to all participants unaffected, SHALL send no Ai_Comment, and SHALL NOT raise an error to the submitting participant.
7. THE Ai_Host interface SHALL accept one Drawing's image data and SHALL return, for a successful call, a result containing the comment text, an indication of whether the Drawing was judged unsafe, and the recognized subject used by requirement 2.3, so that `Bot_Service` and the comment delivery can use the same call.
8. WHILE the Game of a Room (Spec "room-modes") is `playing`, THE system SHALL NOT call the Ai_Host for that Room (neither Bedrock_Ai_Host nor Mock_Ai_Host), SHALL NOT claim an Ai_Slot for it, and SHALL NOT send `ai_comment` to its participants, whoever submitted the Drawing, because an Ai_Comment names what a Drawing shows, which would reveal the answer of a game. A Room whose Game is `lobby` or `finished`, and a Room without a Game, SHALL behave as in criteria 1 to 7, with the Ai_Call_Window and the Ai_Daily_Cap unchanged. Exception: the single AI_Judge call that room-modes requirement 5.9 allows in the judging step of a voting mode is not a call of the Ai_Host; it counts against the Ai_Daily_Cap only and sends no `ai_comment`. Exception: the single AI_Judge call that room-modes requirement 5.9 allows in the judging step of a voting mode is not a call of the Ai_Host; it counts against the Ai_Daily_Cap only and sends no `ai_comment`.
9. IF an Ai_Host call began while the Game was not `playing` and has not returned when the Game becomes `playing`, THEN THE system SHALL discard its result and SHALL NOT send `ai_comment`; the Ai_Slot it claimed SHALL stay used. The AI_Judge call of room-modes requirement 5.9 is the one exception to criterion 8 and is not discarded by this criterion.

---

### Requirement 4: 部屋ごとの呼び出し頻度と原子的な確保(部屋ごとの間隔は、プレイテスト 4 から使わない。原子的な確保と1日の上限は、room-modes の AI 審査員と AI_Reader が使う)

**User Story:** As the project owner, I want Bedrock calls strictly rate-limited per room and claimed atomically together with the daily cap, so that costs stay bounded and the rules hold even under concurrent requests.

#### Acceptance Criteria

1. THE system SHALL call the Ai_Host for a given Room no more than once per Ai_Call_Window (20 seconds), measured from the start of the most recent successful Ai_Slot claim for that Room.
2. THE Room_Store SHALL provide one Ai_Slot operation that atomically checks both the Room's Ai_Call_Window and the Ai_Daily_Cap of the current Utc_Day, and that records both only when both checks pass, so that two concurrent attempts for the same Room result in exactly one caller being allowed to proceed.
3. IF the Ai_Slot operation refuses a claim for any reason, THEN THE Room_Store SHALL leave the Room's last-call time and the Utc_Day counter unchanged, so that a refusal by one condition never consumes the other.
4. THE Ai_Slot operation SHALL be added to the Room_Store interface in `packages/core` and SHALL be exercised by the shared contract test suite (`runRoomStoreContract`) for both `MemoryRoomStore` and the DynamoDB-backed store, using the same contract.
5. THE system SHALL call the Ai_Host only when a Drawing is submitted (human or Bot_Participant); THE system SHALL NOT call the Ai_Host on a fixed timer or per brush stroke.
6. IF a Drawing is submitted for a Room while that Room's Ai_Call_Window has not elapsed, THEN THE system SHALL NOT call the Ai_Host for that Drawing, and SHALL still deliver the Drawing to all participants.
7. THE Ai_Slot operation SHALL NOT block or delay the delivery of the triggering Drawing to participants.
8. IF a Drawing's image data is not a PNG, or its pixel width or height exceeds `MAX_IMAGE_SIDE_PX`, THEN THE Bot_Service SHALL NOT claim an Ai_Slot and SHALL NOT call the Ai_Host for that Drawing, and SHALL still deliver the Drawing to all participants, so that the input size of every Bedrock call stays bounded.

---

### Requirement 5: モデルの選択と切り替え

**User Story:** As a developer, I want the Bedrock model configurable and swappable with a mock, so that local development and tests never call AWS and production can change models without a code change.

#### Acceptance Criteria

1. WHERE the environment variable `AI_MODE` is `mock`, THE system SHALL use Mock_Ai_Host, which SHALL produce deterministic, fixed comment text and SHALL make no network call.
2. WHERE the environment variable `AI_MODE` is `bedrock`, THE system SHALL use Bedrock_Ai_Host.
3. THE `local-server` application SHALL use Mock_Ai_Host regardless of any `AI_MODE` value, and all automated tests SHALL use Mock_Ai_Host or a fake Bedrock client, so that no test run calls Amazon Bedrock.
4. THE Bedrock_Ai_Host SHALL call Amazon Bedrock using the Converse API with image input.
5. THE Bedrock_Ai_Host SHALL use the Model_Id `amazon.nova-lite-v1:0` by default, and SHALL read an override from the environment variable `AI_MODEL_ID` so that the model can change without a code change.
6. THE Bedrock_Ai_Host SHALL call Amazon Bedrock only in the project's selected Region (ap-southeast-2), and SHALL NOT use a cross-Region inference profile (no `global.`, `us.`, `apac.`, or other geographic prefix on the Model_Id).
7. THE Bedrock_Ai_Host SHALL set an explicit maximum output token limit on every call.
8. THE Bedrock_Ai_Host SHALL be placed outside `packages/core` (its exact location is a design decision), so that `packages/core` keeps no dependency on an AWS SDK.
9. THE Bedrock_Ai_Host SHALL need only the permission `bedrock:InvokeModel` on the single foundation-model resource of the Model_Id in the Selected_Region, and SHALL NOT need a wildcard action, a wildcard resource, or an inference-profile resource.

---

### Requirement 6: エラー処理と機能停止

**User Story:** As the project owner, I want AI failures to degrade gracefully and to be able to turn Bedrock off quickly, so that a cost or outage incident never breaks drawing delivery.

#### Acceptance Criteria

1. IF a call to Amazon Bedrock returns `ThrottlingException`, `ModelTimeoutException`, `ServiceUnavailableException`, `InternalServerException`, `AccessDeniedException`, or any other error, THEN THE Bedrock_Ai_Host SHALL catch the error, SHALL NOT raise an unhandled exception, and SHALL report the failure to its caller as an unsuccessful result.
2. WHEN a Bedrock_Ai_Host call is unsuccessful, THE system SHALL NOT retry that call for the same Drawing, so that one slow or failing call cannot delay or duplicate delivery of the triggering Drawing.
3. THE Bedrock_Ai_Host SHALL apply a timeout to each call that is shorter than the delivery-blocking budget chosen in the design, so that a hanging Bedrock call cannot stall the room indefinitely.
4. WHERE the environment variable `AI_MODE` is not `bedrock`, THE system SHALL make no call to Amazon Bedrock, providing an operational kill switch that takes effect without a code change.
5. THE Bedrock_Ai_Host SHALL write no image data, geohash, room code, or participant identity to its logs; it MAY log the Room's internal identifier, the error type, and the call latency.

---

### Requirement 7: テスト

**User Story:** As a developer, I want automated tests for the bot and AI host logic that never call AWS, so that I can change this logic safely.

#### Acceptance Criteria

1. THE repository SHALL include Vitest tests for `Bot_Service` covering: a bot joining on first human join, a bot not joining a second time, a bot not joining a full room, a bot leaving when the last human leaves, and a bot drawing being submitted after a human drawing is accepted.
2. THE repository SHALL include Vitest tests for the Ai_Slot `Room_Store` operation, run through `runRoomStoreContract`, covering: a call within the Ai_Call_Window being refused, a call after the window elapsing being allowed, a call after the Ai_Daily_Cap is reached being refused, the counter starting again on the next Utc_Day, a refusal by the daily cap leaving the Room's window unconsumed, a refusal by the Room's window leaving the daily counter unconsumed, and two concurrent calls for the same Room resulting in exactly one allowed call.
3. THE repository SHALL include a Vitest test asserting that `AI_MODE=mock` selects `Mock_Ai_Host` and that no test in the repository imports or invokes an AWS Bedrock SDK call.
4. THE repository SHALL include Vitest tests for `Bedrock_Ai_Host` that use a fake Bedrock client, covering: a successful call producing a comment within the length limit, an unsafe-drawing response suppressing the content comment, and each error type in requirement 6.1 producing an unsuccessful result without throwing.
5. THE repository SHALL include property-based tests, each run at least 100 times, asserting that for any sequence of concurrent Ai_Slot claim attempts, at most one claim per Ai_Call_Window succeeds for one Room and at most Ai_Daily_Cap claims succeed per Utc_Day across all Rooms.
6. THE repository SHALL include a property-based test, run at least 100 times, asserting that for any sequence of messages handled through the bot-enabled services, no `ServicePorts.send` call receives a connection ID that starts with `bot:`.
7. THE repository SHALL include a repository-level test asserting that the main entry point of `packages/core` and the sources of `apps/web` do not reference the Prepared_Drawings data module, and that the local server and the Lambda handler obtain their `RoomService` only through the bot-enabled factory.
8. THE repository SHALL include Vitest tests for requirement 3.8 and 3.9: while a Room's Game is `playing`, a Drawing of a human or of a Bot_Participant causes no Ai_Host call (a spy on Mock_Ai_Host and a fake Bedrock client both see 0 calls), no Ai_Slot claim and no `ai_comment`; a result that returns after the Game became `playing` is discarded; while the Game is `lobby` or `finished`, and in a Room without a Game, the Ai_Host works as before. The AI_Judge call of room-modes requirement 5.9 is outside these tests (room-modes requirement 14.11). The AI_Judge call of room-modes requirement 5.9 is outside these tests (room-modes requirement 14.11).

---

### Requirement 8: システム全体の1日の上限と費用

**User Story:** As the project owner, I want a system-wide daily limit on Bedrock calls, so that the Bedrock cost has a fixed ceiling no matter how many rooms are created.

#### Acceptance Criteria

1. THE Room_Store SHALL allow no more than Ai_Daily_Cap successful Ai_Slot claims per Utc_Day, counted across all Rooms and across concurrent callers.
2. THE system SHALL use 2,000 as the Ai_Daily_Cap by default, and SHALL read an override from the environment variable `AI_DAILY_CAP`; WHEN the value is not an integer from 0 to 100,000, THE system SHALL use the default.
3. THE Room_Store SHALL decide the Utc_Day from the `now` argument of the Ai_Slot operation, using UTC, so that the counter starts again at 00:00:00.000 UTC.
4. IF the Ai_Slot operation refuses a claim because the Ai_Daily_Cap is reached, THEN THE Bot_Service SHALL NOT call the Ai_Host, SHALL still submit the Bot_Drawing chosen at random from Prepared_Drawings, SHALL send no Ai_Comment, and SHALL still deliver every Drawing to all participants.
5. THE Room_Store SHALL count each successful Ai_Slot claim as one call, including a call that later fails or is throttled, and SHALL NOT refund it.
6. THE Room_Store SHALL store the Utc_Day counter without any Room identifier, participant, IP address, or location, and the DynamoDB-backed store SHALL give the counter an automatic expiry.
7. WHEN the Ai_Slot operation refuses a claim because the Ai_Daily_Cap is reached, THE Lambda handler SHALL write one log line containing the event type `ai_daily_cap_reached` and the cap value, and no Room identifier, geohash, room code, or image data.
8. WHEN `AI_MODE` is `mock`, THE system SHALL apply the same Ai_Slot rules as in `bedrock` mode, so that the bot and comment behavior is the same in both modes.

---

### Requirement 9: 画面でのコメントの表示(プレイテスト 4 で止めた。room-modes の要件 19.2)

**User Story:** As a participant (or a judge trying the app alone), I want to see the AI host's latest comment on the screen, so that I can tell the AI is working.

#### Acceptance Criteria

1. WHEN the web app receives an `ai_comment` message whose `roomId` equals the `roomId` of the Room the web app is in, THE web app SHALL show the `text` of that message as the room's latest comment on the upper screen, next to the shared board.
2. WHEN the web app receives an `ai_comment` message whose `roomId` differs from the current Room's `roomId`, or while the web app is on the Entry screen, THE web app SHALL ignore the message.
3. WHEN a newer `ai_comment` arrives for the current Room, THE web app SHALL replace the shown comment with the new one, and SHALL show only the latest comment.
4. WHEN the participant leaves the Room, the Room is left by the server, or the connection is reset, THE web app SHALL discard the comment, so that a comment of one Room is never shown in another Room.
5. THE web app SHALL show the comment on one line, with a small mark that tells the reader the comment is from the AI host (a bot), and SHALL cut a line that does not fit with an ellipsis instead of wrapping.
6. THE web app SHALL render the comment text as plain React text, never as HTML.
7. THE comment display SHALL NOT change the Phone portrait layout: the `.app` width limit (430px), the equal height of the upper and lower screens, and the scrolling of the shared board SHALL stay as they are.
8. WHILE no comment has been received for the current Room, THE web app SHALL show no comment area content (no placeholder text).