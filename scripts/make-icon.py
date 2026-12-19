#!/usr/bin/env python3
"""Render the Expl app-icon master (1024x1024 RGBA, 2x supersampled) from the
same brand geometry as public/js/icons.js `#app-finder` (64-unit grid)."""
import math, sys
from PIL import Image, ImageDraw

S = 2                    # supersample factor
DESIGN = 1024
CANVAS = DESIGN * S
M = 84.0                 # transparent margin (design px)
BOX = DESIGN - 2 * M     # 856
R = 208.0                # squircle corner radius
U = BOX / 56.0           # 64-unit glyph -> design px (glyph rect is 4..60)

def X(u): return M + (u - 4.0) * U
def Y(v): return M + (v - 4.0) * U
def P(u, v): return (X(u) * S, Y(v) * S)

def cubic(p0, c1, c2, p3, n=64):
    out = []
    for i in range(n + 1):
        t = i / n
        a = (1 - t) ** 3; b = 3 * (1 - t) ** 2 * t; c = 3 * (1 - t) * t * t; d = t ** 3
        out.append((a*p0[0] + b*c1[0] + c*c2[0] + d*p3[0],
                    a*p0[1] + b*c1[1] + c*c2[1] + d*p3[1]))
    return out

# ---- base rounded-rect mask ------------------------------------------------
base = Image.new('L', (CANVAS, CANVAS), 0)
d = ImageDraw.Draw(base)
d.rounded_rectangle([M*S, M*S, (DESIGN-M)*S, (DESIGN-M)*S], radius=R*S, fill=255)

# ---- vertical gradient #59bdff -> #0a66ec ---------------------------------
top = (0x59, 0xbd, 0xff); bot = (0x0a, 0x66, 0xec)
grad_col = Image.new('RGB', (1, CANVAS))
gp = grad_col.load()
for y in range(CANVAS):
    t = max(0.0, min(1.0, (y - M*S) / (BOX*S)))
    gp[0, y] = (round(top[0] + (bot[0]-top[0])*t),
                round(top[1] + (bot[1]-top[1])*t),
                round(top[2] + (bot[2]-top[2])*t))
grad = grad_col.resize((CANVAS, CANVAS), Image.BILINEAR).convert('RGBA')
grad.putalpha(base)
canvas = Image.new('RGBA', (CANVAS, CANVAS), (0, 0, 0, 0))
canvas = Image.alpha_composite(canvas, grad)

# ---- right half darker (glyph: path M32 4 ... H32z #001a4d @ .16) ----------
right = Image.new('L', (CANVAS, CANVAS), 0)
dr = ImageDraw.Draw(right)
dr.rectangle([int((DESIGN/2)*S), 0, CANVAS, CANVAS], fill=255)
# intersect with base
rm = Image.composite(right, Image.new('L', (CANVAS, CANVAS), 0), base)
shade = Image.new('RGBA', (CANVAS, CANVAS), (0x00, 0x1a, 0x4d, 0))
shade.putalpha(rm.point(lambda a: int(a * 0.16)))
canvas = Image.alpha_composite(canvas, shade)

# ---- top glossy highlight --------------------------------------------------
# glyph path: M4 20 c8-9 20-12 28-12 s20 3 28 12 v-2.4 A13.6.. 46.4 4 H17.6 A.. 4 17.6 z
arc_curve = cubic(P(4, 20), P(12, 11), P(24, 8), P(32, 8), 48) + \
            cubic(P(32, 8), P(40, 8), P(52, 11), P(60, 20), 48)
def arc_pts(cx, cy, r, a0, a1, n=24):
    out = []
    for i in range(n + 1):
        a = math.radians(a0 + (a1 - a0) * i / n)
        out.append(((cx + r * math.cos(a)) * S, (cy + r * math.sin(a)) * S))
    return out
# rounded rect corners in glyph units: top-right corner center (46.4, 17.6) r=13.6
# going from (60,17.6)->(46.4,4): angle 0 -> -90; top-left center (17.6,17.6): -90 -> -180
poly = list(arc_curve)
poly += [P(60, 17.6)]
poly += arc_pts(X(46.4), Y(17.6), 13.6*U, 0, -90)
poly += [P(17.6, 4)]
poly += arc_pts(X(17.6), Y(17.6), 13.6*U, -90, -180)
poly += [P(4, 20)]
hi = Image.new('L', (CANVAS, CANVAS), 0)
ImageDraw.Draw(hi).polygon(poly, fill=255)
him = Image.composite(hi, Image.new('L', (CANVAS, CANVAS), 0), base)
hl = Image.new('RGBA', (CANVAS, CANVAS), (255, 255, 255, 0))
hl.putalpha(him.point(lambda a: int(a * 0.14)))
canvas = Image.alpha_composite(canvas, hl)

# ---- face strokes ----------------------------------------------------------
def stroke(points, width, color, alpha=1.0):
    """Round-capped round-joined stroke rendered by stamping discs along a
    densely resampled polyline (avoids ImageDraw joint artefacts on curves)."""
    layer = Image.new('RGBA', (CANVAS, CANVAS), (0, 0, 0, 0))
    dd = ImageDraw.Draw(layer)
    r = max(0.5, width * S / 2.0)
    fill = color + (int(255 * alpha),)
    dense = []
    for i in range(len(points) - 1):
        (x0, y0), (x1, y1) = points[i], points[i + 1]
        seg = max(2, int(math.hypot(x1 - x0, y1 - y0) / max(0.75, r * 0.25)))
        for k in range(seg):
            t = k / seg
            dense.append((x0 + (x1 - x0) * t, y0 + (y1 - y0) * t))
    dense.append(points[-1])
    for (px, py) in dense:
        dd.ellipse([px - r, py - r, px + r, py + r], fill=fill)
    return layer

navy = (0x0a, 0x2a, 0x66)
SW = 4.2 * U
for u in (22.8, 41.2):
    canvas = Image.alpha_composite(canvas, stroke([P(u, 22.8), P(u, 28.6)], SW, navy))
smile = cubic(P(18.4, 35.4), P(25.2, 47.0), P(39.2, 47.0), P(45.6, 35.4), 64)
canvas = Image.alpha_composite(canvas, stroke(smile, SW, navy))
inner = cubic(P(21.5, 37.6), P(27.5, 46.2), P(38.5, 46.2), P(44.5, 37.6), 64)
canvas = Image.alpha_composite(canvas, stroke(inner, 1.6 * U, (255, 255, 255), 0.55))

# ---- downsample & save -----------------------------------------------------
out = canvas.resize((DESIGN, DESIGN), Image.LANCZOS)
out_path = sys.argv[1] if len(sys.argv) > 1 else 'src-tauri/icons/app-icon-1024.png'
out.save(out_path)
print('saved', out.size, out.mode)
