"""Bakes the tileable ground layers + foliage cards into public/textures/.
Usage: python scripts/bakeTextures.py [preview.jpg]   (needs numpy + pillow)

ground_albedo.webp : 8 stacked layers, sRGB colour
ground_normal.webp : 8 stacked layers, RG = tangent normal, B = height
Layer order must match GROUND_LAYERS in src/render/groundLayers.ts
"""
import os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from concurrent.futures import ProcessPoolExecutor

S = 1024
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'textures')

def spec(seed, beta, lo=1, hi=S):
    """Tileable fractal noise (spectral synthesis), normalised to ~0..1."""
    r = np.random.default_rng(seed)
    f = np.fft.fft2(r.standard_normal((S, S)))
    k = np.fft.fftfreq(S) * S
    m = np.hypot(k[:, None], k[None, :]); m[0, 0] = 1
    f *= m ** (-beta) * (m >= lo) * (m <= hi); f[0, 0] = 0
    n = np.real(np.fft.ifft2(f)); n /= n.std()
    return np.clip(n / 5 + .5, 0, 1)

def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

def cells(seed, n, warp=None):
    """Tileable Voronoi on a jittered n*n grid -> F1, F2 (cell units), random id."""
    r = np.random.default_rng(seed)
    px, py, pid = r.random((n, n)), r.random((n, n)), r.random((n, n))
    y, x = np.mgrid[0:S, 0:S] / S * n
    if warp is not None: x = x + warp[0]; y = y + warp[1]
    xi, yi = np.floor(x).astype(int), np.floor(y).astype(int)
    f1 = np.full((S, S), 9.); f2 = f1.copy(); ident = np.zeros((S, S))
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            cx, cy = (xi + dx) % n, (yi + dy) % n
            d = np.hypot(xi + dx + px[cy, cx] - x, yi + dy + py[cy, cx] - y)
            near = d < f1
            f2 = np.where(near, f1, np.minimum(f2, d))
            ident = np.where(near, pid[cy, cx], ident); f1 = np.where(near, d, f1)
    return f1, f2, ident

def strokes(seed, count, length, width, cols, curve=.3, lean=None):
    """Wrapped blade / needle strokes -> colour image, height, coverage."""
    r = np.random.default_rng(seed)
    im = Image.new('RGB', (S, S)); hm = Image.new('L', (S, S))
    d, h = ImageDraw.Draw(im), ImageDraw.Draw(hm)
    cols = np.array(cols, float)
    for i in range(count):
        t = i / count
        x, y = r.random(2) * S
        a = r.random() * 6.283 if lean is None else lean + r.normal() * .7
        L = length * r.uniform(.55, 1.3); b = a + r.normal() * curve
        c = cols[r.integers(len(cols))] * r.uniform(.75, 1.2) * (.45 + .55 * t)
        c = tuple(int(v) for v in np.clip(c, 0, 255)); hv = int(40 + 215 * t * r.uniform(.8, 1))
        mx, my = x + np.cos(a) * L * .5, y + np.sin(a) * L * .5
        ex, ey = mx + np.cos(b) * L * .5, my + np.sin(b) * L * .5
        for ox in (0, -S if x > S / 2 else S):
            for oy in (0, -S if y > S / 2 else S):
                p = [(x + ox, y + oy), (mx + ox, my + oy), (ex + ox, ey + oy)]
                d.line(p, fill=c, width=width); h.line(p, fill=hv, width=width)
    return np.asarray(im) / 255., np.asarray(hm) / 255.

def mix(a, b, t): return a + (b - a) * t[..., None]
def rgb(*c): return np.ones((S, S, 1)) * np.array(c)[None, None]

def pebbles(seed, n, keep, rough):
    w = (spec(seed + 1, 1.6, 4), spec(seed + 2, 1.6, 4))
    f1, f2, i = cells(seed, n, ((w[0] - .5) * 1.1, (w[1] - .5) * 1.1))
    dome = np.sqrt(np.clip((f2 - f1) * 1.7, 0, 1)) * (i < keep)
    return dome * (.55 + .45 * i / max(keep, .01)) * (1 - rough * spec(seed + 3, 1., 20)), i / max(keep, .01)

def concrete():
    m, g = spec(1, 1.5, 1), spec(2, .7, 30)
    peb, i = pebbles(3, 90, .5, .2)
    crack = np.abs(spec(5, 1.7, 2, 120) - .5); cr = 1 - ss(.0, .004, crack); cr = cr * ss(.52, .6, spec(6, 2, 1, 6))
    h = .5 + .2 * (g - .5) + .12 * peb - cr * .5
    c = rgb(.47, .46, .435) * (.86 + .18 * m + .22 * (g - .5))[..., None]
    c = mix(c, rgb(.56, .54, .50) * (.8 + .4 * i)[..., None], peb * .35); c = c * (1 - cr * .6)[..., None]
    c = c * (1 - .10 * ss(.45, .8, spec(8, 1.9, 1)))[..., None]
    return c, h, 2.2

def dirt():
    m, g = spec(11, 1.7, 1), spec(12, .8, 24)
    p1, i1 = pebbles(13, 26, .30, .3); p2, i2 = pebbles(17, 70, .45, .3)
    base = .40 + .42 * (m - .5) + .28 * (g - .5)
    h = np.maximum(base, np.maximum(base * .5 + p1 * .55, base * .75 + p2 * .28))
    s1, s2 = ss(.02, .12, h - base) * (p1 > .05), ss(.01, .07, h - base) * (p2 > .05)
    c = mix(rgb(.30, .225, .155), rgb(.47, .37, .265), np.clip(base * 1.3, 0, 1))
    c = mix(c, rgb(.46, .42, .36) * (.65 + .6 * i2)[..., None], s2 * .8)
    c = mix(c, rgb(.50, .47, .42) * (.65 + .55 * i1)[..., None], s1 * .9)
    return c, h, 5.5

def grass():
    c, h = strokes(21, 26000, 46, 3, [(96, 108, 46), (120, 122, 58), (74, 92, 38), (150, 138, 78), (84, 100, 44)])
    m = spec(22, 1.8, 1); soil = ss(.12, .02, h)
    c = mix(c, rgb(.23, .185, .12), soil); c = c * (.72 + .5 * m)[..., None]
    c = mix(c, c * np.array([1.16, 1.02, .82]), ss(.5, .72, spec(23, 1.7, 2)))
    return c, h * .75 + m * .25, 3.6

def mud():
    m, g = spec(31, 1.9, 2), spec(32, 1.15, 14)
    f1, f2, i = cells(33, 18, ((spec(34, 1.5, 3) - .5) * 3, (spec(35, 1.5, 3) - .5) * 3))
    clod = np.sqrt(np.clip((f2 - f1) * 1.3, 0, 1)) * (.4 + .6 * i)
    h = np.clip(.50 * m + .22 * g + .34 * clod, 0, 1)
    c = mix(rgb(.125, .085, .052), rgb(.30, .215, .14), ss(.25, .85, h))
    return c * (.9 + .2 * g)[..., None], h, 6.5

def sand():
    y, x = np.mgrid[0:S, 0:S] / S
    w = spec(41, 2.1, 1, 24) * 1.5
    ph = (y * 13 + x * 3 + w) % 1
    rip = np.where(ph < .68, ss(0, .68, ph), 1 - ss(.68, 1, ph)) * (.45 + .75 * spec(44, 1.8, 1, 8))
    g = spec(42, .35, 60); m = spec(43, 1.8, 1)
    h = .62 * rip + .16 * g + .25 * m
    c = mix(rgb(.56, .455, .315), rgb(.74, .635, .475), np.clip(h, 0, 1)) * (.88 + .24 * g)[..., None]
    return c, h, 3.0

def rock():
    m = spec(51, 1.7, 1); g = spec(52, 1., 16)
    wx, wy = (spec(53, 1.7, 2) - .5) * 5, (spec(54, 1.7, 2) - .5) * 5
    f1, f2, i = cells(55, 7, (wx, wy)); a1, a2, j = cells(56, 19, (wx * 1.6, wy * 1.6))
    slab = .35 + .5 * i; edge = ss(0, .16, f2 - f1); e2 = ss(0, .12, a2 - a1)
    h = np.clip(slab * edge * .55 + .22 * m + .22 * g + .16 * e2 * (.4 + .6 * j), 0, 1)
    c = mix(rgb(.27, .255, .235), rgb(.62, .60, .565), np.clip(h * 1.15, 0, 1))
    c = c * (.86 + .3 * g)[..., None]
    c = mix(c, rgb(.43, .36, .26), ss(.56, .75, spec(57, 1.6, 2)) * .45)
    c = mix(c, rgb(.24, .26, .17), ss(.60, .74, spec(58, 1.4, 3)) * .5)
    return c, h, 8.5

def snow():
    m = spec(61, 2.0, 1, 40); g = spec(62, .5, 60); f = spec(63, 1.5, 6)
    h = .62 * m + .24 * f + .14 * g
    c = mix(rgb(.74, .80, .88), rgb(.95, .965, .98), np.clip(h * 1.25, 0, 1))
    return c, h, 2.6

def litter():
    c, h = strokes(71, 34000, 44, 2, [(150, 96, 56), (122, 76, 44), (92, 58, 36), (168, 120, 74), (104, 72, 44)], .12)
    m = spec(72, 1.8, 1); c = mix(c, rgb(.17, .12, .08), ss(.10, .02, h)); c = c * (.70 + .5 * m)[..., None]
    gr, gh = strokes(73, 5200, 38, 3, [(96, 112, 44), (118, 130, 58)])
    t = (gh > .05) * ss(.52, .66, spec(74, 1.7, 2)); c = mix(c, gr, t * .85)
    return c, np.maximum(h * .7 + .2 * m, gh * t * .9), 4.0

LAYERS = [concrete, dirt, grass, mud, sand, rock, snow, litter]

def bake(k):
    c, h, amp = LAYERS[k](); h = (h - h.min()) / (h.max() - h.min())
    dx = (np.roll(h, 1, 1) - np.roll(h, -1, 1)) * amp * 2; dy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) * amp * 2
    inv = 1 / np.sqrt(dx * dx + dy * dy + 1)
    n = np.stack([dx * inv * .5 + .5, dy * inv * .5 + .5, h], -1)
    # cavity shading gives the albedo depth even in flat light
    blur = np.asarray(Image.fromarray((np.tile(h, (3, 3))[S-64:2*S+64, S-64:2*S+64] * 255).astype('u1')).filter(ImageFilter.GaussianBlur(9)))[64:-64, 64:-64] / 255.
    c = c * np.clip(1 + (h - blur) * 1.1, .55, 1.3)[..., None]
    q = lambda a: (np.clip(a, 0, 1) * 255 + .5).astype('u1')
    return q(c), q(n)

# --- foliage -----------------------------------------------------------------
def finish(im, size, name):
    """Downsample and bleed colour under transparent texels so mips don't go black."""
    a = np.asarray(im.resize(size, Image.LANCZOS)).astype(float)
    w = a[..., 3:] / 255; mean = (a[..., :3] * w).sum((0, 1)) / w.sum()
    out = np.concatenate([mean + (a[..., :3] - mean) * np.clip(w * 4, 0, 1), a[..., 3:]], -1).astype('u1')
    Image.fromarray(out, 'RGBA').save(os.path.join(OUT, name), quality=88, method=4, exact=True)

def pine_branch(_=0):
    """One long-needled red-pine bough seen from above/side, stem runs bottom -> top."""
    r = np.random.default_rng(5); W = 1024; im = Image.new('RGBA', (W, W), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    def tuft(x, y, a, L, n, t):
        for k in range(n):
            b = a + r.normal() * .75; l = L * r.uniform(.6, 1.15); s = r.uniform(.6, 1.15) * (.62 + .5 * t)
            c = np.array([(86, 112, 50), (68, 98, 44), (108, 130, 62), (52, 80, 38)][r.integers(4)]) * s
            m = (x + np.cos(b) * l * .55, y + np.sin(b) * l * .55); e = b + r.normal() * .22
            d.line([(x, y), m, (m[0] + np.cos(e) * l * .5, m[1] + np.sin(e) * l * .5)], fill=tuple(int(v) for v in np.clip(c, 0, 255)) + (255,), width=4)
    def limb(x, y, a, L, w, dep):
        n = max(3, int(L / 34)); pts = [(x, y)]
        for k in range(n):
            a += r.normal() * .12; x += np.cos(a) * L / n; y += np.sin(a) * L / n; pts.append((x, y))
            if dep and k > 0 and k < n - 1:
                for sd in (-1, 1):
                    if r.random() < .85: limb(x, y, a + sd * r.uniform(.5, .95), L * r.uniform(.3, .5) * (1 - .5 * k / n), w * .55, dep - 1)
            if not dep or k >= n * .4: tuft(x, y, a, 62, 13 if dep else 11, r.random())
        d.line(pts, fill=(74, 52, 36, 255), width=max(3, int(w))); tuft(x, y, a, 70, 26, 1)
    limb(W / 2, W * .97, -np.pi / 2, W * .76, 15, 2); limb(W / 2, W * .93, -np.pi / 2 - .62, W * .40, 11, 1); limb(W / 2, W * .93, -np.pi / 2 + .62, W * .40, 11, 1)
    finish(im, (512, 512), 'pine_branch.webp')

def grass_card(_=0):
    r = np.random.default_rng(8); W, H = 1024, 1024; im = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    for i in range(95):
        t = i / 95; x = W / 2 + r.normal() * W * .15; h = H * r.uniform(.4, .95) * (1 - .25 * t); lean = r.normal() * W * .16 + (x - W / 2) * .7
        dry = r.random() < .33; tip = np.array((176, 160, 98) if dry else (140, 150, 74)); root = np.array((84, 78, 44) if dry else (54, 70, 30))
        w0 = r.uniform(9, 17); prev = None
        for k in range(13):
            s = k / 12; px = x + lean * s * s; py = H - h * s; w = w0 * (1 - s) ** .7 + 1
            if prev: d.polygon([(prev[0] - prev[2], prev[1]), (prev[0] + prev[2], prev[1]), (px + w, py), (px - w, py)], fill=tuple(int(v) for v in (root + (tip - root) * s) * r.uniform(.92, 1.06)) + (255,))
            prev = (px, py, w)
    finish(im, (256, 256), 'grass_card.webp')

def bark(_=0):
    global S
    m = spec(81, 1.4, 2); wx, wy = (spec(82, 1.6, 3) - .5) * 2.2, (spec(83, 1.6, 3) - .5) * 1.2
    f1, f2, i = cells(84, 12, (wx, wy)); plate = ss(0, .22, f2 - f1); h = plate * (.55 + .45 * i) * .8 + .2 * m
    c = mix(rgb(.13, .09, .065), rgb(.46, .33, .24), h); c = mix(c, rgb(.55, .34, .22), ss(.55, .9, i) * plate * .45)
    im = Image.fromarray((np.clip(c, 0, 1) * 255).astype('u1')).resize((256, 512), Image.LANCZOS); im.save(os.path.join(OUT, 'bark.webp'), quality=85)

def job(k): return bake(k) if isinstance(k, int) else globals()[k]()

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    with ProcessPoolExecutor(6) as ex: res = list(ex.map(job, [*range(8), 'pine_branch', 'grass_card', 'bark']))
    alb = np.concatenate([a for a, _ in res[:8]]); nrm = np.concatenate([n for _, n in res[:8]])
    Image.fromarray(alb).save(os.path.join(OUT, 'ground_albedo.webp'), quality=78, method=4)
    Image.fromarray(nrm).save(os.path.join(OUT, 'ground_normal.webp'), quality=72, method=4)
    if len(sys.argv) > 1:
        p = Image.new('RGB', (1600, 1200), (90, 120, 150))
        for k in range(8): p.paste(Image.fromarray(res[k][0]).resize((400, 400)), (k % 4 * 400, k // 4 * 400))
        for k, n in enumerate(['pine_branch', 'grass_card', 'bark']):
            t = Image.open(os.path.join(OUT, n + '.webp')).convert('RGBA').resize((400, 400)); p.paste(t, (k * 400, 800), t)
        p.save(sys.argv[1], quality=90)
