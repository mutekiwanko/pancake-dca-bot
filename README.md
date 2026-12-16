# pancake-dca-bot

**Claudeと作るPancakeSwap積立（DCA）BOT実験記**

GitHub初心者が、AI（Claude）に相談しながら、毎月5,000円の暗号資産積立を続け、運用の様子をすべて公開していく実験です。

**Binance Japan**（メインの積立・複数銘柄）と、**PancakeSwap**（自作ボットでBNB→CAKEを積立）の2つの口座で運用しています。このリポジトリには、PancakeSwap側のボット、相場アラート、日報・週報の仕組みが入っています。

> ⚠️ **これは個人の実験記録で、投資の勧誘や助言ではありません。** 暗号資産は価格が大きく動き、元本を失うことがあります。コードにはバグがあるかもしれません。真似をする場合は自己責任で、まずテストネットで試してください。

## 現在の状況

| 項目 | 状態 |
|---|---|
| フェーズ | ✅ 本番で初取引済み（0.0045 BNB → 1.426 CAKE） |
| 本番運用 | 未開始 |
| 積立額 | 月5,000円相当（予定） |
| 積立先 | Binance Japan：複数銘柄（配分は検討中）／ PancakeSwap：BNB → CAKE |
| 取引記録 | [`logs/trades.csv`](logs/trades.csv) |

## 構成

```
pancake-dca-bot/
├── bot/
│   ├── dca.mjs        # 1回分の購入を実行するスクリプト
│   ├── tokens.mjs     # 使ってよいトークンとコントラクトの許可リスト
│   ├── new-wallet.mjs # ボット専用ウォレットの作成
│   ├── diagnose.mjs   # 許可リストがチェーン上で有効かの診断（読み取りのみ）
│   └── selftest.mjs   # 安全装置のテスト（ネット不要）
├── alert/             # EMAクロスのアラート（売買はしない）
├── logs/trades.csv    # すべての取引の記録（見積もりも含む）
├── reports/           # 月次レポート
├── docs/              # ブログ記事
└── .github/workflows/
    └── safety-check.yml  # プッシュのたびに秘密情報の混入チェックとテスト
```

## 安全のための設計

- **既定はテストネット＋DRY RUN（見積もりのみ）。** 設定を2か所変えない限り、本物のお金は動きません。
- **本番の実取引には二重ロック**（`NETWORK=bsc` と `CONFIRM_MAINNET=yes`）が必要です。
- **トークンは許可リスト制。** 一覧にないトークンは、名前が似ていても受け付けません（偽トークン対策）。
- **使用許可（approve）は毎回その金額ぶんだけ。** 無制限の許可は出しません。
- **1回の金額に上限**があり、打ち間違いで大金が動かないようにしています。
- **秘密鍵は `.env` にだけ置き**、`.gitignore` でGitHubに上がらないようにしています。さらにプッシュのたびに自動チェックが走ります。

## 使い方（テストネット）

Node.js 20.6 以上が必要です。

```bash
npm install
copy .env.example .env    # Mac/Linux は cp .env.example .env
npm run check             # 安全装置のテスト
npm run dca               # 見積もりだけ（DRY RUN）
```

実際にテストネットで取引するには:

```bash
npm run new-wallet        # ボット専用ウォレットを作成（秘密鍵は .env にだけ保存、画面には出さない）
```

表示されたアドレスにフォーセットでテスト用BNBを入れ、`.env` を `DRY_RUN=false` にして `npm run dca` を実行します。

## 本番（BNB → CAKE）

```bash
copy .env.mainnet.example .env.mainnet   # 本番用の設定（GitHubには上がらない）
npm run diagnose:mainnet                 # 本番の残高と見積もりを確認（読み取りのみ）
npm run dca:mainnet                      # 既定は見積もりのみ。実取引は DRY_RUN=false と CONFIRM_MAINNET=yes の両方が必要
```

## 流動性提供（LP）: CAKE-BNB プールに預ける

積み立てた CAKE と同じ価値の BNB を、PancakeSwap V2 の CAKE-BNB プールに預けて、取引手数料（0.25% のうち 0.17%）を受け取る実験です。設定は積立ボットと同じ二重ロック（`.env.mainnet` の `DRY_RUN` / `CONFIRM_MAINNET`）を使います。

```bash
npm run lp -- status                 # 預け入れ状況と「ただ持っていた場合」との比較
npm run lp -- add --cake all         # 手持ちのCAKE全部＋同じ価値のBNBを預ける（DRY RUNなら見積もりだけ）
npm run lp -- remove --percent 100   # 全部引き出す
```

記録は [`logs/lp.csv`](logs/lp.csv) に残ります。

## おまけ：EMAクロスのアラート（売買はしない）

CAKE / BNB / BTC / NEAR / ARB / XRP / ZEC / LTC / ADA（USDT建て・15分足）で、EMA20 と EMA50 のクロスを見張って知らせるだけのツールです。価格は Binance の公開データ（APIキー不要）から取得します。**売買はしません。判断は自分で。**

```bash
copy .env.alert.example .env.alert   # 設定（Discord に送る場合は Webhook URL を入れる）
npm run alert:test                   # 通知が届くかテスト
npm run alert                        # 監視スタート（Ctrl + C で停止）
```

**パソコンを閉じても動かす場合**は、GitHub Actions（[`ema-alert.yml`](.github/workflows/ema-alert.yml)）が15分ごとにチェックして Telegram に通知します。リポジトリの Secrets に `TELEGRAM_BOT_TOKEN` と `TELEGRAM_CHAT_ID` を登録すると動き始めます（チャットIDは `npm run telegram:setup` で調べられます）。

サインの記録は [`logs/alerts.csv`](logs/alerts.csv) に残ります。

## 積立日記レポート（日報・週報）

GitHub Actions（[`report.yml`](.github/workflows/report.yml)）が、毎日21時（日本時間）に日報を Telegram に送ります。CAKE と BNB の価格・24時間/7日間の変化、ボット用ウォレットの残高、積立の累計、ウォッチ銘柄の動き、買いサイン、そのまま投稿できる短文が入ります。日曜は週報の下書き（[`docs/weekly/`](docs/weekly/)）も自動で作ります。

```bash
npm run report          # 日報をパソコンで表示（送信・保存はしない）
npm run report:weekly   # 週報の下書きを表示
```

## Binance Japan の残高（読み取り専用API・パソコンで実行）

Binance の口座用APIは、GitHub のサーバーがある地域からは使えないため、**自分のパソコン（日本）で実行**します。キーは読み取り専用のみ受け付け、残高は GitHub には記録しません（Telegram と、GitHub に上がらない `private/` フォルダだけ）。

```bash
copy .env.binance.example .env.binance   # 読み取り専用キーを入れる
npm run binance                          # 残高を表示
npm run binance:send                     # Telegram に送る（タスクスケジューラ用: binance\run-daily.cmd）
```

## ブログ

📖 **https://mutekiwanko.github.io/pancake-dca-bot/**

記事の原稿は [`docs/`](docs/) にあります。

## ライセンス

未定（公開時に決めます）
