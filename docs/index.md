---
layout: default
title: ホーム
---
{%- assign all_posts = site.pages | where_exp: "p", "p.url contains '/posts/'" | sort: "path" -%}
{%- assign series = all_posts | where: "category", "連載" -%}
{%- assign extras = all_posts | where_exp: "p", "p.category != '連載'" -%}
{%- assign weeklies = site.pages | where_exp: "p", "p.url contains '/weekly/'" | sort: "path" | reverse -%}

<section class="hero">
  <span class="eyebrow">🥞 毎月5,000円 × 自作ボット × 全部公開</span>
  <h1>Claudeと作る<br>PancakeSwap積立BOT実験記</h1>
  <p>GitHub 初心者の無敵わんこが、AI（Claude）に相談しながら、毎月5,000円の暗号資産積立を続ける記録です。メインは <strong>Pancake（旧PancakeSwap）でしかできないこと</strong>。Binance Japan の口座は現状報告として発信しています。コード・取引記録・失敗も、すべて公開しています。</p>
  <a class="btn btn-main" href="{{ '/posts/000-repository-and-security.html' | relative_url }}">第0回から読む →</a>
  <a class="btn btn-sub" href="{{ '/posts/004-what-is-pancake.html' | relative_url }}">🔰 Pancakeとは？</a>
  <a class="btn btn-sub" href="https://github.com/mutekiwanko/pancake-dca-bot/blob/main/logs/trades.csv">📒 取引記録を見る</a>
</section>

<div class="stats">
  <div class="stat"><b>¥5,000 / 月</b><span>少額でコツコツ積立</span></div>
  <div class="stat"><b>レバレッジなし</b><span>ほぼ持ちっぱなしが基本</span></div>
  <div class="stat"><b>記録はすべて公開</b><span>コード・取引・損益も GitHub に</span></div>
</div>

<h2 class="section-title" id="posts">📚 連載</h2>
<div class="cards">
{%- for p in series %}
  <a class="card" href="{{ p.url | relative_url }}">
    {% if p.image %}<img class="card-img" src="{{ p.image | relative_url }}" alt="" loading="lazy" width="1200" height="630">{% endif %}
    <div class="card-inner">
    <span class="badge">{{ p.category }}</span>
    <h3>{{ p.title }}</h3>
    <p>{{ p.description | truncate: 80 }}</p>
    <div class="card-meta"><span>📅 {{ p.date | date: '%Y/%-m/%-d' }}</span>{% for t in p.tags limit: 3 %}<span>#{{ t }}</span>{% endfor %}</div>
    </div>
  </a>
{%- endfor %}
</div>

<h2 class="section-title">🔰 はじめての方へ・番外編</h2>
<div class="cards">
{%- for p in extras %}
  <a class="card" href="{{ p.url | relative_url }}">
    {% if p.image %}<img class="card-img" src="{{ p.image | relative_url }}" alt="" loading="lazy" width="1200" height="630">{% endif %}
    <div class="card-inner">
    <span class="badge">{{ p.category }}</span>
    <h3>{{ p.title }}</h3>
    <p>{{ p.description | truncate: 80 }}</p>
    <div class="card-meta"><span>📅 {{ p.date | date: '%Y/%-m/%-d' }}</span>{% for t in p.tags limit: 3 %}<span>#{{ t }}</span>{% endfor %}</div>
    </div>
  </a>
{%- endfor %}
</div>

<h2 class="section-title">🗓 週刊 積立日記</h2>
{% if weeklies.size > 0 %}
<div class="cards">
{%- for p in weeklies %}
  <a class="card" href="{{ p.url | relative_url }}">
    {% if p.image %}<img class="card-img" src="{{ p.image | relative_url }}" alt="" loading="lazy" width="1200" height="630">{% endif %}
    <div class="card-inner">
    <span class="badge">週報</span>
    <h3>{{ p.title }}</h3>
    <p>{{ p.description | default: 'その週の価格の動き、積立、LP の成績をまとめた週報です。' | truncate: 80 }}</p>
    <div class="card-meta"><span>📅 {{ p.date | date: '%Y/%-m/%-d' }}</span></div>
    </div>
  </a>
{%- endfor %}
</div>
{% else %}
<p>毎週日曜日に、その週の積立と LP の成績をまとめた週報を自動で作ります。最初の週報は準備中です。</p>
{% endif %}
