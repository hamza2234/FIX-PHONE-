#!/usr/bin/env python3
"""Draws the app mark once and writes every place that needs it.

One geometry, four outputs: the SVG the browser and PWA use, the PNG mipmaps the
launcher falls back to on Android 7, the adaptive-icon vectors for Android 8+,
and a contact sheet for eyeballing the result.

    python3 apps/web/scripts/make-icon.py

The mark is a handset with a gear on its screen — repair and parts, no letters,
so it still reads at 48 px on a home screen.
"""
from __future__ import annotations

import math
import os

from PIL import Image, ImageDraw, ImageOps

DESIGN = 512            # every coordinate below lives in this square
SS = 4                  # supersampling factor for anti-aliasing
HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.dirname(HERE)
ROOT = os.path.dirname(os.path.dirname(WEB))
RES = os.path.join(ROOT, "apps", "android", "app", "src", "main", "res")

AMBER_TOP = (255, 176, 32)
AMBER_BOTTOM = (249, 115, 22)
MARK = (255, 255, 255)

# Handset outline: a stroke drawn as outer ring minus inner cut.
PHONE = dict(x=131, y=56, w=250, h=400, r=56, stroke=28)
NOTCH = dict(x=220, y=100, w=72, h=14, r=7)
GEAR = dict(cx=256, cy=268, r_out=78, r_in=60, hub=30, teeth=8)


def rounded_rect_path(x: float, y: float, w: float, h: float, r: float) -> str:
    return (
        f"M{x + r:.2f},{y:.2f} H{x + w - r:.2f} "
        f"A{r:.2f},{r:.2f} 0 0 1 {x + w:.2f},{y + r:.2f} "
        f"V{y + h - r:.2f} A{r:.2f},{r:.2f} 0 0 1 {x + w - r:.2f},{y + h:.2f} "
        f"H{x + r:.2f} A{r:.2f},{r:.2f} 0 0 1 {x:.2f},{y + h - r:.2f} "
        f"V{y + r:.2f} A{r:.2f},{r:.2f} 0 0 1 {x + r:.2f},{y:.2f} Z"
    )


def circle_path(cx: float, cy: float, r: float) -> str:
    return (
        f"M{cx - r:.2f},{cy:.2f} "
        f"A{r:.2f},{r:.2f} 0 1 1 {cx + r:.2f},{cy:.2f} "
        f"A{r:.2f},{r:.2f} 0 1 1 {cx - r:.2f},{cy:.2f} Z"
    )


def gear_points() -> list[tuple[float, float]]:
    g = GEAR
    step = 2 * math.pi / g["teeth"]
    half = step * 0.30          # tooth half-width; gaps stay wider than teeth
    ramp = step * 0.10
    pts: list[tuple[float, float]] = []
    for i in range(g["teeth"]):
        a = i * step
        for ang, rad in (
            (a - half, g["r_in"]),
            (a - half + ramp, g["r_out"]),
            (a + half - ramp, g["r_out"]),
            (a + half, g["r_in"]),
        ):
            pts.append((g["cx"] + rad * math.cos(ang), g["cy"] + rad * math.sin(ang)))
    return pts


def gear_path() -> str:
    pts = gear_points()
    head = f"M{pts[0][0]:.2f},{pts[0][1]:.2f}"
    body = " ".join(f"L{x:.2f},{y:.2f}" for x, y in pts[1:])
    return f"{head} {body} Z {circle_path(GEAR['cx'], GEAR['cy'], GEAR['hub'])}"


def mark_paths() -> list[str]:
    """Ring, speaker slot and gear — each with its holes as extra subpaths."""
    p = PHONE
    inner_r = p["r"] - p["stroke"] * 0.62
    ring = rounded_rect_path(p["x"], p["y"], p["w"], p["h"], p["r"]) + " " + rounded_rect_path(
        p["x"] + p["stroke"], p["y"] + p["stroke"],
        p["w"] - 2 * p["stroke"], p["h"] - 2 * p["stroke"], inner_r,
    )
    n = NOTCH
    return [ring, rounded_rect_path(n["x"], n["y"], n["w"], n["h"], n["r"]), gear_path()]


# ---------------------------------------------------------------- raster ----
def gradient(size: int) -> Image.Image:
    img = Image.new("RGB", (size, size))
    px = img.load()
    for y in range(size):
        for x in range(size):
            t = x / size * 0.45 + y / size * 0.55
            px[x, y] = tuple(round(a + (b - a) * t) for a, b in zip(AMBER_TOP, AMBER_BOTTOM))
    # A light spot in the top corner and a dark one at the bottom keep the flat
    # fill from looking like a solid sticker on the home screen.
    glow = ImageOps.invert(Image.radial_gradient("L").resize((size, size), Image.BICUBIC))
    light = glow.point(lambda v: int(v * 0.30))
    img = Image.composite(Image.new("RGB", (size, size), (255, 255, 255)), img, light)
    shade = glow.point(lambda v: int(v * 0.18)).rotate(180)
    return Image.composite(Image.new("RGB", (size, size), (120, 46, 4)), img, shade)


def mark_mask(size: int) -> Image.Image:
    s = size / DESIGN
    mask = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(mask)
    p = PHONE
    inner_r = p["r"] - p["stroke"] * 0.62
    d.rounded_rectangle(
        [(p["x"] * s, p["y"] * s), ((p["x"] + p["w"]) * s, (p["y"] + p["h"]) * s)],
        radius=p["r"] * s, fill=255,
    )
    d.rounded_rectangle(
        [((p["x"] + p["stroke"]) * s, (p["y"] + p["stroke"]) * s),
         ((p["x"] + p["w"] - p["stroke"]) * s, (p["y"] + p["h"] - p["stroke"]) * s)],
        radius=inner_r * s, fill=0,
    )
    n = NOTCH
    d.rounded_rectangle(
        [(n["x"] * s, n["y"] * s), ((n["x"] + n["w"]) * s, (n["y"] + n["h"]) * s)],
        radius=n["r"] * s, fill=255,
    )
    d.polygon([(x * s, y * s) for x, y in gear_points()], fill=255)
    g = GEAR
    d.ellipse(
        [((g["cx"] - g["hub"]) * s, (g["cy"] - g["hub"]) * s),
         ((g["cx"] + g["hub"]) * s, (g["cy"] + g["hub"]) * s)],
        fill=0,
    )
    return mask


def render(size: int, shape: str = "squircle") -> Image.Image:
    big = size * SS
    out = gradient(big)
    out.paste(Image.new("RGB", (big, big), MARK), (0, 0), mark_mask(big))

    alpha = Image.new("L", (big, big), 0)
    ad = ImageDraw.Draw(alpha)
    if shape == "circle":
        ad.ellipse([(0, 0), (big - 1, big - 1)], fill=255)
    else:
        ad.rounded_rectangle([(0, 0), (big - 1, big - 1)], radius=big * 0.22, fill=255)
    out = out.convert("RGBA")
    out.putalpha(alpha)
    return out.resize((size, size), Image.LANCZOS)


def write(path: str, img: Image.Image) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, optimize=True)
    print("wrote", os.path.relpath(path, ROOT))


# ------------------------------------------------------------------- svg ----
def svg() -> str:
    paths = "\n".join(
        f'  <path fill="#fff" fill-rule="evenodd" d="{d}"/>' for d in mark_paths()
    )
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {DESIGN} {DESIGN}" role="img" aria-label="تيكو">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffb020"/>
      <stop offset="1" stop-color="#f97316"/>
    </linearGradient>
  </defs>
  <rect width="{DESIGN}" height="{DESIGN}" rx="112" fill="url(#bg)"/>
{paths}
</svg>
"""


def android_vectors() -> tuple[str, str]:
    """Adaptive icon: the mark inside the 72 dp safe zone, gradient behind."""
    k = 0.15                       # 512 * 0.15 = 76.8, centred in the 108 viewport
    shift = (108 - DESIGN * k) / 2
    body = "\n".join(
        f'    <path android:fillColor="#FFFFFFFF" android:fillType="evenOdd" '
        f'android:pathData="{d}"/>' for d in mark_paths()
    )
    fg = f"""<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp" android:height="108dp"
    android:viewportWidth="108" android:viewportHeight="108">
  <group android:translateX="{shift:.2f}" android:translateY="{shift:.2f}"
      android:scaleX="{k}" android:scaleY="{k}">
{body}
  </group>
</vector>
"""
    bg = """<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:aapt="http://schemas.android.com/aapt"
    android:width="108dp" android:height="108dp"
    android:viewportWidth="108" android:viewportHeight="108">
  <path android:pathData="M0,0h108v108h-108z">
    <aapt:attr name="android:fillColor">
      <gradient android:type="linear"
          android:startX="0" android:startY="0" android:endX="108" android:endY="108"
          android:startColor="#FFB020" android:endColor="#F97316"/>
    </aapt:attr>
  </path>
</vector>
"""
    return fg, bg


def main() -> None:
    svg_path = os.path.join(WEB, "assets", "icon.svg")
    os.makedirs(os.path.dirname(svg_path), exist_ok=True)
    with open(svg_path, "w", encoding="utf-8") as fh:
        fh.write(svg())
    print("wrote", os.path.relpath(svg_path, ROOT))

    for size in (512, 192, 180, 48, 32):
        name = "apple-touch-icon.png" if size == 180 else f"icon-{size}.png"
        write(os.path.join(WEB, "assets", name), render(size))

    sheet = Image.new("RGB", (720, 200), (244, 246, 251))
    for i, size in enumerate((192, 96, 48, 32)):
        sheet.paste(render(size).convert("RGB"), (20 + i * 175, 20))
    write(os.path.join(WEB, "assets", "icon-contact-sheet.png"), sheet)

    for density, size in (
        ("mdpi", 48), ("hdpi", 72), ("xhdpi", 96), ("xxhdpi", 144), ("xxxhdpi", 192),
    ):
        folder = os.path.join(RES, f"mipmap-{density}")
        write(os.path.join(folder, "ic_launcher.png"), render(size))
        write(os.path.join(folder, "ic_launcher_round.png"), render(size, "circle"))

    fg, bg = android_vectors()
    for name, body in (("ic_launcher_foreground.xml", fg), ("ic_launcher_background.xml", bg)):
        path = os.path.join(RES, "drawable", name)
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(body)
        print("wrote", os.path.relpath(path, ROOT))


if __name__ == "__main__":
    main()
