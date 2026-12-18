---
layout: default
title: ホーム
---
{%- assign posts = site.pages | where_exp: "p", "p.url contains '/posts/'" -%}
{%- assign weeklies = site.pages | where_exp: "p", "p.url contains '/weekly/'" -%}
{%- assign all = posts | concat: weeklies | sort: "date" | reverse -%}
{%- assign st = site.data.status -%}

<section class="hero">
  <span class="eyebrow">🥞 毎月5,000円 × 自作ボット × 全部公開</span>
  <h1>DeFiの積立を、<br>AIと作ったボットで、ぜんぶ公開。</h1>
  <p>GitHub 初心者の無敵わんこが、AI（Claude）に相談しながら作ったボットで、毎月5,000円の暗号資産を積み立てる実験ブログです。国内の取引所の「次の一歩」として、Pancake（旧PancakeSwap）でしかできないことを少額で試して、数字も失敗談も記録しています。</p>
  <a class="btn btn-main" href="#start">はじめての方へ →</a>
  <a class="btn btn-sub" href="https://github.com/mutekiwanko/pancake-dca-bot/blob/main/logs/trades.csv">📒 取引の記録を見る</a>
</section>

<div class="stats">
  <div class="stat"><span>積立の回数</span><b>{{ st.buys | default: 0 }}回</b><small>{% if st.first_buy %}{{ st.first_buy | date: '%Y/%-m/%-d' }}から{% endif %}</small></div>
  <div class="stat"><span>使ったBNB（合計）</span><b>{{ st.bnb_in | default: 0 }}</b><small>BNB</small></div>
  <div class="stat"><span>買ったCAKE（合計）</span><b>{{ st.cake_out | default: 0 }}</b><small>CAKE</small></div>
  <div class="stat"><span>記事の数</span><b>{{ all.size }}本</b><small>週報をふくむ</small></div>
</div>
<p class="stats-note">{% if st.updated_jst %}{{ st.updated_jst | date: '%Y/%-m/%-d' }} 更新。{% endif %}数字はボットの取引記録から、毎日自動で集計しています。</p>

<h2 class="section-title" id="start">はじめての方へ<small>この順番で読むとわかりやすいです</small></h2>
<div class="steps">
  <a class="step" href="{{ '/posts/004-what-is-pancake.html' | relative_url }}"><b>Pancakeってなに？</b><span>名前の変更、できること、日本から使うときの注意点</span></a>
  <a class="step" href="{{ '/posts/000-repository-and-security.html' | relative_url }}"><b>準備と安全対策</b><span>ボットの置き場所づくりと、秘密を守る設定</span></a>
  <a class="step" href="{{ '/posts/001-first-real-swap.html' | relative_url }}"><b>はじめての積立</b><span>約300円分の CAKE をボットで買ってみた</span></a>
</div>

<h2 class="section-title" id="posts">新着記事</h2>
<div class="cards">
{%- for p in all limit: 6 %}{% include card.html p=p %}{% endfor %}
</div>

{%- assign cats = "積立日記,DeFi実験,入門,ツール・AI" | split: "," -%}
{%- assign cat_notes = "毎回の積立と、その週の成績|LP や Syrup Pool など、Pancake でしかできないこと|仮想通貨や DeFi の基本を、やさしく|ボットやブログを作った道具の話" | split: "|" -%}
{%- for c in cats %}
{%- assign items = all | where: "category", c -%}
{%- if items.size > 0 %}
<h2 class="section-title" id="cat-{{ c }}">{{ c }}<small>{{ cat_notes[forloop.index0] }}</small></h2>
<div class="cards">
{%- for p in items %}{% include card.html p=p %}{% endfor %}
</div>
{%- endif %}
{%- endfor %}

<h2 class="section-title" id="profile">プロフィール</h2>
<div class="profile-box">
  <div class="avatar">🐶</div>
  <div>
    <h3>無敵わんこ</h3>
    <p>GitHub 初心者のニート。プログラミングはほぼできませんが、AI（Claude）に聞きながら、積立ボットとこのブログを作りました。レバレッジは使わず、少額で「ほぼ持ちっぱなし」が基本方針です。</p>
    <p><a href="https://x.com/super_neet_30">X @super_neet_30</a>（毎日の積立日記）　<a href="https://note.com/superwanko">note</a>（やさしい解説）　<a href="https://github.com/mutekiwanko/pancake-dca-bot">GitHub</a>（コードと記録）</p>
  </div>
</div>
