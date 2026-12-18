#!/usr/bin/env python3
"""フォルダ内の PNG / WebP を、横1200pxの JPG に変換して置き換える（GitHub Actions の eyecatch.yml から使う）。

使い方: python3 design/eyecatch/convert.py docs/assets/img/eyecatch
        python3 design/eyecatch/convert.py --icon docs/assets/img/chara   （キャラクターのアイコン：256px の PNG のまま縮める）
- 001.png → 001.jpg（同じ名前の JPG があれば上書き）、元の PNG は消す
- 縦横の比率はそのまま（文字が切れないように、切り抜きはしない）
- 画像に入っている撮影情報などのメタデータは消える
"""
import pathlib, sys
from PIL import Image

MAX_W = 1200

def icons(folder):
    for src in sorted(folder.glob('*.png')):
        im = Image.open(src)
        if im.width <= 256:
            continue
        im = im.convert('RGBA')
        im.thumbnail((256, 256), Image.LANCZOS)
        im.save(src)
        print(f'{src.name} → 256px（{im.width}x{im.height}）')

def main():
    if sys.argv[1] == '--icon':
        return icons(pathlib.Path(sys.argv[2]))
    folder = pathlib.Path(sys.argv[1])
    for src in sorted(folder.iterdir()):
        if src.suffix.lower() not in ('.png', '.webp'):
            continue
        im = Image.open(src)
        if im.mode in ('RGBA', 'LA', 'P'):
            im = im.convert('RGBA')
            bg = Image.new('RGB', im.size, (255, 255, 255))
            bg.paste(im, mask=im.split()[-1])
            im = bg
        else:
            im = im.convert('RGB')
        if im.width > MAX_W:
            im = im.resize((MAX_W, round(im.height * MAX_W / im.width)), Image.LANCZOS)
        dst = src.with_suffix('.jpg')
        im.save(dst, quality=85, optimize=True, progressive=True)
        src.unlink()
        print(f'{src.name} → {dst.name}（{im.width}x{im.height}）')

if __name__ == '__main__':
    main()
