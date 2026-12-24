#!/usr/bin/env bash
# A speedometer: an arc open at the bottom, a needle, a hub.
#
# One theme-independent icon: a white gauge on a dark rounded tile. A Chromium MV3
# service worker cannot read prefers-color-scheme (`window` and `matchMedia` are
# both undefined there — verified), so the old white/black swap could only ever
# resolve to white and the icon vanished on a light toolbar. The tile carries its
# own contrast: on a light toolbar the dark tile reads, on a dark one the white
# gauge reads. One file, every engine, no runtime API.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p icons
python3 - <<'PY'
import math
from PIL import Image, ImageDraw

TILE = (26, 28, 33, 255)        # the dark plate
GLYPH = (255, 255, 255, 255)    # the white speedometer on it

def gauge(size, fill=GLYPH):
    """The bare speedometer, drawn to fill a `size` box."""
    s = size * 10
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    w = max(2, int(s / 7.5))
    pad = s / 7
    box = [pad, pad, s - pad, s - pad]
    cx = cy = s / 2
    r = (s / 2) - pad - w / 2
    ang = math.radians(-38)
    tipx, tipy = cx + r * 0.92 * math.cos(ang), cy + r * 0.92 * math.sin(ang)
    hub = max(1, int(s / 12))
    d.arc(box, start=152, end=388, fill=fill, width=w)
    d.line([cx, cy, tipx, tipy], fill=fill, width=max(2, w - max(1, s // 40)))
    d.ellipse([cx - hub, cy - hub, cx + hub, cy + hub], fill=fill)
    return im.resize((size, size), Image.LANCZOS)

def tile_icon(size):
    """The gauge, inset on a dark rounded plate so it reads on any toolbar."""
    s = size * 10
    plate = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    ImageDraw.Draw(plate).rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.22), fill=TILE)
    inner = int(s * 0.74)                       # the gauge fills ~74% of the plate
    glyph = gauge(inner // 10, fill=GLYPH).resize((inner, inner), Image.LANCZOS)
    off = (s - inner) // 2
    plate.alpha_composite(glyph, (off, off))
    return plate.resize((size, size), Image.LANCZOS)

for size in (16, 48, 128):
    out = f"icons/gauge-{size}.png"
    tile_icon(size).save(out)
    print(out)
PY
