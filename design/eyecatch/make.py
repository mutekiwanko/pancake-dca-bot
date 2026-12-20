#!/usr/bin/env python3
"""ブログのアイキャッチ画像（1200x630）を作る。

使い方: python3 design/eyecatch/make.py            # 全部作る
        python3 design/eyecatch/make.py 004 005     # 指定した記事だけ
できた画像は docs/assets/img/eyecatch/<記事番号>.jpg に保存される。
イラストはすべてこのファイルの中で描いたオリジナル（ロゴや他人の絵は使っていない）。
"""
import subprocess, sys, tempfile, pathlib, html
from PIL import Image  # pip install pillow

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / 'docs' / 'assets' / 'img' / 'eyecatch'
CHROME = 'google-chrome'

# 記事ごとの文字とイラスト
ARTICLES = {
    '000': ('連載 第0回', 'GitHub初心者が<br>積立BOTの「土台」を<br>1時間で作ってみた', 'shield'),
    '001': ('連載 第1回', '本番で300円分の<br>CAKEを買ってみた', 'swap'),
    '002': ('連載 第2回', '売買サインを<br>検証したら<br>ほぼ持ちっぱなし<br>になった', 'chart'),
    '003': ('連載 第3回', '650円で<br>流動性提供（LP）を<br>やってみた', 'pool'),
    '004': ('入門ガイド', 'Pancake<br>（旧PancakeSwap）<br>とは？', 'pancake'),
    '005': ('番外編', 'GitHub Pagesで<br>0円ブログを<br>作ってみた', 'browser'),
    '006': ('仮想通貨 入門', '量子コンピュータで<br>ビットコインは<br>盗まれる？', 'shield'),
    'home': ('毎月5,000円 × 自作ボット', 'Claudeと作る<br>PancakeSwap<br>積立BOT実験記', 'hero'),
    'note01': ('仮想通貨', '650円で<br>DeFiの「胴元」に<br>なってみた', 'pool'),
    'note02': ('仮想通貨', 'PCを閉じても<br>24時間はたらく<br>0円の見張り番', 'phone'),
    'weekly': ('週刊 積立日記', '今週の<br>積立とLPの成績', 'calendar'),
}

def dog(x, y, s=1.0):
    """（今は使っていない）マスコット「無敵わんこ」。"""
    return f'''
<g transform="translate({x} {y}) scale({s})">
  <path d="M-78 -40 L-62 -112 L-18 -70 Z" fill="#e08a3c" stroke="#5b3a1e" stroke-width="5" stroke-linejoin="round"/>
  <path d="M78 -40 L62 -112 L18 -70 Z" fill="#e08a3c" stroke="#5b3a1e" stroke-width="5" stroke-linejoin="round"/>
  <path d="M-62 -60 L-58 -92 L-34 -70 Z" fill="#f6c99a"/>
  <path d="M62 -60 L58 -92 L34 -70 Z" fill="#f6c99a"/>
  <ellipse cx="0" cy="0" rx="98" ry="88" fill="#e08a3c" stroke="#5b3a1e" stroke-width="5"/>
  <path d="M-70 20 C-70 -10 -30 -12 0 -4 C30 -12 70 -10 70 20 C70 70 30 84 0 84 C-30 84 -70 70 -70 20 Z" fill="#fff6ea"/>
  <rect x="-74" y="-30" width="62" height="34" rx="14" fill="#23262b"/>
  <rect x="12" y="-30" width="62" height="34" rx="14" fill="#23262b"/>
  <rect x="-14" y="-22" width="28" height="7" rx="3" fill="#23262b"/>
  <path d="M-62 -24 L-40 -24" stroke="#ffffff" stroke-width="5" stroke-linecap="round" opacity=".6"/>
  <path d="M24 -24 L46 -24" stroke="#ffffff" stroke-width="5" stroke-linecap="round" opacity=".6"/>
  <ellipse cx="0" cy="22" rx="15" ry="11" fill="#3a2a1e"/>
  <path d="M0 33 L0 44 M0 44 C-8 56 -24 54 -28 44 M0 44 C8 56 24 54 28 44" fill="none" stroke="#3a2a1e" stroke-width="5" stroke-linecap="round"/>
  <ellipse cx="-56" cy="40" rx="12" ry="7" fill="#f4a4a4" opacity=".7"/>
  <ellipse cx="56" cy="40" rx="12" ry="7" fill="#f4a4a4" opacity=".7"/>
</g>'''

def coin(x, y, r, fill, edge, label, fs=None):
    fs = fs or int(r * 0.55)
    return f'''
<g>
  <circle cx="{x}" cy="{y + r * 0.12}" r="{r}" fill="{edge}"/>
  <circle cx="{x}" cy="{y}" r="{r}" fill="{fill}" stroke="{edge}" stroke-width="4"/>
  <circle cx="{x}" cy="{y}" r="{r * 0.78}" fill="none" stroke="#ffffff" stroke-width="3" opacity=".55"/>
  <text x="{x}" y="{y + fs * 0.36}" font-size="{fs}" text-anchor="middle" font-weight="900" fill="#ffffff" font-family="Noto Sans CJK JP">{label}</text>
</g>'''

BNB = ('#f3ba2f', '#c9921a')
CAKE = ('#c98a4b', '#8f5a2b')

MOTIFS = {
    'hero': None,  # 下で pancake + コインを組み合わせて作る
    'shield': f'''
<rect x="40" y="250" width="300" height="190" rx="18" fill="#ffffff" stroke="#280d5f" stroke-width="5"/>
<rect x="40" y="250" width="300" height="38" rx="18" fill="#280d5f"/>
<circle cx="66" cy="269" r="7" fill="#ff6b6b"/><circle cx="88" cy="269" r="7" fill="#ffd166"/><circle cx="110" cy="269" r="7" fill="#06d6a0"/>
<rect x="66" y="312" width="150" height="14" rx="7" fill="#e9e3ff"/>
<rect x="66" y="342" width="210" height="14" rx="7" fill="#e9e3ff"/>
<rect x="66" y="372" width="120" height="14" rx="7" fill="#e9e3ff"/>
<path d="M330 190 L410 220 L410 300 C410 352 372 384 330 404 C288 384 250 352 250 300 L250 220 Z" fill="#7645d9" stroke="#5121b1" stroke-width="6"/>
<rect x="300" y="282" width="60" height="50" rx="8" fill="#ffffff"/>
<path d="M310 284 L310 268 C310 246 350 246 350 268 L350 284" fill="none" stroke="#ffffff" stroke-width="9"/>
<circle cx="330" cy="304" r="7" fill="#7645d9"/>
''',
    'swap': f'''
{coin(110, 330, 72, *BNB, 'BNB', 34)}
{coin(330, 330, 72, *CAKE, 'CAKE', 30)}
<path d="M170 262 C210 222 250 222 286 252" fill="none" stroke="#7645d9" stroke-width="10" stroke-linecap="round"/>
<path d="M272 228 L292 256 L260 262" fill="none" stroke="#7645d9" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
<text x="220" y="452" font-size="30" text-anchor="middle" font-weight="900" fill="#280d5f" font-family="Noto Sans CJK JP">約300円</text>
''',
    'chart': '''
<rect x="30" y="200" width="380" height="250" rx="18" fill="#ffffff" stroke="#280d5f" stroke-width="5"/>
<g stroke-width="4">
  <line x1="80" y1="290" x2="80" y2="370" stroke="#e05d5d"/><rect x="70" y="310" width="20" height="44" fill="#e05d5d"/>
  <line x1="125" y1="300" x2="125" y2="390" stroke="#e05d5d"/><rect x="115" y="330" width="20" height="40" fill="#e05d5d"/>
  <line x1="170" y1="320" x2="170" y2="400" stroke="#7645d9"/><rect x="160" y="340" width="20" height="44" fill="#7645d9"/>
  <line x1="215" y1="280" x2="215" y2="360" stroke="#7645d9"/><rect x="205" y="296" width="20" height="50" fill="#7645d9"/>
  <line x1="260" y1="250" x2="260" y2="330" stroke="#7645d9"/><rect x="250" y="262" width="20" height="50" fill="#7645d9"/>
  <line x1="305" y1="262" x2="305" y2="340" stroke="#e05d5d"/><rect x="295" y="276" width="20" height="40" fill="#e05d5d"/>
  <line x1="350" y1="236" x2="350" y2="310" stroke="#7645d9"/><rect x="340" y="246" width="20" height="46" fill="#7645d9"/>
</g>
<path d="M60 340 C130 360 180 372 240 320 S330 262 390 252" fill="none" stroke="#e9a23b" stroke-width="6" stroke-linecap="round"/>
<path d="M60 320 C140 330 200 350 260 330 S340 296 390 290" fill="none" stroke="#7ec8ff" stroke-width="6" stroke-linecap="round" stroke-dasharray="2 12"/>
<circle cx="236" cy="324" r="16" fill="none" stroke="#e9a23b" stroke-width="5"/>
<text x="236" y="230" font-size="26" text-anchor="middle" font-weight="900" fill="#e9a23b" font-family="Noto Sans CJK JP">買い</text>
''',
    'pool': f'''
<path d="M40 330 C40 300 400 300 400 330 L380 430 C376 452 64 452 60 430 Z" fill="#7645d9"/>
<ellipse cx="220" cy="330" rx="180" ry="32" fill="#53dee9"/>
<path d="M90 330 C130 316 170 344 210 330 S290 316 330 332" fill="none" stroke="#ffffff" stroke-width="5" opacity=".7" stroke-linecap="round"/>
{coin(100, 238, 52, *BNB, 'BNB', 24)}
{coin(212, 252, 52, *CAKE, 'CAKE', 22)}
<path d="M100 298 L110 314 M212 312 L206 322" stroke="#280d5f" stroke-width="5" stroke-linecap="round" stroke-dasharray="4 10"/>
<text x="220" y="406" font-size="40" text-anchor="middle" font-weight="900" fill="#ffffff" font-family="Noto Sans CJK JP">LP</text>
''',
    'pancake': '''
<ellipse cx="220" cy="430" rx="190" ry="30" fill="#e7e1d4"/>
<ellipse cx="220" cy="412" rx="170" ry="28" fill="#ffffff" stroke="#d8d0bf" stroke-width="4"/>
<g stroke="#8f5a2b" stroke-width="4">
  <rect x="70" y="360" width="300" height="44" rx="22" fill="#d9954f"/>
  <rect x="78" y="318" width="284" height="44" rx="22" fill="#e3a560"/>
  <rect x="86" y="276" width="268" height="44" rx="22" fill="#d9954f"/>
  <rect x="94" y="234" width="252" height="44" rx="22" fill="#e3a560"/>
</g>
<path d="M100 246 C100 220 340 220 340 246 C340 262 310 262 300 276 C290 300 270 300 266 276 C260 260 210 262 196 270 C186 310 160 312 158 272 C150 260 100 266 100 246 Z" fill="#8a4a1c"/>
<rect x="192" y="198" width="56" height="34" rx="6" fill="#ffe39a" stroke="#d1a63a" stroke-width="4"/>
''',
    'browser': '''
<rect x="30" y="200" width="380" height="250" rx="18" fill="#ffffff" stroke="#280d5f" stroke-width="5"/>
<rect x="30" y="200" width="380" height="40" rx="18" fill="#280d5f"/>
<circle cx="58" cy="220" r="7" fill="#ff6b6b"/><circle cx="80" cy="220" r="7" fill="#ffd166"/><circle cx="102" cy="220" r="7" fill="#06d6a0"/>
<rect x="124" y="211" width="250" height="18" rx="9" fill="#4b2f8a"/>
<rect x="56" y="262" width="328" height="40" rx="10" fill="#ffe7f3"/>
<rect x="56" y="318" width="100" height="106" rx="10" fill="#eee9ff" stroke="#7645d9" stroke-width="3"/>
<rect x="170" y="318" width="100" height="106" rx="10" fill="#eee9ff" stroke="#7645d9" stroke-width="3"/>
<rect x="284" y="318" width="100" height="106" rx="10" fill="#eee9ff" stroke="#7645d9" stroke-width="3"/>
<text x="220" y="290" font-size="22" text-anchor="middle" font-weight="900" fill="#ed4b9e" font-family="Noto Sans CJK JP">0円ブログ</text>
''',
    'calendar': '''
<rect x="60" y="210" width="320" height="240" rx="18" fill="#ffffff" stroke="#280d5f" stroke-width="5"/>
<rect x="60" y="210" width="320" height="56" rx="18" fill="#7645d9"/>
<rect x="110" y="190" width="14" height="44" rx="7" fill="#280d5f"/><rect x="316" y="190" width="14" height="44" rx="7" fill="#280d5f"/>
<g fill="#eee9ff">
  <rect x="90" y="290" width="40" height="36" rx="6"/><rect x="146" y="290" width="40" height="36" rx="6"/><rect x="202" y="290" width="40" height="36" rx="6"/><rect x="258" y="290" width="40" height="36" rx="6"/><rect x="314" y="290" width="40" height="36" rx="6"/>
  <rect x="90" y="340" width="40" height="36" rx="6"/><rect x="146" y="340" width="40" height="36" rx="6"/><rect x="202" y="340" width="40" height="36" rx="6"/><rect x="258" y="340" width="40" height="36" rx="6"/>
  <rect x="90" y="390" width="40" height="36" rx="6"/><rect x="146" y="390" width="40" height="36" rx="6"/>
</g>
<rect x="314" y="340" width="40" height="36" rx="6" fill="#e9a23b"/>
''',
}

MOTIFS['phone'] = '''
<rect x="120" y="170" width="200" height="330" rx="30" fill="#280d5f"/>
<rect x="134" y="200" width="172" height="270" rx="14" fill="#faf9fd"/>
<rect x="190" y="182" width="60" height="8" rx="4" fill="#4b2f8a"/>
<rect x="146" y="222" width="148" height="56" rx="12" fill="#ffffff" stroke="#7645d9" stroke-width="3"/>
<circle cx="168" cy="250" r="12" fill="#1fc7d4"/>
<rect x="188" y="238" width="90" height="10" rx="5" fill="#7645d9"/><rect x="188" y="256" width="64" height="8" rx="4" fill="#e9e3ff"/>
<rect x="146" y="292" width="148" height="56" rx="12" fill="#ffffff" stroke="#ed4b9e" stroke-width="3"/>
<circle cx="168" cy="320" r="12" fill="#ed4b9e"/>
<rect x="188" y="308" width="90" height="10" rx="5" fill="#ed4b9e"/><rect x="188" y="326" width="64" height="8" rx="4" fill="#e9e3ff"/>
<path d="M330 180 C330 150 380 150 380 180 L380 206 L392 222 L318 222 L330 206 Z" fill="#ffb237" stroke="#280d5f" stroke-width="4" stroke-linejoin="round"/>
<circle cx="355" cy="230" r="8" fill="#280d5f"/>
<path d="M300 160 C292 168 292 184 298 192 M410 160 C418 168 418 184 412 192" fill="none" stroke="#ffb237" stroke-width="5" stroke-linecap="round"/>
<text x="220" y="420" font-size="30" text-anchor="middle" font-weight="900" fill="#7645d9" font-family="Noto Sans CJK JP">24h</text>
'''
MOTIFS['hero'] = MOTIFS['pancake'] + coin(70, 300, 50, *BNB, 'BNB', 22) + coin(372, 300, 50, *CAKE, 'CAKE', 20)

def mini_pancake(x, y, s=1.0):
    return f'''<g transform="translate({x} {y}) scale({s})">
  <ellipse cx="0" cy="22" rx="46" ry="12" fill="#c98a4b"/><ellipse cx="0" cy="12" rx="44" ry="13" fill="#e8b06a" stroke="#c98a4b" stroke-width="3"/>
  <ellipse cx="0" cy="0" rx="44" ry="13" fill="#f2c27f" stroke="#c98a4b" stroke-width="3"/>
  <path d="M-30 -2 C-20 -14 22 -14 32 -2 C28 8 18 4 14 14 C10 22 4 18 4 8 C-6 4 -24 8 -30 -2Z" fill="#a0521f"/>
  <rect x="-9" y="-18" width="18" height="12" rx="3" fill="#ffe39a"/></g>'''

def sparkle(x, y, r, c):
    return f'<path d="M{x} {y-r} Q{x} {y} {x+r} {y} Q{x} {y} {x} {y+r} Q{x} {y} {x-r} {y} Q{x} {y} {x} {y-r}Z" fill="{c}"/>'

def decor():
    """右上の飾り：小さなパンケーキ、キラキラ。"""
    return (mini_pancake(360, 110, 1.15) + sparkle(250, 70, 18, '#ed4b9e') + sparkle(420, 200, 14, '#1fc7d4')
            + sparkle(60, 150, 12, '#7645d9') + sparkle(290, 160, 9, '#ffb237'))

def page(badge, title, motif):
    sparkles = ''.join(
        f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="{c}" opacity=".18"/>'
        for cx, cy, r, c in [(1120, 60, 90, '#1fc7d4'), (700, 600, 120, '#7645d9'), (60, 560, 70, '#ed4b9e'), (980, 590, 50, '#1fc7d4')])
    return f'''<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><style>
html,body{{margin:0;width:1200px;height:630px;overflow:hidden}}
body{{background:linear-gradient(135deg,#f3eeff 0%,#faf9fd 45%,#d9f7f9 100%);font-family:"Noto Sans CJK JP",sans-serif;position:relative;color:#280d5f}}
svg.bg{{position:absolute;inset:0}}
.text{{position:absolute;left:72px;top:70px;width:640px;height:490px;display:flex;flex-direction:column}}
.badge{{align-self:flex-start;background:linear-gradient(90deg,#7645d9,#1fc7d4);color:#fff;font-weight:900;font-size:30px;padding:6px 24px;border-radius:999px}}
h1{{font-size:58px;line-height:1.32;font-weight:900;margin:34px 0 0;letter-spacing:.01em}}
.site{{margin-top:auto;white-space:nowrap;font-size:24px;font-weight:700;color:#7a6eaa;display:flex;align-items:center;gap:12px}}
.site b{{color:#ed4b9e}}
.art{{position:absolute;right:20px;top:10px}}
</style></head><body>
<svg class="bg" width="1200" height="630">{sparkles}</svg>
<div class="text"><span class="badge">{html.escape(badge)}</span><h1>{title}</h1>
<div class="site"><b>無敵わんこ</b>Claudeと作るPancakeSwap積立BOT実験記</div></div>
<svg class="art" width="500" height="600" viewBox="0 0 440 550">
  {MOTIFS[motif]}
  {decor()}
</svg>
</body></html>'''

def main():
    keys = sys.argv[1:] or list(ARTICLES)
    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        for k in keys:
            badge, title, motif = ARTICLES[k]
            src = pathlib.Path(tmp) / f'{k}.html'
            src.write_text(page(badge, title, motif), encoding='utf-8')
            dst = pathlib.Path(tmp) / f'{k}.png'
            subprocess.run([CHROME, '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
                            '--window-size=1200,630', f'--screenshot={dst}', src.as_uri()],
                           check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            jpg = OUT / f'{k}.jpg'
            Image.open(dst).convert('RGB').save(jpg, quality=88, optimize=True, progressive=True)
            print('作成:', jpg.relative_to(ROOT))

if __name__ == '__main__':
    main()
