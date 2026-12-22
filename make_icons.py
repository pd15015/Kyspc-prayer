#!/usr/bin/env python3
"""KYSPC 중고등부 수련회 중보기도 앱 아이콘 생성 (icon-512, icon-192, apple-touch-icon).

실행: python3 work/kyspc-prayer/make_icons.py
입력: assets/kyspc-logo.png (흰색 로고), 시스템 NotoColorEmoji · NotoSansCJKkr
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).resolve().parent
ASSETS = HERE / "assets"
ICONS = ASSETS / "icons"
LOGO = ASSETS / "kyspc-logo.png"

EMOJI_FONT = "/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf"
KR_FONT = "/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf"


def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def make_background(size=512):
    top = (26, 61, 108)     # #1a3d6c
    mid = (15, 36, 64)      # #0f2440
    bot = (8, 19, 38)       # #081326
    img = Image.new("RGB", (size, size), mid)
    px = img.load()
    for y in range(size):
        t = y / (size - 1)
        col = lerp(top, mid, t / 0.5) if t < 0.5 else lerp(mid, bot, (t - 0.5) / 0.5)
        for x in range(size):
            px[x, y] = col
    # 금색 은은한 빛 (오른쪽 위)
    glow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse((size * 0.55, -size * 0.30, size * 1.35, size * 0.45), fill=(217, 164, 65, 95))
    glow = glow.filter(ImageFilter.GaussianBlur(size * 0.12))
    img = Image.alpha_composite(img.convert("RGBA"), glow)
    # 가운데 타일 뒤 은은한 밝기
    halo = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    hd = ImageDraw.Draw(halo)
    hd.ellipse((size * 0.16, size * 0.14, size * 0.84, size * 0.82), fill=(255, 255, 255, 26))
    halo = halo.filter(ImageFilter.GaussianBlur(size * 0.09))
    img = Image.alpha_composite(img, halo)
    return img


def draw_rounded_shadow(img, box, radius, blur=18, offset=(0, 10), alpha=90):
    shadow = Image.new("RGBA", img.size, (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.rounded_rectangle((box[0] + offset[0], box[1] + offset[1], box[2] + offset[0], box[3] + offset[1]),
                         radius=radius, fill=(0, 0, 0, alpha))
    shadow = shadow.filter(ImageFilter.GaussianBlur(blur))
    return Image.alpha_composite(img, shadow)


def render_emoji(px=109):
    f = ImageFont.truetype(EMOJI_FONT, px)
    canvas = Image.new("RGBA", (px * 2, px * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(canvas)
    d.text((px // 2, px // 2), "🙏", font=f, embedded_color=True)
    bbox = canvas.getbbox()
    return canvas.crop(bbox) if bbox else canvas


def build_icon(size=512, scale=1.0):
    base = make_background(512)
    draw = ImageDraw.Draw(base)

    # 1) 교회 로고 (맨 위 가운데)
    logo = Image.open(LOGO).convert("RGBA")
    target_w = int(512 * 0.49)
    logo = logo.resize((target_w, int(logo.height * target_w / logo.width)), Image.LANCZOS)
    base.alpha_composite(logo, ((512 - logo.width) // 2, 34))

    # 2) 흰 둥근 사각형 타일
    tile = (146, 122, 366, 342)
    radius = 56
    base = draw_rounded_shadow(base, tile, radius)
    d = ImageDraw.Draw(base)
    d.rounded_rectangle(tile, radius=radius, fill=(250, 252, 255, 255))
    # 타일 안쪽 옅은 테두리
    d.rounded_rectangle(tile, radius=radius, outline=(226, 233, 243, 255), width=3)

    # 3) 기도 손 이모지
    em = render_emoji(109)
    em_w = 142
    em = em.resize((em_w, int(em.height * em_w / em.width)), Image.LANCZOS)
    ex = (tile[0] + tile[2]) // 2 - em.width // 2
    ey = (tile[1] + tile[3]) // 2 - em.height // 2 + 2
    base.alpha_composite(em, (ex, ey))

    # 4) 라벨
    d = ImageDraw.Draw(base)
    label = "중보기도"
    font = ImageFont.truetype(KR_FONT, 56)
    bbox = d.textbbox((0, 0), label, font=font, stroke_width=2)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    tx = (512 - tw) // 2 - bbox[0]
    ty = 420 - th // 2 - bbox[1]
    d.text((tx, ty), label, font=font, fill=(247, 250, 255, 255), stroke_width=2, stroke_fill=(247, 250, 255, 255))

    # 5) 아래 금색 포인트 라인
    line_w = int(512 * 0.17)
    lx = (512 - line_w) // 2
    d.rounded_rectangle((lx, 472, lx + line_w, 478), radius=3, fill=(217, 164, 65, 255))

    out = base.convert("RGBA")
    if size != 512 or scale != 1.0:
        out = out.resize((size, size), Image.LANCZOS)
    return out


def main():
    ICONS.mkdir(parents=True, exist_ok=True)
    big = build_icon(512)
    big.save(ICONS / "icon-512.png")
    big.resize((192, 192), Image.LANCZOS).save(ICONS / "icon-192.png")
    big.resize((180, 180), Image.LANCZOS).save(ICONS / "apple-touch-icon.png")
    # 홈 화면용 96/48 도 함께 (manifest 용)
    big.resize((96, 96), Image.LANCZOS).save(ICONS / "icon-96.png")
    print("saved:", sorted(p.name for p in ICONS.iterdir()))


if __name__ == "__main__":
    main()
