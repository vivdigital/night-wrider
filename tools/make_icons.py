#!/usr/bin/env python3
"""Generate the Night Wrider icons: a black nose with a red Wrider Scanner-style scanner.

The PNGs are not committed through every upload path, so regenerate them with:
    pip install Pillow
    python3 tools/make_icons.py
"""
import os
from PIL import Image, ImageDraw, ImageFilter


def make(s):
    S = s * 8  # supersample, then downscale for smooth edges
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    r = int(S * 0.22)
    d.rounded_rectangle([0, 0, S - 1, S - 1], radius=r, fill=(8, 8, 12, 255))
    sheen = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(sheen).ellipse(
        [-S * 0.3, -S * 0.75, S * 1.3, S * 0.35], fill=(70, 75, 90, 90))
    sheen = sheen.filter(ImageFilter.GaussianBlur(S * 0.06))
    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=r, fill=255)
    im.paste(Image.alpha_composite(im, sheen), (0, 0), mask)
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([S * 0.08, S * 0.42, S * 0.92, S * 0.58],
                        radius=S * 0.08, fill=(20, 4, 6, 255))
    n = 9
    x0, x1 = S * 0.13, S * 0.87
    seg_w = (x1 - x0) / n
    glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    for i in range(n):
        t = 1 - abs(i - (n - 1) / 2) / ((n - 1) / 2)
        col = (int(90 + 165 * t), int(8 + 30 * t), int(12 + 26 * t), 255)
        sx0 = x0 + i * seg_w + seg_w * 0.12
        sx1 = x0 + (i + 1) * seg_w - seg_w * 0.12
        d.rounded_rectangle([sx0, S * 0.455, sx1, S * 0.545], radius=S * 0.03, fill=col)
        gd.rounded_rectangle([sx0, S * 0.44, sx1, S * 0.56], radius=S * 0.05,
                             fill=(255, 30, 40, int(120 * t)))
    glow = glow.filter(ImageFilter.GaussianBlur(S * 0.045))
    im = Image.alpha_composite(im, glow)
    d = ImageDraw.Draw(im)
    i = (n - 1) // 2
    sx0 = x0 + i * seg_w + seg_w * 0.12
    sx1 = x0 + (i + 1) * seg_w - seg_w * 0.12
    d.rounded_rectangle([sx0, S * 0.455, sx1, S * 0.545], radius=S * 0.03,
                        fill=(255, 60, 60, 255))
    return im.resize((s, s), Image.LANCZOS)


if __name__ == "__main__":
    out = os.path.join(os.path.dirname(__file__), "..", "icons")
    os.makedirs(out, exist_ok=True)
    for size in (16, 32, 48, 128):
        make(size).save(os.path.join(out, f"icon{size}.png"))
    print("icons written to", os.path.normpath(out))
