#!/usr/bin/env python3
"""Rebuild the Chisel logo files. Needs skia-pathops, fonttools, cairosvg and Pillow.
Run from anywhere: python3 scripts/build.py. Writes into the kit folder this script sits in."""
import colorsys, io, json, math, os
import cairosvg, pathops
from PIL import Image
from fontTools.misc.transform import Identity
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.svgLib.path import parse_path

KIT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TYPE = json.load(open(os.path.join(KIT, "scripts", "type.json")))  # outlined Inter Display Bold text

LINE, ROLLER, GRIP = "#1F4E5F", "#E5794A", "#F2B33D"
FAN = ("#1F5673", "#2F8F9D", "#8CCBA8")
CREAM, CANVAS, CANVAS_DARK = "#F5EFE6", "#F7F4EF", "#0F171B"
OFF_WHITE = "#D9CFBC"  # lines and name on dark, soft enough not to glare

def lift(h):  # brighter version of a deep colour, for dark backgrounds
    r, g, b = (int(h[i:i + 2], 16) / 255 for i in (1, 3, 5))
    hue, light, sat = colorsys.rgb_to_hls(r, g, b)
    if light >= .5:
        return h
    rgb = colorsys.hls_to_rgb(hue, light + (.56 - light) * .65, min(1, sat * 1.05))
    return "#" + "".join(f"{round(v * 255):02X}" for v in rgb)

LIGHT = {"line": LINE, "roller": ROLLER, "grip": GRIP, "fan1": FAN[0], "fan2": FAN[1], "fan3": FAN[2]}
DARK = {k: lift(v) for k, v in LIGHT.items()}
DARK["line"] = OFF_WHITE

# ---- shapes, on a 128 unit canvas ----
def T(*ops):
    t = Identity
    for name, *a in ops:
        if name == "r":  # rotate(deg, cx, cy)
            deg, cx, cy = (list(a) + [0, 0])[:3]
            t = t.translate(cx, cy).rotate(math.radians(deg)).translate(-cx, -cy)
        elif name == "t":
            t = t.translate(*a)
        else:
            t = t.scale(*a)
    return t

def path(d):
    p = pathops.Path()
    parse_path(d, p.getPen())
    return p

def moved(p, m):
    out = pathops.Path()
    p.draw(TransformPen(out.getPen(), m))
    return out

def rrect(x, y, w, h, r):
    k = r * .5523
    return path(f"M{x+r},{y} H{x+w-r} C{x+w-r+k},{y} {x+w},{y+r-k} {x+w},{y+r} V{y+h-r} "
                f"C{x+w},{y+h-r+k} {x+w-r+k},{y+h} {x+w-r},{y+h} H{x+r} C{x+r-k},{y+h} {x},{y+h-r+k} {x},{y+h-r} "
                f"V{y+r} C{x},{y+r-k} {x+r-k},{y} {x+r},{y} Z")

def stroked(p, width):
    out = pathops.Path(p)
    out.stroke(width, pathops.LineCap.ROUND_CAP, pathops.LineJoin.ROUND_JOIN, 4)
    out.convertConicsToQuads()
    return pathops.simplify(out)

def op(a, b, kind):
    return pathops.op(a, b, getattr(pathops.PathOp, kind))

def layers():
    lean = T(("r", -18, 62, 70))
    head = moved(path("M23,12 H87 Q100,12 100,25 V35 Q100,48 87,48 H23 Q10,48 10,35 V25 Q10,12 23,12 Z"), lean)
    wire = moved(stroked(path("M100,30 H114 V62 L60,74 V90"), 8), lean)
    grip = moved(rrect(50, 84, 20, 40, 9), lean)
    # chisel: edge up, leaning in
    base = T(("t", 30, 98), ("r", 22), ("t", -24, -90), ("t", 24, 124), ("s", .91, .7), ("t", -70, -110),
             ("t", 70, 61), ("s", 1, -1), ("t", -70, -61))
    handle = moved(path("M68,12 H72 Q80,12 80,20 V48 Q80,56 72,56 H68 Q60,56 60,48 V20 Q60,12 68,12 Z"), base)
    collar = moved(path("M64,56 H76 V62 H64 Z"), base)
    blade = moved(path("M60,62 H80 V98 L70,110 L60,98 Z"), base)
    out = [("roller", head), ("line", wire), ("grip", grip), ("grip", handle), ("line", collar), ("line", blade)]
    # fan of three swatches; each card cuts a clear gap into what lies under it
    place = T(("t", 104, 116), ("s", 1.35), ("t", -96, -117))
    for i, angle in enumerate((-30, 2, 34)):
        card = rrect(88.5, 83, 15, 42, 6)
        edge = stroked(card, 2.5)
        m = place.transform(T(("r", angle, 96, 117)))
        gap = moved(op(card, edge, "UNION"), m)
        out = [(role, op(p, gap, "DIFFERENCE")) for role, p in out]
        out.append((f"fan{i+1}", moved(op(card, edge, "DIFFERENCE"), m)))
    k = 3.4 * .5523
    dot = path(f"M99.4,117 C99.4,{117+k} {96+k},120.4 96,120.4 C{96-k},120.4 92.6,{117+k} 92.6,117 "
               f"C92.6,{117-k} {96-k},113.6 96,113.6 C{96+k},113.6 99.4,{117-k} 99.4,117 Z")
    out.append(("line", moved(dot, place)))
    return out

LAYERS = layers()

def silhouette():
    """One colour version: gaps keep the wire off the roller and open the fan's pivot."""
    parts = [p for _, p in LAYERS]
    roller, wire = parts[0], parts[1]
    parts[0] = op(roller, op(wire, stroked(wire, 3.5), "UNION"), "DIFFERENCE")
    dot = parts.pop()
    parts[-1] = op(parts[-1], dot, "DIFFERENCE")
    whole = parts[0]
    for p in parts[1:]:
        whole = op(whole, p, "UNION")
    return whole

SOLID = silhouette()

def dstr(p):
    pen = SVGPathPen(None, lambda v: f"{v:.2f}".rstrip("0").rstrip("."))
    p.draw(pen)
    return pen.getCommands()

def rule(p):
    return ' fill-rule="evenodd"' if p.fillType == pathops.FillType.EVEN_ODD else ""

xs = [v for _, p in LAYERS for v in (p.bounds[0], p.bounds[2])]
ys = [v for _, p in LAYERS for v in (p.bounds[1], p.bounds[3])]
BOX = (min(xs), min(ys), max(xs), max(ys))
MID = ((BOX[0] + BOX[2]) / 2, (BOX[1] + BOX[3]) / 2)
BIG = max(BOX[2] - BOX[0], BOX[3] - BOX[1])

def mark(colours, size=128, one=None, fit=124, cx=64, cy=64):
    """The logo, its longest side `fit` units, centred on cx,cy."""
    s = fit / BIG
    shapes = [(one, SOLID)] if one else [(colours[r], p) for r, p in LAYERS]
    body = "".join(f'<path d="{dstr(p)}" fill="{c}"{rule(p)}/>' for c, p in shapes)
    return f'<g transform="translate({cx} {cy}) scale({s:.4f}) translate({-MID[0]:.2f} {-MID[1]:.2f})">{body}</g>'

def radius():
    """Farthest painted point from the centre, as a share of the longest side."""
    n = 1024
    im = Image.open(io.BytesIO(cairosvg.svg2png(bytestring=svg(128, 128, mark(LIGHT, fit=100)).encode(),
                                                output_width=n, output_height=n))).convert("RGBA")
    a = im.getchannel("A").load()
    far = max(math.hypot(x - n / 2, y - n / 2) for y in range(0, n, 2) for x in range(0, n, 2) if a[x, y] > 100)
    return far * 128 / n / 100

def svg(w, h, body):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" role="img">'
            f'<title>Chisel</title>{body}</svg>\n')

def save(name, text):
    f = os.path.join(KIT, name)
    os.makedirs(os.path.dirname(f), exist_ok=True)
    open(f, "w").write(text)

def png(name, text, w, h=None):
    f = os.path.join(KIT, name)
    os.makedirs(os.path.dirname(f), exist_ok=True)
    cairosvg.svg2png(bytestring=text.encode(), write_to=f, output_width=w, output_height=h or w)

R = radius()
# Square art: keep every part inside the circle some sites crop avatars to.
FIT_SQUARE = min(128 * .78, 128 * .48 / R)
FIT_SAFE = min(128 * .66, 128 * .40 / R)   # maskable safe zone

def tile(bg, colours, fit, rx=0):
    return svg(128, 128, f'<rect width="128" height="128" rx="{rx}" fill="{bg}"/>' + mark(colours, fit=fit))

def build():
    free, free_dark = svg(128, 128, mark(LIGHT)), svg(128, 128, mark(DARK))
    square, square_light = tile(LINE, DARK, FIT_SQUARE, rx=28), tile(CREAM, LIGHT, FIT_SQUARE, rx=28)
    logos = {
        "chisel-icon": (free, 1024, None),
        "chisel-icon-on-dark": (free_dark, 1024, None),
        "chisel-icon-square": (square, 1024, None),
        "chisel-icon-square-light": (square_light, 1024, None),
        "chisel-monochrome": (svg(128, 128, mark(None, one="#16323D")), 1024, None),
        "chisel-monochrome-white": (svg(128, 128, mark(None, one="#FFFFFF")), 1024, None),
    }
    for suffix, text_colour, colours in (("", "#16323D", LIGHT), ("-white", OFF_WHITE, DARK)):
        logos["chisel-wordmark" + suffix] = (svg(238, 100, f'<path d="{TYPE["wordmark"]}" fill="{text_colour}"/>'), 1200, 504)
        logos["chisel-lockup" + suffix] = (svg(398, 128, mark(colours) + f'<path d="{TYPE["lockup"]}" fill="{text_colour}"/>'), 1200, 385)
    for name, (text, w, h) in logos.items():
        save(f"logo/svg/{name}.svg", text)
        png(f"logo/png/{name}.png", text, w, h)

    fit_icon = min(128 * .80, 128 * .52 / R)
    dark_tile = tile(LINE, DARK, fit_icon, rx=28)
    light_tile = tile(CREAM, LIGHT, fit_icon, rx=28)
    for n in (16, 32, 48, 64, 128, 256, 512, 1024):
        png(f"icons/icon-{n}.png", dark_tile, n)
        png(f"icons/icon-light-{n}.png", light_tile, n)
    save("icons/favicon.svg", dark_tile)
    save("icons/favicon-dark.svg", tile("#28627A", DARK, fit_icon, rx=28))
    frames = [Image.open(os.path.join(KIT, f"icons/icon-{n}.png")).convert("RGBA") for n in (16, 32, 48)]
    frames[2].save(os.path.join(KIT, "icons/favicon.ico"), sizes=[(16, 16), (32, 32), (48, 48)], append_images=frames[:2])
    apple = tile(LINE, DARK, fit_icon)
    save("icons/apple-touch-icon.svg", apple)
    png("icons/apple-touch-icon-180.png", apple, 180)
    maskable = tile(LINE, DARK, FIT_SAFE)
    save("icons/maskable.svg", maskable)
    for n in (192, 512):
        png(f"icons/android-chrome-{n}.png", dark_tile, n)
        png(f"icons/maskable-{n}.png", maskable, n)
    png("icons/monochrome-432.png", svg(128, 128, mark(None, one="#000000", fit=FIT_SAFE)), 432)

    save("social/github-avatar-500.svg", square)
    png("social/github-avatar-500.png", square, 500)
    for suffix, bg, name_c, line_c, colours in (("", CANVAS, "#16323D", "#566A71", LIGHT),
                                                ("-dark", CANVAS_DARK, OFF_WHITE, "#A8B8BE", DARK)):
        # same spot and size the old icon used: a 200 px square at 343, 220
        banner = svg(1280, 640, f'<rect width="1280" height="640" fill="{bg}"/>'
                     + mark(colours, fit=220, cx=442.9, cy=320)
                     + f'<path d="{TYPE["banner_name"]}" fill="{name_c}"/><path d="{TYPE["banner_line"]}" fill="{line_c}"/>')
        save(f"social/banner{suffix}-1280x640.svg", banner)
        png(f"social/banner{suffix}-1280x640.png", banner, 1280, 640)

if __name__ == "__main__":
    build()
    print("radius", round(R, 3), "square", round(FIT_SQUARE, 1), "safe", round(FIT_SAFE, 1))
