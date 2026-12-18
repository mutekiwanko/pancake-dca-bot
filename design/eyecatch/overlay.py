#!/usr/bin/env python3
"""用意したイラスト（Canva や ChatGPT で作った文字なしの画像）に、タイトル文字を重ねてアイキャッチを作る。

使い方:
  python3 design/eyecatch/overlay.py [--cute] 背景画像 出力.jpg "ラベル" "1行目<br>2行目" ["小見出し"]
  --title-px=58 のようにすると、タイトルの文字の大きさを変えられる（イラストに重なるとき）
  --cute を付けると、丸ゴシック（Zen Maru Gothic）とピンク系の、かわいいデザインになる
例:
  python3 design/eyecatch/overlay.py bg.png note02.jpg "仮想通貨" "PCを閉じても<br>24時間はたらく<br>0円の見張り番" "AIに作ってもらった話"
サイズは note がすすめる 1280x670。背景の右側（イラスト）を残して切り抜く。
"""
import base64, html, io, pathlib, subprocess, sys, tempfile
from PIL import Image  # pip install pillow

W, H = 1280, 670

FONTS = pathlib.Path(__file__).resolve().parent / 'fonts'

CUTE_CSS = '''
@font-face{{font-family:"ZenMaru";font-weight:900;src:url({f}/zen-maru-gothic-japanese-900-normal.woff2) format("woff2")}}
@font-face{{font-family:"ZenMaruL";font-weight:900;src:url({f}/zen-maru-gothic-latin-900-normal.woff2) format("woff2")}}
@font-face{{font-family:"ZenMaru7";font-weight:700;src:url({f}/zen-maru-gothic-japanese-700-normal.woff2) format("woff2")}}
body{{font-family:"ZenMaruL","ZenMaru",sans-serif!important;color:#5b3478!important}}
.badge{{background:linear-gradient(90deg,#ff8fc0,#c3a3ff)!important;box-shadow:0 4px 0 rgba(214,120,170,.25)}}
.badge::before{{content:"♡ "}}
h1{{font-weight:900;letter-spacing:.03em!important;text-shadow:3px 3px 0 #fff,-3px -3px 0 #fff,3px -3px 0 #fff,-3px 3px 0 #fff,0 6px 16px rgba(255,140,190,.35)!important}}
.sub{{font-family:"ZenMaruL","ZenMaru7","ZenMaru",sans-serif;color:#ff6fae!important}}
.sub::before{{content:"♡ "}}.sub::after{{content:" ♡"}}
.site{{color:#b08ac9!important}}.site b{{color:#ff6fae!important}}
'''

def main():
    args = sys.argv[1:]
    cute = '--cute' in args
    px = next((int(a.split('=')[1]) for a in args if a.startswith('--title-px=')), 66)  # タイトル文字の大きさ
    args = [a for a in args if not a.startswith('--')]
    bg, out, label, title = args[:4]
    sub = args[4] if len(args) > 4 else ''
    im = Image.open(bg).convert('RGB')
    scale = max(W / im.width, H / im.height)
    im = im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)
    left = im.width - W  # 右寄せで切り抜く（イラストは右側にある）
    top = (im.height - H) // 2
    im = im.crop((left, top, left + W, top + H))
    buf = io.BytesIO(); im.save(buf, 'PNG')
    data = base64.b64encode(buf.getvalue()).decode()
    page = f'''<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><style>
html,body{{margin:0;width:{W}px;height:{H}px;overflow:hidden}}
body{{background:url(data:image/png;base64,{data}) no-repeat 0 0/{W}px {H}px;font-family:"Noto Sans CJK JP",sans-serif;color:#280d5f;position:relative}}
.text{{position:absolute;left:80px;top:78px;width:660px;height:514px;display:flex;flex-direction:column}}
.badge{{align-self:flex-start;background:linear-gradient(90deg,#7645d9,#1fc7d4);color:#fff;font-weight:900;font-size:32px;padding:6px 26px;border-radius:999px}}
h1{{font-size:{px}px;line-height:1.3;font-weight:900;margin:30px 0 0;letter-spacing:.01em;text-shadow:0 2px 0 #fff,0 0 18px rgba(255,255,255,.9)}}
.sub{{margin-top:18px;font-size:32px;font-weight:700;color:#ed4b9e}}
.site{{margin-top:auto;white-space:nowrap;font-size:24px;font-weight:700;color:#7a6eaa}}
.site b{{color:#ed4b9e;margin-right:12px}}
{CUTE_CSS.format(f=FONTS.as_uri()).replace('{{','{').replace('}}','}') if cute else ''}
</style></head><body><div class="text">
<span class="badge">{html.escape(label)}</span><h1>{title}</h1>
{f'<div class="sub">{html.escape(sub)}</div>' if sub else ''}
<div class="site"><b>無敵わんこ</b>Claudeと作るPancakeSwap積立BOT実験記</div></div></body></html>'''
    with tempfile.TemporaryDirectory() as tmp:
        src = pathlib.Path(tmp) / 'p.html'; src.write_text(page, encoding='utf-8')
        png = pathlib.Path(tmp) / 'p.png'
        subprocess.run(['google-chrome', '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--virtual-time-budget=6000',
                        f'--window-size={W},{H}', f'--screenshot={png}', src.as_uri()],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        Image.open(png).convert('RGB').save(out, quality=90, optimize=True, progressive=True)
    print('作成:', out)

if __name__ == '__main__':
    main()
