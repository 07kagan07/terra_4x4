"""Bakes the surfaces of buildings and props into public/textures/.
Usage: python scripts/bakeBuildTextures.py [preview.jpg]   (needs numpy + pillow; everything is painted here, no photos)

build_albedo.webp : stacked square layers, colour. The mean of a layer is a fixed grey, so the vertex colour decides the hue.
build_height.webp : the same layers, height as grey
Layer order must match SURF in src/world/buildKit.ts. The grain, the rows of tiles etc. run along x.
"""
import os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

S = 512
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'textures')
Y, X = np.mgrid[0:S, 0:S] / S

def spec(seed, beta, lo=1, hi=S, ax=1., ay=1.):
    """Tileable fractal noise ~0..1; ax/ay > 1 stretch it along that axis."""
    r = np.random.default_rng(seed); f = np.fft.fft2(r.standard_normal((S, S)))
    k = np.fft.fftfreq(S) * S; m = np.hypot(k[:, None] * ay, k[None, :] * ax); m[0, 0] = 1
    f *= m ** (-beta) * (m >= lo) * (m <= hi); f[0, 0] = 0
    n = np.real(np.fft.ifft2(f)); return np.clip(n / n.std() / 5 + .5, 0, 1)

def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def mix(a, b, t): return a + (b - a) * (t[..., None] if np.ndim(t) else t)
def rgb(*c): return np.ones((S, S, 1)) * np.array(c, float)[None, None]
def g3(v): return np.repeat(v[..., None], 3, 2)
def blur(h, r):
    n = int(r * 4); t = np.pad(h, n, mode='wrap')
    return np.asarray(Image.fromarray((np.clip(t, 0, 1) * 255).astype('u1')).filter(ImageFilter.GaussianBlur(r)))[n:-n, n:-n] / 255.

def cells(seed, nx, ny, wx=0., wy=0.):
    """Tileable Voronoi: distance to the nearest edge, random id"""
    r = np.random.default_rng(seed); px, py, pid = r.random((ny, nx)), r.random((ny, nx)), r.random((ny, nx))
    x, y = X * nx + wx, Y * ny + wy; xi, yi = np.floor(x).astype(int), np.floor(y).astype(int)
    f1 = np.full((S, S), 9.); f2 = f1.copy(); ident = np.zeros((S, S))
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            cx, cy = (xi + dx) % nx, (yi + dy) % ny
            d = np.hypot(xi + dx + .1 + .8 * px[cy, cx] - x, yi + dy + .1 + .8 * py[cy, cx] - y); near = d < f1
            f2 = np.where(near, f1, np.minimum(f2, d)); ident = np.where(near, pid[cy, cx], ident); f1 = np.where(near, d, f1)
    return f2 - f1, ident

def lines(seed, n, length, width, lean, spread):
    """Wrapped short strokes (straw, scratches) as height"""
    r = np.random.default_rng(seed); im = Image.new('L', (S, S)); d = ImageDraw.Draw(im)
    for i in range(n):
        x, y = r.random(2) * S; a = lean + r.normal() * spread; l = length * r.uniform(.4, 1.3); v = int(40 + 215 * i / n * r.uniform(.7, 1))
        for ox in (-S, 0, S):
            for oy in (-S, 0, S): d.line([(x + ox, y + oy), (x + ox + np.cos(a) * l, y + oy + np.sin(a) * l)], fill=v, width=width)
    return np.asarray(im) / 255.

# --- layers -------------------------------------------------------------------------------------------------------------
def plain():
    m, g = spec(1, 1.8), spec(2, .6, 30); c = .97 + .16 * (m - .5) + .05 * (g - .5)
    return g3(c), .5 + .25 * (g - .5) + .2 * (m - .5)

def grain(seed):
    """Weathered wood along x: streaks, fine fibres, long drying cracks, a few knots"""
    y = Y.copy(); r = np.random.default_rng(seed); knots = np.zeros((S, S))
    for _ in range(5):
        kx, ky, s = r.random(), r.random(), r.uniform(.012, .022)
        dx = (X - kx + .5) % 1 - .5; dy = (Y - ky + .5) % 1 - .5; q = np.exp(-((dx / (s * 4.5)) ** 2 + (dy / (s * 1.8)) ** 2))
        y = y + q * np.sign(dy) * s * .5; knots = np.maximum(knots, np.exp(-((dx / (s * 1.25)) ** 2 + (dy / (s * .8)) ** 2)))
    big = spec(seed + 1, 1.1, 2, 90, 14); fine = spec(seed + 2, .55, 24, S, 26); w = (y * S).astype(int) % S
    big = np.take_along_axis(big, w, 0); fine = np.take_along_axis(fine, w, 0)
    crack = 1 - ss(.0, .022, np.abs(spec(seed + 3, 1.05, 3, 120, 20) - .5)); crack = crack * ss(.50, .62, spec(seed + 4, 1.6, 2, 30, 2))
    grey = spec(seed + 5, 1.8, 1, 20)
    c = .74 + .55 * (big - .5) + .42 * (fine - .5); c = c * (1 - .62 * crack) * (1 - .55 * knots)
    col = mix(rgb(1.06, 1, .92), rgb(.95, 1., 1.06), ss(.35, .65, grey)) * c[..., None]
    return col, np.clip(.55 + .4 * (big - .5) + .5 * (fine - .5) - .5 * crack + .15 * knots, 0, 1)

def wood(): return grain(10)

def boards():
    a, h = grain(20); r = np.random.default_rng(21); N = 8; row = (Y * N).astype(int) % N; v = (Y * N) % 1
    c = np.zeros_like(a); hh = np.zeros((S, S))
    for k in range(N):
        sh = r.integers(S); up = r.integers(S); m = row == k
        q, qh = np.roll(np.roll(a, sh, 1), up, 0), np.roll(np.roll(h, sh, 1), up, 0)
        ends = np.sort(r.random(1)); d = np.min([np.abs((X - e + .5) % 1 - .5) for e in ends], 0)
        tone = r.uniform(.74, 1.16); warm = r.uniform(-.05, .05)
        c[m] = (q * tone * np.array([1 + warm, 1, 1 - warm]))[m]; joint = 1 - ss(.002, .005, d)
        nail = np.zeros((S, S))
        for e in ends:
            for s in (-.014, .014):
                for f in (.22, .78): nail = np.maximum(nail, np.exp(-((((X - e - s + .5) % 1 - .5) * S / 1.7) ** 2 + ((v - f) * S / N / 1.7) ** 2)))
        c[m] *= (1 - .7 * joint - .55 * nail)[..., None][m]; hh[m] = (.62 + .3 * (qh - .5) + r.uniform(-.09, .09) - .5 * joint)[m]
    gap = ss(.0, .05, np.minimum(v, 1 - v)); lap = 1 - .16 * ss(.75, 1, v)
    return c * (lap * (.22 + .78 * gap))[..., None], np.clip(hh * gap, 0, 1)

def bark():
    w1, w2 = (spec(30, 1.6, 2, 60) - .5) * 1.6, (spec(31, 1.6, 2, 60) - .5) * 1.6
    e, i = cells(32, 5, 16, w1, w2); e2, j = cells(33, 14, 40, w1 * 2, w2 * 2)
    plate = ss(.02, .38, e); m, f = spec(34, 1.2, 3, S, 3), spec(35, .7, 30, S, 3)
    h = np.clip(plate * (.5 + .3 * i) + .16 * ss(0, .3, e2) * plate + .25 * (m - .5) + .2 * (f - .5), 0, 1)
    c = mix(rgb(.42, .35, .30), mix(rgb(.80, .74, .68), rgb(.88, .79, .70), i), ss(.08, .75, h)) * (.8 + .4 * f)[..., None]
    lichen = ss(.60, .72, spec(36, 1.5, 3)) * ss(.45, .7, h); return mix(c, rgb(.82, .92, .72), lichen * .22), h

def endgrain():
    x, y = X - .5 + .02, Y - .5 - .015; w = (spec(40, 2, 1, 12) - .5) * .06; r = np.hypot(x, y) + w * np.hypot(x, y) * 3; a = np.arctan2(y, x)
    ring = .5 + .5 * np.sin(r * 2 * np.pi * 26 + spec(41, 1.6, 1, 30) * 5); m = spec(42, 1.6)
    crack = np.zeros((S, S))
    for k, (an, l) in enumerate([(.4, .40), (2.1, .33), (3.6, .42), (5.1, .28), (1.2, .2)]):
        d = np.abs((a - an - (spec(43 + k, 1.8, 1, 24) - .5) * .3 + np.pi) % (2 * np.pi) - np.pi) * r; crack = np.maximum(crack, (1 - ss(.0015, .0075, d)) * (r < l) * ss(.0, .05, r))
    c = (.86 + .20 * (ring - .5) * ss(.02, .1, r) + .3 * (m - .5)); rim = ss(.455, .475, np.hypot(X - .5, Y - .5)); saw = spec(49, .6, 20, S, 1, 9)
    col = mix(rgb(1.02, .98, .92), rgb(.80, .72, .62), ss(.05, .44, r) * .55) * (c * (.92 + .16 * saw))[..., None] * (1 - .75 * crack)[..., None]
    return mix(col, rgb(.30, .23, .18), rim), np.clip(.6 + .12 * (ring - .5) - .5 * crack + .3 * (saw - .5) + .1 * rim, 0, 1)

def plaster():
    m, g, t = spec(50, 1.9), spec(51, .8, 24), spec(52, 1.35, 5, 80); runs = spec(53, 1.2, 3, 70, 1, 9) * ss(.45, .7, spec(54, 1.8, 1, 10))
    cr = 1 - ss(0, .0055, np.abs(spec(55, 1.7, 2, 90) - .5)); cr = cr * ss(.56, .64, spec(56, 1.9, 1, 8))
    lost = ss(.765, .775, spec(57, 1.55, 2, 90)); edge = ss(.745, .765, spec(57, 1.55, 2, 90)) * (1 - lost)
    c = .95 + .16 * (m - .5) + .08 * (g - .5) + .09 * (t - .5) - .30 * ss(.45, .9, runs) * .6 - .5 * cr
    col = mix(rgb(1, 1, 1) * c[..., None], rgb(.80, .72, .62) * (.75 + .5 * g)[..., None], lost * .9)
    return col * (1 + .05 * edge)[..., None], np.clip(.62 + .22 * (t - .5) + .16 * (g - .5) - .3 * cr - .34 * lost, 0, 1)

def masonry():
    w1, w2 = (spec(60, 1.7, 2, 40) - .5) * .5, (spec(61, 1.7, 2, 40) - .5) * .5
    N = 9; r = np.random.default_rng(62); y = Y * N + w2; row = np.floor(y).astype(int) % N; v = y % 1
    d = np.full((S, S), 9.); ident = np.zeros((S, S))
    for k in range(N):
        n = r.integers(4, 7); cut = np.sort((np.arange(n) + r.uniform(-.28, .28, n)) / n + r.random()) % 1; cut = np.sort(cut); x = (X + w1 * .12) % 1
        idx = np.searchsorted(cut, x) % n; left = cut[idx - 1]; right = cut[idx]; dx = np.minimum((x - left) % 1, (right - x) % 1) * N; ids = r.random(n)
        m = row == k; d[m] = np.minimum(np.minimum(v, 1 - v), dx)[m]; ident[m] = ids[idx][m]
    face = ss(.035, .16, d + (spec(63, 1.2, 6, 120) - .5) * .12); f, g = spec(64, 1.2, 4), spec(65, .8, 25)
    st = mix(mix(rgb(.86, .83, .78), rgb(1.10, 1.03, .92), ident), rgb(.80, .84, .88), ss(.7, .9, (ident * 7.3) % 1)) * (.70 + .45 * f + .2 * (g - .5))[..., None] * (.78 + .44 * ((ident * 13.7) % 1))[..., None]
    c = mix(rgb(.82, .79, .73) * (.72 + .4 * g)[..., None], st, face); shade = ss(0, .09, d) * .35 + .65
    return c * shade[..., None], np.clip(.18 + face * (.42 + .3 * ident) + .24 * (f - .5) + .1 * (g - .5), 0, 1)

def rooftile():
    C, R = 8, 5; r = np.random.default_rng(70); y = (1 - Y) * R; row = np.floor(y).astype(int) % R; v = y % 1; x = X * C + .035 * np.sin(row * 2.4); col = np.floor(x).astype(int) % C; u = x % 1
    ident = r.random((R, C))[row, col]; id2 = r.random((R, C))[row, col]; dv = (id2 - .5) * .05
    # A round cover on two thirds, the channel between; the lower edge (v = 0) lies on top of the row below
    dome = np.where(u < .64, np.sqrt(np.clip(1 - ((u - .32) / .32) ** 2, 0, 1)), 0); chan = np.where(u >= .64, .30 * (1 - np.sqrt(np.clip(1 - ((u - .82) / .18) ** 2, 0, 1))), 0)
    lip = ss(.0 + dv, .02 + dv, v); f, g = spec(71, 1.3, 3), spec(72, .7, 28)
    h = (.22 + .62 * dome + chan) * .82 + .17 * (1 - v) * lip
    c = (.76 + .5 * (ident - .5) + .22 * (f - .5) + .12 * (g - .5)) * (.44 + .56 * ss(0, .5, np.maximum(dome, .32 * (u > .68)))) * (.42 + .58 * lip) * (1 - .15 * v)
    colr = mix(rgb(1, 1, 1), rgb(.84, .98, 1.02), ss(.62, .9, id2)) * c[..., None]
    moss = ss(.60, .74, spec(73, 1.5, 3)) * ss(.25, .75, 1 - v) * .55; return mix(colr, rgb(.50, .58, .42) * (.8 + .4 * g)[..., None], moss), np.clip(h + .06 * (g - .5), 0, 1)

def shingle():
    a, wh = grain(80); a = np.transpose(a, (1, 0, 2))[:, ::-1]; wh = wh.T[:, ::-1]; R = 10; r = np.random.default_rng(81); y = (1 - Y) * R; row = np.floor(y).astype(int) % R; v = y % 1
    c = np.zeros_like(a); h = np.zeros((S, S))
    for k in range(R):
        n = r.integers(11, 15); w = r.uniform(.6, 1.4, n); cut = np.cumsum(w) / w.sum(); cut = np.sort((cut + r.random()) % 1); idx = np.searchsorted(cut, X) % n
        left, right = cut[idx - 1], cut[idx]; d = np.minimum((X - left) % 1, (right - X) % 1) * S; tone = r.uniform(.68, 1.2, n)[idx]; off = r.uniform(0, .16, n)[idx]; lift = r.uniform(0, .2, n)[idx]; m = row == k
        q = np.roll(a, r.integers(S), 0); low = ss(off, off + .025, v); g = ss(.4, 2.2, d)
        c[m] = (q * (tone * (.30 + .70 * low) * (.35 + .65 * g) * (1.05 - .25 * v))[..., None])[m]; h[m] = ((.34 + .4 * (1 - v) + lift) * low * (.3 + .7 * g) + .16 * (wh - .5))[m]
    grey = ss(.4, .7, spec(82, 1.7, 1, 20)); return mix(c, c * np.array([.86, .98, 1.06]), grey), np.clip(h, 0, 1)

def sheet():
    N = 12; u = (X * N) % 1; rib = .5 - .5 * np.cos(2 * np.pi * u); m, g = spec(90, 1.8), spec(91, .7, 30); run = spec(92, 1.15, 4, 90, 1, 10)
    seam = 1 - ss(.0, .0045, np.abs((X * 2 + .02) % 1 - .04) / 2); row = np.abs((Y * 2) % 1 - .5) * S / 2; screw = np.exp(-((row / 2.2) ** 2 + ((u - .5) * S / N / 2.2) ** 2)) * ((np.floor(X * N) % 3) == 0)
    rust = ss(.57, .75, .62 * run + .38 * spec(93, 1.6, 3)); c = (.90 + .14 * (m - .5) + .06 * (g - .5)) * (.80 + .20 * rib) * (1 - .45 * seam) * (1 - .4 * screw)
    return mix(rgb(1, 1, 1), rgb(.80, .52, .34) * (.7 + .5 * g)[..., None], rust * .7) * c[..., None], np.clip(.12 + .72 * rib + .08 * (g - .5) + .12 * screw - .2 * seam, 0, 1)

def fabric():
    wv = .5 + .25 * np.sin(X * 2 * np.pi * 170) + .25 * np.sin(Y * 2 * np.pi * 170); f1, f2 = spec(100, 1.75, 2, 26, 1.6, .7), spec(101, 1.7, 3, 40, .7, 1.8); m = spec(102, 1.8)
    s = np.abs((Y + .5) % 1 - .5) * S; seam = np.exp(-(s / 3.2) ** 2); st = np.exp(-((s - 5) / 1.1) ** 2) * ((X * 64) % 1 < .6)
    stain = ss(.55, .8, spec(103, 1.6, 1, 60)); c = .95 + .09 * (wv - .5) + .05 * (f1 - .5) + .07 * (m - .5) - .10 * seam - .16 * st - .04 * stain
    return rgb(1, 1, 1) * c[..., None], np.clip(.45 + .75 * (f1 - .5) + .45 * (f2 - .5) + .05 * (wv - .5) + .16 * seam, 0, 1)

def concrete():
    m, g, t = spec(110, 1.8), spec(111, .7, 28), spec(112, 1.4, 4, 90); hole = ss(.80, .83, spec(113, 1.0, 18, 100)); run = spec(114, 1.2, 3, 60, 1, 10)
    j = 1 - ss(.0008, .0036, np.minimum(np.abs((Y * 2) % 1 - .5) / 2, np.abs(X - .5))); cr = (1 - ss(0, .004, np.abs(spec(115, 1.7, 2, 90) - .5))) * ss(.55, .62, spec(116, 1.9, 1, 8))
    c = .94 + .16 * (m - .5) + .10 * (g - .5) + .08 * (t - .5) - .12 * hole - .12 * j - .25 * cr - .14 * ss(.5, .85, run); return mix(rgb(1, 1, 1), rgb(.98, .94, .86), ss(.4, .7, m)) * c[..., None], np.clip(.6 + .2 * (g - .5) + .15 * (t - .5) - .4 * hole - .22 * j - .3 * cr, 0, 1)

def adobe():
    m, g, t = spec(120, 1.8), spec(121, .85, 20), spec(122, 1.4, 4, 70); st = lines(123, 700, 15, 1, 0, 1.2) * ss(.35, .6, spec(124, 1.4, 3)); e, i = cells(125, 6, 6, (spec(126, 1.6, 2, 60) - .5) * 2, (spec(127, 1.6, 2, 60) - .5) * 2)
    cr = (1 - ss(.006, .035, e)) * ss(.5, .62, spec(128, 1.8, 1, 10)); c = .92 + .28 * (m - .5) + .18 * (g - .5) + .18 * (t - .5) - .42 * cr
    return mix(rgb(1, 1, 1) * c[..., None], rgb(1.16, 1.06, .84), (st > .2) * .45 * st), np.clip(.55 + .4 * (t - .5) + .25 * (g - .5) - .4 * cr + .14 * st, 0, 1)

def window():
    """Pane of a house seen by day: sky in the glass, a dim room, curtains"""
    room = rgb(.030, .034, .040) * (1.2 - .7 * Y)[..., None]; fold = .5 + .5 * np.sin(X * 2 * np.pi * 17 + 1.5 * np.sin(X * 9) + (Y - .5) * 1.2)
    cur = np.maximum(ss(.31, .29, X + .05 * Y), ss(.70, .73, X - .06 * Y)); lace = ss(.17, .16, Y) * .9
    c = mix(room, rgb(.42, .39, .33) * (.45 + .5 * fold)[..., None], cur * .85); c = mix(c, rgb(.46, .44, .40) * (.6 + .4 * fold)[..., None], lace)
    sky = ss(.62, .0, Y + .22 * (X - .5) + .10 * (spec(130, 1.9, 1, 12) - .5)); c = c * (1 - .35 * sky)[..., None] + rgb(.10, .135, .18) * sky[..., None]
    dust = .92 + .16 * spec(131, 1.4); return c * dust[..., None], np.full((S, S), .5)

def snow():
    m, f, g = spec(140, 2, 1, 30), spec(141, 1.5, 5, 90), spec(142, .5, 50); h = np.clip(.5 + .7 * (m - .5) + .35 * (f - .5) + .12 * (g - .5), 0, 1)
    return mix(rgb(.88, .94, 1.04), rgb(1.02, 1.01, .99), ss(.3, .7, h)) * (.95 + .1 * g)[..., None], h

def chipped():
    m, g = spec(150, 1.8), spec(151, .8, 24); n = .7 * spec(152, 1.25, 4) + .3 * spec(153, 1.7, 1, 12); chip = ss(.695, .715, n); near = ss(.62, .70, n) * (1 - chip); sc = lines(154, 60, 46, 1, .3, 1.5)
    run = ss(.55, .8, spec(155, 1.15, 4, 90, 1, 10)) * .5; paint = .95 + .13 * (m - .5) + .05 * (g - .5) - .14 * sc
    c = mix(rgb(1, 1, 1) * paint[..., None], rgb(.88, .70, .56), run * .6 + near * .35); return mix(c, rgb(.56, .38, .28) * (.6 + .8 * g)[..., None], chip), np.clip(.62 - .22 * chip + .1 * (g - .5) * (1 + 3 * chip) + .1 * near, 0, 1)

def straw():
    a, b = lines(160, 5200, 60, 2, 0, .28), lines(161, 2600, 40, 1, 0, .6); h = np.maximum(a, b * .95); m = spec(162, 1.6)
    return mix(rgb(.38, .33, .25), mix(rgb(.86, .80, .66), rgb(1.18, 1.10, .90), ss(.4, 1, b)), ss(.08, .75, h)) * (.8 + .4 * m)[..., None], np.clip(h, 0, 1)

def rock():
    m, g, f = spec(170, 1.6), spec(171, .85, 20), spec(172, 1.25, 4); e, i = cells(173, 4, 5, (spec(174, 1.7, 2, 60) - .5) * 2.6, (spec(175, 1.7, 2, 60) - .5) * 2.6); e2, j = cells(176, 11, 13, (spec(174, 1.7, 2, 60) - .5) * 4, (spec(175, 1.7, 2, 60) - .5) * 4)
    h = np.clip(.30 * ss(0, .12, e) + .12 * ss(0, .10, e2) + .20 * i + .55 * (f - .5) + .2 * (g - .5) + .25, 0, 1); c = (.60 + .5 * h) * (.90 + .22 * (m - .5) + .2 * (g - .5)) * (.62 + .38 * ss(0, .05, e))
    lich = ss(.64, .72, spec(177, 1.35, 5)); return mix(mix(rgb(.96, .99, 1.02), rgb(1.05, 1, .92), ss(.35, .65, m)) * c[..., None], rgb(.98, .98, .84), lich * .3), h

def gravel():
    e, i = cells(180, 26, 26, (spec(181, 1.5, 4) - .5) * 1.2, (spec(182, 1.5, 4) - .5) * 1.2); e2, j = cells(183, 60, 60); m, g = spec(184, 1.7), spec(185, .7, 30); big = np.sqrt(np.clip(e * 1.5, 0, 1)) * (i > .35); sm = np.sqrt(np.clip(e2 * 1.5, 0, 1)) * .45
    h = np.clip(np.maximum(big * (.6 + .4 * i), sm) + .15 * (g - .5), 0, 1); c = (.46 + .52 * h) * (.75 + .5 * np.where(big * (.6 + .4 * i) > sm, (i * 7.7) % 1, j)) * (.85 + .3 * m); return mix(rgb(1.02, 1, .96), rgb(.95, .98, 1.02), (i * 3.3) % 1) * c[..., None], h

LAYERS = [plain, wood, boards, bark, endgrain, plaster, masonry, rooftile, shingle, sheet, fabric, concrete, adobe, window, snow, chipped, straw, rock, gravel]
RAW = {window}
# How much of the difference in hue is kept; the vertex colour brings its own
HUE = {wood: .32, boards: .34, masonry: .35, rooftile: .4, shingle: .3, rock: .3, snow: .3, concrete: .35, gravel: .6, bark: .7, endgrain: .8, plaster: .8}
MEAN = .30

def bake(f):
    c, h = f(); c = np.clip(c, 0, None)
    if f not in RAW:
        h = (h - h.min()) / max(1e-6, h.max() - h.min()); c = c * np.clip(1 + (h - blur(h, 6)) * .7, .6, 1.3)[..., None]
        c = mix(c.mean(-1)[..., None], c, HUE.get(f, 1.)); lin = c ** 1.8; lin = lin / lin.mean((0, 1)) * MEAN
    else: lin = c * MEAN
    e = np.where(lin <= .0031308, lin * 12.92, 1.055 * np.clip(lin, 1e-9, None) ** (1 / 2.4) - .055)
    q = lambda a: (np.clip(a, 0, 1) * 255 + .5).astype('u1'); return q(e), q(h)

if __name__ == '__main__':
    done = [bake(f) for f in LAYERS]
    col, hgt = np.concatenate([d[0] for d in done]), np.concatenate([d[1] for d in done])
    Image.fromarray(col).save(os.path.join(OUT, 'build_albedo.webp'), quality=84, method=6)
    Image.fromarray(hgt).save(os.path.join(OUT, 'build_height.webp'), quality=62, method=6)
    if len(sys.argv) > 1:
        n = len(LAYERS); w = 7; im = Image.new('RGB', (w * 256, (n + w - 1) // w * 256 * 2))
        for i, d in enumerate(done):
            for k in (0, 1): im.paste(Image.fromarray(d[k]).convert('RGB').resize((256, 256)), (i % w * 256, (i // w * 2 + k) * 256))
        im.save(sys.argv[1], quality=90)
