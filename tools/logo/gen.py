import math, sys
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

FONT = TTFont("/home/claude/dvirykadosh-sudo/scout-ai-platform/frontend/node_modules/@fontsource/heebo/files/heebo-hebrew-900-normal.woff")
gs = FONT.getGlyphSet(); cmap = FONT.getBestCmap(); upm = FONT["head"].unitsPerEm
hmtx = FONT["hmtx"]

def text_path(s, size, cx, baseline, track=0):
    """RTL Hebrew text centered at cx, as one SVG path."""
    sc = size / upm
    names = [cmap[ord(c)] for c in s]
    adv = [hmtx[n][0] * sc + track for n in names]
    total = sum(adv) - track
    x = cx + total / 2           # start at right edge, move left
    d = []
    for n, a in zip(names, adv):
        x -= a
        pen = SVGPathPen(gs)
        tp = TransformPen(pen, (sc, 0, 0, -sc, x, baseline))
        gs[n].draw(tp)
        d.append(pen.getCommands())
    return " ".join(d)

NAVY="#0F172A"; ROYAL="#1D4ED8"; ROYAL_L="#3B82F6"; AMBER="#F59E0B"; AMBER_D="#B45309"; WHITE="#F8FAFC"; STEEL="#CBD5E1"

def pts(p): return " ".join(f"{x:.1f},{y:.1f}" for x, y in p)

def wing(side):
    """Right wing path (side=1) as feather tips; mirrored via x -> 1024-x when side=-1."""
    S = (562, 500)
    tips = [(912, 338), (944, 424), (930, 504), (890, 574), (834, 636), (770, 690), (700, 730), (622, 752)]
    # leading edge: shoulder -> first tip
    notches = []
    for a, b in zip(tips, tips[1:]):
        mx, my = (a[0]+b[0])/2, (a[1]+b[1])/2
        k = 0.17
        notches.append((mx + (S[0]-mx)*k, my + (S[1]-my)*k))
    d = f"M{S[0]},{S[1]-34} C650,390 790,320 {tips[0][0]},{tips[0][1]}"
    for i in range(len(notches)):
        d += f" L{notches[i][0]:.1f},{notches[i][1]:.1f} L{tips[i+1][0]},{tips[i+1][1]}"
    d += f" L{S[0]},{S[1]+250} Z"
    return d, tips, notches, S

def mirror(el, tx=True):
    return f'<g transform="translate(1024,0) scale(-1,1)">{el}</g>'

def build(bg=True, text=True, ribbon=True, scale=1.0, square_bg=False):
    wd, tips, notches, S = wing(1)
    # inner coverts (royal highlight), a smaller copy scaled toward the shoulder
    inner = f'<g transform="translate({S[0]},{S[1]}) scale(.74) translate({-S[0]},{-S[1]})"><path d="{wd}" fill="{ROYAL}"/></g>'
    # leading-edge stripe
    lead = f'<path d="M{S[0]},{S[1]-34} C650,390 790,320 {tips[0][0]},{tips[0][1]}" fill="none" stroke="{STEEL}" stroke-width="12" stroke-linecap="round"/>'
    # amber feather-tip accents
    acc = "".join(f'<path d="M{tips[i][0]},{tips[i][1]} L{notches[i][0]:.1f},{notches[i][1]:.1f}" stroke="{AMBER}" stroke-width="7" stroke-linecap="round" opacity=".95"/>' for i in range(0, len(notches), 2))
    one = f'<path d="{wd}" fill="{NAVY}" stroke="{STEEL}" stroke-width="7" stroke-linejoin="round"/>{inner}{lead}{acc}'
    wings = f'{one}{mirror(one)}'
    # tail + body
    tail = f'<path d="M440,742 L474,900 L512,846 L550,900 L584,742 Z" fill="{NAVY}" stroke="{STEEL}" stroke-width="6" stroke-linejoin="round"/>'
    body = f'<path d="M512,452 C586,470 612,570 592,668 C580,730 546,786 512,850 C478,786 444,730 432,668 C412,570 438,470 512,452 Z" fill="{NAVY}" stroke="{STEEL}" stroke-width="7" stroke-linejoin="round"/>'
    # chest feathers
    chest = "".join(f'<path d="M{512+dx-26},{y} Q{512+dx},{y+30} {512+dx+26},{y}" fill="none" stroke="{ROYAL_L}" stroke-width="7" stroke-linecap="round"/>' for dx, y in [(0,540),(-34,590),(34,590),(0,630),(-42,650),(42,650),(0,700)])
    # head
    head = (f'<path d="M512,328 C560,328 588,364 586,404 C584,446 552,476 512,478 C472,476 440,446 438,404 C436,364 464,328 512,328 Z" fill="{WHITE}" stroke="{NAVY}" stroke-width="8"/>'
            f'<path d="M444,386 Q512,326 580,386 L572,372 Q512,312 452,372 Z" fill="{NAVY}"/>'
            f'<path d="M462,392 L498,406 L492,418 L464,410 Z" fill="{NAVY}"/><path d="M562,392 L526,406 L532,418 L560,410 Z" fill="{NAVY}"/>'
            f'<circle cx="482" cy="412" r="6" fill="{AMBER}"/><circle cx="542" cy="412" r="6" fill="{AMBER}"/>'
            f'<path d="M486,436 Q512,420 538,436 Q540,470 512,500 Q484,470 486,436 Z" fill="{AMBER}" stroke="{AMBER_D}" stroke-width="5" stroke-linejoin="round"/>'
            f'<path d="M512,444 L512,488" stroke="{AMBER_D}" stroke-width="5" stroke-linecap="round"/>')
    # talons
    talon = lambda cx: (f'<path d="M{cx-26},738 Q{cx},716 {cx+26},738 L{cx+22},782 L{cx+10},760 L{cx},790 L{cx-10},760 L{cx-22},782 Z" fill="{AMBER}" stroke="{AMBER_D}" stroke-width="4" stroke-linejoin="round"/>')
    # ribbon
    rib = (f'<path d="M262,812 Q512,846 762,812 L762,896 Q512,930 262,896 Z" fill="{AMBER}" stroke="{NAVY}" stroke-width="7" stroke-linejoin="round"/>'
           f'<path d="M262,812 L232,826 L252,854 L232,882 L262,896 Z M762,812 L792,826 L772,854 L792,882 L762,896 Z" fill="{AMBER_D}" stroke="{NAVY}" stroke-width="6" stroke-linejoin="round"/>')
    t_rib = f'<path d="{text_path("היה נכון", 58, 512, 886)}" fill="{NAVY}" transform="translate(0,-10)"/>'
    # disc
    disc = ""
    if bg:
        disc = (f'<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{ROYAL}"/><stop offset="1" stop-color="#172554"/></linearGradient></defs>'
                f'<circle cx="512" cy="512" r="500" fill="url(#g)" stroke="{AMBER}" stroke-width="18"/>'
                f'<circle cx="512" cy="512" r="470" fill="none" stroke="{NAVY}" stroke-width="6" opacity=".55"/>')
    t1 = f'<path d="{text_path("שבט", 74, 512, 150, 10)}" fill="{WHITE}"/>'
    t2 = f'<path d="{text_path("מעוז", 168, 512, 300, 6)}" fill="{WHITE}"/>'
    if not text: t1 = t2 = ""
    if not ribbon: rib = t_rib = ""
    inner = f'{disc}{t1}{t2}{wings}{tail}{body}{chest}{talon(470)}{talon(554)}{head}{rib}{t_rib}'
    if scale != 1.0: inner = f'<g transform="translate(512,512) scale({scale}) translate(-512,-512)">{inner}</g>'
    sq = f'<rect width="1024" height="1024" fill="#0F172A"/>' if square_bg else ""
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024" role="img" aria-label="סמל שבט מעוז: נשר פרוש כנפיים">'
            f'{sq}{inner}</svg>')

if __name__ == "__main__":
    open("tools/logo/logo-v2.svg", "w", encoding="utf8").write(build(True))
    open("tools/logo/icon-nt.svg", "w", encoding="utf8").write(build(True, text=False, ribbon=False))
    open("tools/logo/icon-maskable.svg", "w", encoding="utf8").write(build(True, text=False, ribbon=False, scale=0.8, square_bg=True))
    print("ok")
