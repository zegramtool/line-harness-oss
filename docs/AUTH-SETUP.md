# 管理画面の認証機能（Googleログイン・パスキー・Cloudflare Access）セットアップガイド

管理画面のログイン方法は、従来の「APIキー入力」に加えて以下に対応しています。

1. **Google ログイン**（Google アカウントでワンクリックログイン）
2. **パスキーログイン**（iPhone の Face ID・Mac の Touch ID など生体認証）
3. **Cloudflare Access ログイン**（本家 OSS 互換・Cloudflare Zero Trust 連携）

PC（HttpOnly Cookie）でもスマホ（iPhone / Android Safari の Bearer セッション）でも両方そのまま使えます。

---

## 1. Google ログインを有効にする手順

### ステップ1: Google Cloud Console で OAuth クライアントを作る
1. [Google Cloud Console](https://console.cloud.google.com/) でプロジェクトを開く（新規作成でもOK）。
2. 「APIとサービス」→「OAuth 同意画面」でアプリ名（例: `L Harness`）を設定する。
3. 「認証情報」→「認証情報を作成」→「OAuth クライアント ID」を選ぶ。
4. アプリケーションの種類は **ウェブ アプリケーション** を選ぶ。
5. **承認済みのリダイレクト URI** に以下を登録する：
   ```
   https://<あなたのWorkerドメイン>/auth/google/callback
   ```
   （例: `https://tacteq-line.tacteq-re-a2f.workers.dev/auth/google/callback`）
6. 作成後に表示される **クライアント ID** と **クライアント シークレット** をメモする。

### ステップ2: GitHub Secrets に登録して Worker へ反映する
GitHub リポジトリの「Settings → Secrets and variables → Actions → Repository secrets」に以下を登録し、Actions から **Deploy Cloudflare Worker** を実行すると自動で Cloudflare Worker へ反映されます：

| 変数名 | 内容 | 必須 |
|---|---|---|
| `GOOGLE_OAUTH_CLIENT_ID` | Google Cloud で発行したクライアント ID | 必須 |
| `GOOGLE_OAUTH_CLIENT_SECRET` | Google Cloud で発行したクライアント シークレット | 必須 |
| `GOOGLE_OWNER_EMAILS` | オーナーとしてログインを許可する Google メールアドレス（カンマ区切りで複数可） | 任意（スタッフ未登録のオーナー用） |

※ 通常のスタッフは管理画面の「スタッフ管理」にメールアドレスを登録しておけば、自動的にそのスタッフ権限でログインできます。登録されていない Google アカウントはすべて拒否されます。

---

## 2. パスキー（Face ID / Touch ID）の使い方

パスキーは **`ADMIN_ORIGIN` が `https://...` で設定されていれば自動で有効**になります（追加の外部契約は不要です）。

1. まず Google ログインまたは API キーで管理画面にログインする。
2. サイドバーの **「設定」→「ログイン・パスキー」** を開く。
3. 端末名（例: `自分のiPhone`）を入力し、**「この端末のパスキーを登録」** を押す。
   - セキュリティ保護のため、ログインしてから **10分以内** に登録する必要があります。
4. 次回からログイン画面に「パスキーでログイン（顔・指紋）」ボタンが表示され、1タップでログインできます。

---

## 3. Cloudflare Access（本家 OSS 互換・オプション）

Cloudflare Zero Trust を使う場合は以下の Secret を Worker に設定します：

| 変数名 | 内容 |
|---|---|
| `ACCESS_TEAM_DOMAIN` | 例: `your-team.cloudflareaccess.com` |
| `ACCESS_AUD` | Access アプリケーションの Audience (AUD) タグ |
| `ACCESS_OWNER_EMAILS` | オーナー許可メールアドレス（カンマ区切り） |
