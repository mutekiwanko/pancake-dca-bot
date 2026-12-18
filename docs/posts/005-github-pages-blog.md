---
title: "【GitHub】初心者が、GitHub Pagesで0円ブログを作ってGoogleに登録するまで"
date: 2026-12-17
author: 無敵わんこ
layout: default
description: "GitHub Pages と Jekyll で、サーバー代0円のブログを作りました。docs フォルダで公開する方法、Google Search Console への登録、トップページと robots.txt の置き方、つまずいたところまで、手順をまとめます。"
tags: [GitHub Pages, Jekyll, Search Console, ブログ, 初心者]
category: ツール・AI
image: /assets/img/eyecatch/005.jpg
learn:
  - "GitHub Pages で0円のブログを公開する手順"
  - "Google Search Console に登録して、検索に載せる方法"
  - "トップページと robots.txt の置き方"
---

# 【GitHub】初心者が、GitHub Pagesで0円ブログを作ってGoogleに登録するまで

## はじめに

どうも、無敵わんこです。
この連載では、暗号資産の積立ボットを作って運用しています。その記録を載せているこのブログ自体も、**GitHub Pages で0円で動いています**。

GitHub を触り始めたばかりの初心者でも、AI（Claude）に聞きながらなんとか公開までたどり着けました。なので今回は番外編として、その手順を残しておきます。

この記事でやること👇

- リポジトリの `docs` フォルダをブログとして公開する
- 記事を Markdown で書いて増やす
- Google Search Console に登録して、検索に載るようにする
- `ユーザー名.github.io` のトップページと `robots.txt` を用意する

## 使ったもの

| もの | 何に使うか |
|---|---|
| GitHub Pages | GitHub が無料で用意しているホームページ置き場 |
| Jekyll（ジキル） | Markdown をブログの形の HTML に変換してくれる道具。GitHub Pages に最初から入っている |
| GitHub Desktop | コマンドを打たずに GitHub へアップロードできるアプリ |
| Google Search Console | Google の検索にサイトを登録・確認するための無料ツール |

Jekyll は GitHub が自動で動かしてくれます。なので、**自分の PC には何もインストールしなくて大丈夫**でした。ここが初心者にはかなりありがたいです。

## 作成手順

### 1. フォルダ構成

ボットのコードと同じリポジトリの中に `docs` フォルダを作って、そこをブログ用にしました。

```text
pancake-dca-bot/
├── bot/            ← ボットのコード
├── logs/           ← 取引の記録
└── docs/           ← ★ここがブログ
    ├── _config.yml ← ブログ全体の設定
    ├── index.md    ← トップページ
    └── posts/      ← 記事を入れるフォルダ
        ├── 000-repository-and-security.md
        └── 001-first-real-swap.md
```

コードと記事が同じ場所にあるので、「記事で紹介したコードがすぐ横にある」状態になります。これはわりと気に入っています。

### 2. `_config.yml` を書く

ブログ全体の設定ファイルです。

```yaml
title: Claudeと作るPancakeSwap積立BOT実験記
description: GitHub初心者の無敵わんこが、AIと一緒に積立ボットを作って運用する記録
author: 無敵わんこ
lang: ja
theme: jekyll-theme-cayman   # 見た目（テーマ）
url: https://mutekiwanko.github.io
baseurl: /pancake-dca-bot    # リポジトリ名
plugins:
  - jekyll-sitemap           # サイトマップを自動で作る
  - jekyll-seo-tag           # 検索向けの情報を自動で入れる
```

ポイントは3つです。

- `theme` を1行書くだけで、それっぽい見た目になる
- `baseurl` にはリポジトリ名を書く。ここを間違えると、CSS が読み込まれなくて真っ白なページになるらしい
- `jekyll-sitemap` を入れておくと、Google に渡す**サイトマップ（記事の一覧表）が勝手にできる**

### 3. 記事を書く

記事は Markdown（`#` で見出し、`-` で箇条書き、みたいな書き方）で書きます。
ファイルの一番上に、こんな「前置き（front matter）」を付けます。

```markdown
---
title: "【第1回】本番で300円分のCAKEを買ってみた"
date: 2026-12-15
author: 無敵わんこ
layout: default
description: "検索結果に表示される説明文"
---

# 【第1回】本番で300円分のCAKEを買ってみた

ここから本文…
```

`layout: default` を書き忘れると、テーマの見た目が付かずに素の文字だけになります（なりました）。

トップページの `index.md` には、記事へのリンクを並べるだけです。

```markdown
- [第1回：本番で300円分のCAKEを買ってみた](posts/001-first-real-swap.md)
```

リンク先は `.md` のままで OK です。公開するときに `.html` へ自動で直してくれます。

## デプロイする（公開する）

GitHub のリポジトリ画面で、次のように設定します。

1. **Settings** → 左メニューの **Pages**
2. **Source** を「Deploy from a branch」にする
3. **Branch** を `main`、フォルダを **`/docs`** にして **Save**

1〜2分待つと、`https://ユーザー名.github.io/リポジトリ名/` でブログが見られるようになります。
あとは記事を書いて GitHub Desktop で Commit → Push するだけで、毎回自動で更新されます。

> リポジトリは Public（公開）なので、ブログ以外のファイルも全部見えます。秘密鍵や API キーなどの「合言葉」が入ったファイルは、`.gitignore` で絶対にアップロードされないようにしておきましょう。このリポジトリでは、さらに gitleaks という道具で、Push のたびに秘密情報が混ざっていないか自動でチェックしています（→ [第0回](000-repository-and-security.md)）。
{: .box-warn}

## Google に登録する（Search Console）

公開しただけだと、Google の検索にはなかなか載りません。そこで Search Console に登録しました。

### 1. プロパティを追加する

Search Console で「URL プレフィックス」を選び、ブログの URL を入れます。

```text
https://mutekiwanko.github.io/pancake-dca-bot/
```

### 2. 所有者の確認

「HTML ファイル」という方法を選ぶと、`googleXXXXXXXX.html` というファイルがダウンロードできます。
これを **`docs` フォルダにそのまま入れて Push** し、Search Console で「確認」を押せば完了です。

このファイルは**消すと確認が外れる**ので、ずっと置いたままにします。

### 3. サイトマップを送る

`jekyll-sitemap` が作ってくれたサイトマップの場所を、「サイトマップ」の画面で送ります。

```text
https://mutekiwanko.github.io/pancake-dca-bot/sitemap.xml
```

## トップページと robots.txt を置く

ここで1つ問題がありました。

`robots.txt`（検索エンジン向けの案内ファイル）や、広告用の `ads.txt` は、**ドメインの一番上**（`https://mutekiwanko.github.io/robots.txt`）に置く決まりです。でも、今のブログは `/pancake-dca-bot/` という**下の階層**にあります。

解決方法はかんたんで、**`ユーザー名.github.io` という名前のリポジトリをもう1つ作る**だけです。このリポジトリは特別扱いされて、ドメインの一番上として公開されます。

```text
mutekiwanko.github.io/   ← 新しく作ったリポジトリ
├── index.html           ← トップページ（ブログへの案内）
├── robots.txt
└── .nojekyll            ← Jekyll を使わない、という印（空のファイル）
```

`robots.txt` の中身はこれだけです。

```text
User-agent: *
Allow: /

Sitemap: https://mutekiwanko.github.io/pancake-dca-bot/sitemap.xml
```

「全部見ていいよ。サイトマップはここだよ」と Google に伝えています。

元のブログ（`/pancake-dca-bot/`）は、**今までどおりのアドレスで見られます**。トップページのリポジトリを作っても、ほかのリポジトリのページには影響しませんでした。

## つまずいたところ

正直に書いておきます。

- **サイトマップを送ったら「取得できませんでした」と出た**
  → 送った直後は、よくあることらしいです。1〜2日待てば読み込まれます。焦って何度も送り直さなくて大丈夫でした
- **コミット履歴に本名とメールアドレスが残っていた**
  → GitHub の設定で「メールアドレスを公開しない」をオンにしました。過去の履歴も書き換えて、公開用の名前（無敵わんこ）とダミーのアドレスにそろえました。**Public リポジトリは、コミットした人の名前やメールも見られる**ので、最初に設定しておくのがおすすめです
- **自動で作った週報のリンクが、記事の前置き（front matter）の中に入ってしまった**
  → `---` の位置を間違えて判定していたのが原因でした。Claude に直してもらいました

## できたもの

- ブログ：<https://mutekiwanko.github.io/pancake-dca-bot/>
- トップページ：<https://mutekiwanko.github.io/>
- ソースコード（このブログの中身も全部）：<https://github.com/mutekiwanko/pancake-dca-bot>

かかったお金は **0円** です。

## おわりに

「ブログを作るなら WordPress かな」と思っていました。でも、コードと記録を一緒に見せたいなら、GitHub Pages はかなり相性がいいです。

Markdown で書いて Push するだけ。サーバーの管理もいらない。初心者でも、AI に聞きながらなら1日で形になりました。

次はいよいよ、記事の数を増やしていきます。

## 参考にしたもの

- [GitHub Pages サイトの公開元を設定する（GitHub Docs）](https://docs.github.com/ja/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
- [GitHub Pages と Jekyll について（GitHub Docs）](https://docs.github.com/ja/pages/setting-up-a-github-pages-site-with-jekyll/about-github-pages-and-jekyll)
- [Search Console ヘルプ](https://support.google.com/webmasters/)

---

### この連載の記事

- [Pancake（旧PancakeSwap）とは？初心者向けガイド](004-what-is-pancake.md)
- [第0回：GitHub初心者がClaudeに聞きながら、積立BOTの「土台」を作った](000-repository-and-security.md)
- [第1回：本番で300円分のCAKEを買ってみた](001-first-real-swap.md)
- [第2回：売買サインを検証したら「ほぼ持ちっぱなし」になった](002-alert-backtest-two-accounts.md)
- [第3回：650円で「流動性提供（LP）」をやってみた](003-first-liquidity.md)

🐶 **毎日の積立日記は X で発信中**：[@super_neet_30](https://x.com/super_neet_30)　／　📝 **初心者向けのやさしい解説は Note で**：[note.com/superwanko](https://note.com/superwanko)

---

*このブログのコードと取引記録は、すべて [GitHub](https://github.com/mutekiwanko/pancake-dca-bot) で公開しています。*
