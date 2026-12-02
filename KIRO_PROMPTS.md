# Kiro で流すプロンプト集

> **Note (December 2026):** this file is the planning prompt set we wrote before building (in Japanese). It is kept as a record of how we started with Kiro. The specs in `.kiro/specs/` changed a lot after play-testing, so they are the source of truth for what the app does; some ideas in the prompts below were never built. See [docs/how-we-used-kiro.md](docs/how-we-used-kiro.md).

## 使い方

1. Kiro で `Kiroween` フォルダ(このリポジトリ)を開く(`.kiro/steering/` の4ファイルが自動で読み込まれる)
2. 下の **Spec 1 → 2 → 3 …** の順に、Kiro のチャットで **Spec モード**を選んで貼り付ける
3. Kiro が `requirements.md` → `design.md` → `tasks.md` を作るので、各段階で読んで OK を出す
4. `tasks.md` のタスクを順に実行する。1つの Spec が終わって動作確認できたら次へ
5. 応募時に `.kiro/` フォルダごと公開する(spec・steering・hooks を使ったことが審査で見える)

> AWS のアップグレードが済むまでは **Spec 1・2** だけで進められる(AWS 不要)。

---

## Spec 0: リポジトリと CI/CD の土台(担当: B さん。初日に最初に流す)

```
Spec を作ってください。名前は「repo-and-ci」。

目的: 3人で並行して開発できる土台を作る。

要件:
- npm workspaces のモノレポの空の骨組み(structure.md の通り)。TypeScript、ESLint、Prettier、Vitest を共通設定にする
- packages/core に WebSocket のメッセージ型だけを先に定義する(部屋一覧、参加、退出、絵の送信、AI のコメント・お題・カード、エラー)。3人の作業の約束ごとになるので、型の一覧を README に表で書く
- LICENSE(MIT)は作成済みなので変更しない
- .gitignore を作る。ただし .kiro/ は絶対に無視しない
- GitHub Actions:
  - pull request ごと: lint、型チェック、Vitest、infra の cdk synth
  - main へのマージ後: CDK のデプロイと画面のビルド・アップロード(AWS の準備ができるまでは無効にしておく)
  - AWS への認証は GitHub OIDC の IAM ロールで行い、アクセスキーを保存しない。ロールは infra 内の別スタックで作り、このリポジトリの main ブランチだけが使えるよう条件を付ける
- .github/pull_request_template.md(何を変えたか、どの Spec・タスクか、動作確認の方法)
- CODEOWNERS(packages/core と .kiro/steering は3人全員のレビュー対象にする)

完了の条件: pull request を出すと CI が動いて緑になる。
```

---

## Spec 1: ローカル試作(部屋一覧 → 参加 → 絵の同期)

```
Spec を作ってください。名前は「local-prototype」。

目的: AWS を使わずに、スマホ2台で「近くの部屋が一覧に出る → 部屋に入る → 手描きの絵が相手の画面に出る」までを動かす。

要件:
- steering の structure.md の通りにモノレポ(npm workspaces)を作る。apps/web, apps/local-server, packages/core
- 画面はスマホ縦向き専用で、上下2画面のレイアウトにする
  - 上の画面: 共有ボード(部屋の全員が送った絵が並ぶ。誰の絵か分かるよう色付きの名札アイコンを付ける)
  - 下の画面: 自分の描画キャンバス(ペン3色、太さ2種類、消しゴム、全消し、送信ボタン)
  - 文字入力欄は作らない
- 最初の画面で位置情報の許可を求め、取れたら geohash 6文字に丸めてサーバーに送り、近くの部屋の一覧を表示する
  - 位置情報が取れない・断られた場合は「部屋番号(4桁)で参加」と「新しい部屋を作る」を出す
- 部屋を作ると4桁の部屋番号が発行される。参加者には自動でランダムな色とアイコン(動物など)が割り当てられる。名前の入力はない
- 絵は 512px 以下に縮小した PNG で送る
- WebSocket のメッセージ型は packages/core に定義し、画面とサーバーで共有する
- 部屋のロジックは packages/core に置き、保存先は interface にしてメモリ実装を作る(後で DynamoDB 実装に差し替える)
- 同じ LAN のスマホから試せるよう、開発サーバーは 0.0.0.0 で待ち受ける。スマホの位置情報は HTTPS が必要なので、ローカルでも HTTPS で開ける方法を用意する(例: Vite の basicSsl プラグイン)
- core の部屋ロジックと geohash の近傍検索に Vitest のテストを書く

完了の条件: PC とスマホ(または2台のスマホ)で、同じ部屋に入って描いた絵がお互いの上の画面に表示される。
```

---

## Spec 2: AI 司会者とボット参加者(まずはモック)

```
Spec を作ってください。名前は「ai-facilitator」。

目的: 部屋に集まった絵を AI 司会者が読み取り、場を盛り上げるコメントやお題を出す。審査員が1人でも試せるようにボット参加者を入れる。

要件:
- packages/core に AI の interface を作る。入力は部屋の最近の絵(画像と描いた人の識別子)、出力は次のどれか:
  - comment: 共通点の指摘やほめ言葉(例: 「🐱 2人とも猫を描いていますね!」)
  - mission: お題(例: 「みんなで1つの家を描こう。屋根は赤の人!」)
  - card: 部屋を出る人への一言(交換カード用)
- 出力は JSON で、日本語40文字以内、やさしい言葉。言語が分からない人のために絵文字を必ず1つ付ける
- まずはモック実装(絵の枚数などから固定の文を返す)で全体を動かす。AI_MODE=mock
- Bedrock 実装は Converse API の画像入力を使う。モデル ID は環境変数 BEDROCK_MODEL_ID で指定。AI_MODE=bedrock で切り替え
  - プロンプトには「不適切な絵には触れず、穏やかに別の話題を出す」「個人を特定する内容を言わない」を入れる
  - 呼び出しは「絵が送られたとき」、かつ部屋ごとに最短20秒に1回まで
- 上の画面に AI 司会者のキャラクター(博士風、オリジナルデザイン)を表示し、吹き出しでコメントを出す
- 協力お題: お題が出たら、全員の絵を1枚のキャンバスに重ねて表示するモードにする
- ボット参加者: 部屋の人数が1人のとき、30秒後にボットが2人入る。ボットは用意した絵(SVG を数枚)を時間差で送る
- 部屋を出るときに交換カード(自分の最初の絵 + AI の一言 + 日付)を画像として保存できる
- 画面上・コード上に他社の商標や名称を使わない(NG 語の一覧は `.kiro/steering/trademark-terms.md`)

完了の条件: 1台だけで部屋を作り、ボットが入ってきて、AI(モック)のコメントとお題が出て、交換カードを保存できる。
```

---

## Spec 3: AWS へのデプロイ

> AWS のアップグレードが終わってから。先に、AWS Settings > View all projects > Overview > Additional Info > Region で **Region を確認**しておく。

```
Spec を作ってください。名前は「aws-deploy」。

目的: Spec 1・2 で作ったものを AWS に載せ、インターネット上で動かす。

要件:
- infra/ に AWS CDK(TypeScript)でスタックを作る。すべてプロジェクトの選択 Region に作る(aws-starter-rules.md に従う)
- 構成:
  - 画面: S3(非公開)+ CloudFront(OAC)
  - リアルタイム: API Gateway WebSocket API + Lambda(Node.js)。$connect / $disconnect / $default と必要なルート
  - 保存: DynamoDB。部屋・接続・絵のメタデータ。TTL で3時間後に自動削除。geohash で部屋を探せるよう GSI を付ける
  - 絵の画像: 32KB を超える場合は S3 の署名付き URL でアップロードし、キーだけを WebSocket で送る。S3 にもライフサイクルで1日後削除
  - AI: Bedrock の Converse API。Lambda の IAM ロールは使うモデルの InvokeModel だけを許可する(最小権限)
- backend/lambdas は packages/core を呼ぶだけの薄い層にし、保存先は DynamoDB 実装に差し替える
- 接続元 IP はハッシュ化して比較にだけ使い、そのまま保存しない
- WebSocket に簡単な流量制限を付ける(API Gateway のスロットリング)
- デプロイ手順と削除手順(cdk destroy)を docs/deploy.md に書く
- 費用の目安と、使わないときに止める方法も docs/deploy.md に書く

完了の条件: CloudFront の URL をスマホ2台で開き、Spec 1・2 の体験が AI_MODE=bedrock で動く。
```

---

## Spec 4: 仕上げ(見た目・デモ・審査向け)

```
Spec を作ってください。名前は「polish-and-demo」。

目的: 動画撮影と審査に向けて仕上げる。

要件:
- 見た目: 上下2画面を「折りたたみ型の携帯ゲーム機」風にしたオリジナルの枠デザイン(実在製品の形やロゴは真似しない)
- ハロウィン夜モード: 色をオレンジと紫に切り替え、ボットとスタンプをおばけ・かぼちゃにする(Kiroween 向けの切り替え)
- 部屋に入ったとき・絵が届いたときの小さなアニメーション(音は鳴らさない)
- 審査員向けの「デモモード」ボタン: 位置情報なしで、ボット入りの部屋にすぐ入れる
- 計測: 部屋ごとに「最初の絵が届くまでの秒数」「参加人数」「送られた絵の数」を記録し、部屋を出るときに表示する(勉強会で実際に使って数字を動画に入れるため)
- docs/demo-script.md に3分の動画台本を書く(課題 → 体験 → AI 司会 → 実際の勉強会での数字 → Kiro の使い方)
- README.md に、作品の説明、Kiro の spec / steering / hooks をどう使ったか、ローカルでの起動方法を書く

完了の条件: デモモードで1台でも全機能を見せられ、README とデモ台本がそろっている。
```

---

## Hooks(Kiro の「Agent Hooks」画面で作る)

Kiro のサイドバーの Agent Hooks で「+」を押し、次の文を貼ると hook が作られる。

**1. 保存時にテストを実行**

```
packages/core 以下の .ts ファイルが保存されたら、関係する Vitest のテストを実行し、失敗したら原因と直し方を説明してください。
```

**2. メッセージ型を変えたら両側を確認**

```
packages/core のメッセージ型の定義ファイルが保存されたら、apps/web・apps/local-server・backend/lambdas のうち、変更した型を使っている箇所が型エラーになっていないか確認し、必要なら直してください。
```

**3. 商標チェック**

```
apps/web 以下のファイルや README.md、docs/ 以下が保存されたら、他社の製品名・ゲーム名・機能名(`.kiro/steering/trademark-terms.md` の NG 語の一覧にあるもの)が画面上の文言や説明文に含まれていないか確認し、含まれていれば一般的な言葉への言い換えを提案してください。
```

**4. AI プロンプトの安全確認**

```
AI 司会者のプロンプトを定義しているファイルが保存されたら、「不適切な絵に反応しない」「個人を特定しない」「40文字以内」「絵文字を1つ付ける」の4つの指示が残っているか確認してください。
```

---

## 困ったときに貼るプロンプト

**スマホで位置情報が取れない**

```
スマホで位置情報の許可が出ない、または取得に失敗します。HTTPS で開いているか、エラーの種類(PERMISSION_DENIED / POSITION_UNAVAILABLE / TIMEOUT)ごとに画面に何を出すべきかを確認し、部屋番号での参加に自然に切り替わるように直してください。
```

**AWS で突然 Access Denied になる**

```
これまで動いていた AWS の操作で Access Denied が出るようになりました。aws-starter-rules.md に従って、プランの状態(aws freetier get-account-plan-state)、使えるサービス、支出上限の可能性を順に確認してください。
```

**Bedrock のモデルが使えない**

```
Bedrock の呼び出しが失敗します。選択 Region で使えるモデルの一覧を確認し、画像入力に対応した軽くて安いモデルを提案して、BEDROCK_MODEL_ID を差し替えてください。
```
