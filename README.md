# Zatubaku · ザツバク

雑学を、バクバク。空に浮かぶ雑学を選び、マレーバクと一緒に集める日本語の知識共有サービスです。開発元は Batako Studio です。記事本文と操作要素は通常の HTML で構成し、Viwelta の要素選択や読み上げで検証できるようにしています。

Viwelta を使うときは、覗き見から「記事ページで読む」を選んでください。記事ページでは本文を `#trivia-body` で選択できます。拡張のパネルと非表示機能がページに追加するスタイルを許可するため、CSP はインラインスタイルを許可しています。スクリプトは同一オリジンと Turnstile に制限しています。

## ローカル開発

Node.js 24 と npm を使用します。

```sh
npm ci
npm run db:migrate
npm run db:seed
npm run dev
```

[http://localhost:5173](http://localhost:5173/) で、8件の出典付き雑学を使ったゲスト閲覧を試せます。雲はそれぞれの方向と速さで夜空を通り過ぎます。雲を選ぶとバクが背中側から顔を出し、「ぱくっ」を押すと雲が霧散します。食べた雑学は「お腹のなか」から読み返したり、「空に浮かべる」で夜空へ送り出したりできます。端末で動きの軽減を選んでいる場合は、雲を移動させず時間で入れ替えます。ゲスト履歴は端末に保存されます。ログイン済みの場合は「お腹のなか」から、端末に残っている履歴を最大50件ずつ任意で取り込めます。

```sh
npm run check
npm run build
npm test
npm run test:worker
npm audit --audit-level=moderate
```

`npm run test:worker` は本番用にビルドした Worker を隔離したローカル環境で起動し、投稿・通報による公開制限・権利侵害の申出・管理者権限を確認します。D1 はテストごとに作成し、Turnstile の応答はテスト内で再現します。本番の認証情報や Cloudflare アカウントは不要です。

DBスキーマは `worker/schema.ts`、マイグレーションは `db/migrations/` にあります。ローカルDBを初期化し直すには `npm run db:reset` を実行します。この操作はローカルD1のデータを削除し、マイグレーションとシードを順に適用します。

| コマンド | 対象 |
| --- | --- |
| `npm run db:seed` | ローカルの認証器マスターと初期の雑学データ |
| `npm run db:seed:remote` | リモートの認証器マスターと初期の雑学データ |
| `npm run db:seed:passkey-authenticators` | ローカルの認証器マスターのみ |
| `npm run db:seed:passkey-authenticators:remote` | リモートの認証器マスターのみ |

認証器マスターは `db/seeds/passkey_authenticators.sql` で管理します。再実行するとマスター全体が一括で置き換わり、シードから削除した項目はDBからも削除されます。登録済みのパスキー名はそのままです。

## 認証とBot対策

ローカルで認証を試す場合は `.dev.vars.example` を `.dev.vars` にコピーし、以下を設定して開発サーバーを再起動します。

| 設定 | 用途 |
| --- | --- |
| `APP_ORIGIN` | サービスのオリジン。ローカルは `http://localhost:5173` |
| `BETTER_AUTH_SECRET` | 十分なエントロピーのある32文字以上の秘密値。例 `openssl rand -hex 32` |
| `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET` | Google OAuth ウェブアプリの認証情報。ローカルのコールバックは `http://localhost:5173/api/auth/callback/google` |
| `RESEND_API_KEY` | Resendの送信キー。本番ではWorkers Secretsに登録 |
| `MAIL_FROM` | Resendで確認済みの送信ドメインを使う送信元メールアドレス |
| `MAIL_REPLY_TO` | 返信先メールアドレス |
| `REGISTRATION_MAIL_HOURLY_LIMIT` | 確認メールのサービス全体の直近1時間あたりの送信上限。既定値は100。0でメール登録の送信を停止 |
| `TURNSTILE_SITE_KEY`、`TURNSTILE_SECRET` | 確認コードの初回送信・再送、通報、権利侵害の申出で使用するサイトキーと秘密鍵。ウィジェットでサービスのホスト名を許可 |
| `ADMIN_USER_EMAILS` | 管理者の認証済みメールアドレスをカンマ区切りで指定。大文字・小文字は区別しない |

メールアドレスで新規登録する場合は、Resendで送信した6桁の確認コードで所有を確認し、パスキーを登録するとログインできます。確認コードの有効期限は5分、登録専用の有効期限は10分です。ログインにはGoogleまたは登録済みパスキーを使います。Google で初回ログインした後、アカウント画面からパスキーを登録できます。登録には最近のログインが必要です。Touch ID / Face ID の利用可否は端末と認証器によって異なります。アカウント間でのOAuth自動リンクは無効です。Googleとの連携に必要な認証後、OAuthトークンを永続化しません。管理者にするアカウントの認証済みメールアドレスを、ローカルでは `.dev.vars`、本番では Workers Secrets の `ADMIN_USER_EMAILS` に設定します。

登録済みのパスキーを使えない場合は、ログイン画面の「パスキーを利用できない方」から復旧できます。登録済みの認証済みメールアドレスを確認し、10分以内に新しいパスキーを登録します。復旧すると以前のログインセッションは終了し、既存のパスキーはアカウント画面から管理できます。復旧にも新規登録と共通のTurnstile、Resend、送信上限が適用されます。

通常通報はログイン、登録後24時間の経過、Turnstileの確認が必要です。投稿・通報の新規作成はそれぞれ過去24時間で5件までです。通常通報は1件で72時間後、2件で2件目から24時間後、3件目で即時に非公開となり、既存の期限は延長しません。重大な理由の通報は即時です。通報されている投稿の編集は管理者の判断まで停止します。削除は論理削除で、確定した公開制限や通報を再投稿で回避しにくくするため正規化したタイトルと本文の一致を照合します。言い換えた転載や、複数人を装う行為への対策は、Turnstile、登録後の待機、上限、管理画面での確認を組み合わせます。

管理画面で通報を却下できます。投稿の公開期限も解除する場合は、その投稿の「再公開・通報を解除」を選びます。停止すると該当ユーザーのセッションが削除されます。権利侵害の申出は管理画面で確認でき、対応完了後に連絡先とともに削除できます。受信確認と調査には運営者の対応が必要です。

## AI下書き

Cron は UTC 00:13、08:13、16:13 に起動します。管理画面から AI 下書き生成を有効にすると、あらかじめ URL と事実を確認した題材から1回に最大1件を下書き保存します。実行枠と題材を D1 に記録し、重複実行と無限リトライを避けます。入力は確認済みの短い事実、出力は最大360トークンです。モデルは Granite 4.0 H Micro を使用します。外部サイトの自動取得は行わず、管理者が表示される情報源と本文の一致、既存記事との内容の重複を確認してから公開します。

初期の題材は3件です。使い切ったあとはコードに確認済みの題材を追加するまで生成を停止します。ローカル開発ではリモートバインディングを無効にしています。本番でも生成スイッチは初期状態でオフです。Workers Free で運用し、アカウント全体で無料枠を使い切った場合には Cloudflare 側で追加の処理が拒否されます。[モデルの仕様](https://developers.cloudflare.com/workers-ai/models/granite-4.0-h-micro/) · [Workers AI の無料枠](https://developers.cloudflare.com/workers-ai/platform/pricing/)

## 本番公開前

1. Cloudflare の Workers Free を使用し、本番用 D1 を作成してください。`wrangler.jsonc` のD1バインディングに本番DBのIDを設定し、`npm run db:migrate:remote` でスキーマを適用した後、`npm run db:seed:remote` で初期データを投入します。
2. 本番用の `APP_ORIGIN` を設定します。予定ドメインを使う場合は `https://zatubaku.batako.net` です。Google に同じオリジンの `/api/auth/callback/google` を登録し、Turnstile の許可ホスト名も一致させます。秘密値は `npx wrangler secret put <名前>` で登録します。メール登録を有効にする場合は `npx wrangler secret put RESEND_API_KEY` と `MAIL_FROM`、`MAIL_REPLY_TO` の設定が必要です。開発用のクライアント情報と本番用の認証情報は分けてください。
3. カスタムドメインを設定し、`npm run deploy` を実行します。Google の実アカウント、パスキーを使う各端末、Turnstile、管理者による申出確認、Viwelta の本番動作を確認してください。権利侵害の申出を確認する担当者・確認頻度と、アプリ内に掲載した規約・プライバシーポリシーの文面も公開前に確認します。

Workers Free は1日10万件の Workers リクエスト、D1は1日500万行の読み取り・10万行の書き込み、Workers AIは1日1万 Neurons が無料枠です。静的アセットは直接配信し、公開APIは最大12件のカードを返します。公開APIは雲の手持ちが少なくなったときにだけ次のページを取得します。公開経路は同じ公開条件を使用します。キャッシュは抑止し、覗き見のたびに詳細を再取得します。Workers のIP単位の制限は地域ごとの概算です。投稿・通報の件数上限は D1 が更新時に判定します。[Workers の料金](https://developers.cloudflare.com/workers/platform/pricing/) · [D1 の料金](https://developers.cloudflare.com/d1/platform/pricing/) · [Workers AI の料金](https://developers.cloudflare.com/workers-ai/platform/pricing/) · [Workers のレート制限](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) · [Turnstile のプラン](https://developers.cloudflare.com/turnstile/plans/)

公開を想定したリポジトリです。秘密情報、本番データ、ログは追加しないでください。環境変数のサンプルは秘密値を空欄にし、実際の値はローカルの `.dev.vars` と Cloudflare Secrets に保存します。GitHub Actions では Gitleaks で Git 履歴を検査し、検出内容をマスクします。CI の検査は push やプルリクエストの後に実行されます。ライセンス、名称・ロゴの利用条件は今後決定します。

## お問い合わせ

フッターとプライバシーポリシーから、ログイン不要の問い合わせフォームを開けます。
問い合わせはD1に保存され、管理者は運用管理画面で確認・対応済みへの変更・未対応への差し戻しができます。返信は表示されたメールアドレスから行います。対応済みの問い合わせは確認後に削除できます。

利用にはDBマイグレーションの適用と、既存のメール送信設定、Turnstile設定、`ADMIN_USER_EMAILS`の設定が必要です。
通知メールは`ADMIN_USER_EMAILS`に設定した管理者全員へ送信し、受付番号・日時・管理画面へのリンクを含みます。通知失敗時も問い合わせは保持し、15分ごとの定期処理で受付から23時間以内に最大5回まで送信を試みます。Resendの冪等キーで再送時の重複を抑えます。通知状態は管理画面に表示します。

送信制限は同一メールアドレスで60秒間隔・1時間5件、同一IPで1時間10件、全体で1時間100件です。D1のトランザクションで検証し、制限用のメールアドレス・IPのハッシュは1時間経過後の定期処理で削除します。

問い合わせの統合テストは、ビルド後に `node --test test/inquiries.integration.mjs` で実行できます。隔離したローカルDBと外部サービスのモックを使用します。

権利侵害の申出も、新規受付時に管理者全員へ通知します。通知内容・再試行の条件はお問い合わせと共通です。既存の申出は遡って通知しません。管理画面で通知状態を確認できます。
