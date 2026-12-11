# 웹 아이콘(icons/*.png)으로 안드로이드 앱 아이콘을 만든다. 아이콘을 바꾸면 한 번 다시 돌린다.
#   python3 android-app/tools/make_icons.py
import sys
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[2])
RES = ROOT / 'android-app/android/app/src/main/res'
icon = Image.open(ROOT / 'icons/icon-512.png').convert('RGBA')
mask_icon = Image.open(ROOT / 'icons/icon-maskable-512.png').convert('RGBA')

DENS = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}

def save(img, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, optimize=True)

def round_icon(size):
    im = mask_icon.resize((size, size), Image.LANCZOS)
    m = Image.new('L', (size * 4, size * 4), 0)
    ImageDraw.Draw(m).ellipse((0, 0, size * 4 - 1, size * 4 - 1), fill=255)
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    out.paste(im, (0, 0), m.resize((size, size), Image.LANCZOS))
    return out

# 흰 그림(그릇·김)만 남긴 모양: 알림 작은 아이콘과 테마 아이콘에 쓴다
def white_shape(src):
    px = src.load()
    w, h = src.size
    out = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    po = out.load()
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            v = min(r, g, b)
            if a > 0 and v > 120:
                alpha = int(min(255, (v - 120) * 255 / 135) * a / 255)
                po[x, y] = (255, 255, 255, alpha)
    return out

shape = white_shape(mask_icon)
bbox = shape.getbbox()

for name, k in DENS.items():
    legacy = int(48 * k)
    save(icon.resize((legacy, legacy), Image.LANCZOS), RES / f'mipmap-{name}/ic_launcher.png')
    save(round_icon(legacy), RES / f'mipmap-{name}/ic_launcher_round.png')
    fg = int(108 * k)
    # 적응형 아이콘: 108dp 판 가운데 72dp 가 보인다. maskable 아이콘은 가운데 80% 가 안전 영역이라 판 전체에 깐다.
    save(mask_icon.resize((fg, fg), Image.LANCZOS), RES / f'mipmap-{name}/ic_launcher_foreground.png')
    save(shape.resize((fg, fg), Image.LANCZOS), RES / f'mipmap-{name}/ic_launcher_monochrome.png')
    # 알림 작은 아이콘(24dp, 흰색+투명)
    st = int(24 * k)
    crop = shape.crop(bbox)
    side = max(crop.size)
    sq = Image.new('RGBA', (side, side), (0, 0, 0, 0))
    sq.paste(crop, ((side - crop.size[0]) // 2, (side - crop.size[1]) // 2))
    pad = int(st * 0.08)
    small = Image.new('RGBA', (st, st), (0, 0, 0, 0))
    small.paste(sq.resize((st - 2 * pad, st - 2 * pad), Image.LANCZOS), (pad, pad))
    save(small, RES / f'drawable-{name}/ic_stat_sikdan.png')
print('ok', bbox)
