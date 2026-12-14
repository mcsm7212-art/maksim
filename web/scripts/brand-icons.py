"""Rebuilds the site's logo files from brand/medal-source.png (the silver-and-copper medal)
and brand/nf-02 (the flat NF monogram kit, used where the medal is too small to read).

Run from web/:  python3 scripts/brand-icons.py
"""
from PIL import Image
import shutil

BG = (13, 15, 18, 255)          # site background
src = Image.open('brand/medal-source.png').convert('RGBA')
src = src.crop(src.split()[3].getbbox())          # trim the transparent margin, keep the soft shadow
side = max(src.size)
sq = Image.new('RGBA', (side, side), (0, 0, 0, 0)); sq.alpha_composite(src, ((side - src.size[0]) // 2, (side - src.size[1]) // 2))

def medal(px):
    return sq.resize((px, px), Image.LANCZOS)

def save_png(im, path, colors=None):
    if colors:
        im = im.quantize(colors=colors, method=Image.FASTOCTREE, dither=Image.FLOYDSTEINBERG)
    im.save(path, optimize=True)
    print(path, im.size)

# Transparent medal: header (38 px, so 128 px covers 3x screens) and large uses.
save_png(medal(512), 'public/emblem.png', 256)
save_png(medal(128), 'public/emblem-128.png')

def on_bg(size, share):
    c = Image.new('RGBA', (size, size), BG); m = medal(round(size * share)); o = (size - m.size[0]) // 2
    c.alpha_composite(m, (o, o)); return c.convert('RGB')

save_png(on_bg(512, .98), 'public/icon-512.png')
save_png(on_bg(192, .98), 'public/icon-192.png')
save_png(on_bg(180, .88), 'public/apple-touch-icon.png')
save_png(on_bg(512, .74), 'public/icon-maskable-512.png')   # Android may cut a circle: keep the medal in the safe zone

# Browser tab: the flat NF monogram stays readable at 16 px.
for f in ('favicon.ico', 'favicon.svg'):
    shutil.copy(f'brand/nf-02/{f}', f'public/{f}'); print('public/' + f)

# Share picture: the same layout, new medal over the old one.
og = Image.open('brand/og-base-old.png').convert('RGBA')
m = medal(296); og.alpha_composite(m, (879 - 148, 315 - 148))
save_png(og.convert('RGB'), 'public/og.png')
