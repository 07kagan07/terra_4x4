"""Paints the boughs of the conifers into public/textures/conifer.webp (1024 x 1024).
Usage: python scripts/bakeConifers.py [preview.png]   (needs numpy + pillow)

Upper half: needles. Two flat spruce sprays (256 x 512 each, stem at the bottom) and one clump of red pine (512 x 512).
Lower half: the snow lying on the same three. Alpha is its thickness: the shader lets it grow from the twigs outwards.
Cells must match CELL in src/render/foliage.ts
"""
import os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'textures', 'conifer.webp')
K = 3  # painted larger, then reduced

class Bough:
    """Needles and snow of one cell. Strokes are collected first and drawn from the lowest to the highest."""
    def __init__(self, w, h, seed):
        self.w, self.h, self.r, self.strokes, self.loads = w * K, h * K, np.random.default_rng(seed), [], []

    def needles(self, pts, z, length, spread, step, lit, hue, width):
        """`pts`: middle line of a twig. Needles stand off to both sides and point forward."""
        r, n = self.r, len(pts) - 1
        for i in range(n):
            (x, y), (X, Y) = pts[i], pts[i + 1]
            a, d = np.arctan2(Y - y, X - x), np.hypot(X - x, Y - y)
            self.strokes.append((z - .02, [(x, y), (X, Y)], (66, 46, 32), 1.5 * K))
            for q in range(max(1, int(d / (step * K)))):
                f, t = r.random(), (i + r.random()) / n
                for s in (-1, 1):
                    b = a + s * spread * r.uniform(.45, 1.15) * (1 - .55 * t ** 3); l = length * K * r.uniform(.65, 1.15); dark = r.random() < .4
                    c = np.array(hue[r.integers(len(hue))]) * lit * r.uniform(.8, 1.2) * (.8 + .4 * t) * (.58 if dark else 1)
                    p = (x + (X - x) * f, y + (Y - y) * f); m = (p[0] + np.cos(b) * l * .55, p[1] + np.sin(b) * l * .55); e = b - s * r.uniform(0, .3)
                    self.strokes.append((z - (.015 if dark else 0) + r.random() * .01, [p, m, (m[0] + np.cos(e) * l * .45, m[1] + np.sin(e) * l * .45)], tuple(c), width * K))

    def load(self, pts, w0, w1):
        """Snow along a twig, `w0` wide at its root and `w1` at its tip"""
        n = len(pts) - 1
        for i in range(n):
            a, b = np.array(pts[i]), np.array(pts[i + 1])
            for f in np.linspace(0, 1, 5): self.loads.append((*(a + (b - a) * f), (w0 + (w1 - w0) * (i + f) / n) * K * self.r.uniform(.75, 1.2)))

    def path(self, x, y, a, L, n, turn, wob=.05):
        pts = [(x, y)]
        for _ in range(n):
            a += turn / n + self.r.normal() * wob; x += np.cos(a) * L / n; y += np.sin(a) * L / n; pts.append((x, y))
        return pts

    def render(self):
        w, h = self.w, self.h
        im = Image.new('RGBA', (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
        for _, p, c, k in sorted(self.strokes, key=lambda s: s[0]): d.line(p, fill=(*[int(min(255, v)) for v in c], 255), width=max(1, round(k)))
        # Nothing may touch the rim: the neighbour lies behind it
        m = 3 * K; hole = Image.new('L', (w, h), 0); hole.paste(255, (m, m, w - m, h)); a = np.asarray(im).copy(); a[..., 3] = np.minimum(a[..., 3], np.asarray(hole))
        green = reduce(a, w // K, h // K)
        # Snow: soft heaps, highest over the twigs
        t = Image.new('L', (w, h), 0); e = ImageDraw.Draw(t)
        for x, y, q in self.loads: e.ellipse((x - q, y - q, x + q, y + q), fill=255)
        full = np.asarray(t.resize((w // K, h // K), Image.LANCZOS).filter(ImageFilter.GaussianBlur(1.0)), float) / 255
        soft = np.asarray(t.resize((w // K, h // K), Image.LANCZOS).filter(ImageFilter.GaussianBlur(4.5)), float) / 255
        g = self.r.random((h // K // 5 + 2, w // K // 5 + 2)); lump = np.asarray(Image.fromarray((g * 255).astype('u1')).resize((w // K, h // K), Image.BICUBIC), float) / 255
        thick = np.clip(full * (.28 + .62 * soft + .62 * (lump - .5)), 0, 1)
        gy, gx = np.gradient(soft * 9 + lump * 1.6 + full * 1.2)
        light = np.clip(.90 - .17 * gx - .10 * gy, .62, 1) * (.86 + .14 * soft)
        rgb = np.stack([light * 236, light * 243, 252 * (light * .75 + .25)], -1)
        thick[:, :3] = thick[:, -3:] = 0; thick[:3] = 0
        return green, np.dstack([rgb, thick * 255])

def reduce(a, w, h):
    """Averages the colour of what is opaque; clear points get the colour of the needles around them"""
    f = a.astype(float) / 255; f[..., :3] *= f[..., 3:]
    f = f.reshape(h, K, w, K, 4).mean((1, 3)); rgb, al = f[..., :3], f[..., 3:]
    im = lambda v, q: np.stack([np.asarray(Image.fromarray(np.clip(v[..., c] * 255, 0, 255).astype('u1')).filter(ImageFilter.BoxBlur(q)), float) / 255 for c in range(v.shape[2])], -1)
    near, far = im(rgb, 4) / (im(al, 4) + 1e-4), rgb.sum((0, 1)) / al.sum()
    k = np.clip(im(al, 4) * 6, 0, 1); fill = near * k + far * (1 - k)
    return np.concatenate([(fill * (1 - al) + rgb) * 255, al * 255], -1)

def spray(seed, twigs, wide):
    """Flat bough of spruce: comb of side twigs, each with its own small comb"""
    W, H = 256, 512; b = Bough(W, H, seed); r = b.r; hue = [(80, 108, 58), (68, 97, 54), (98, 124, 66), (60, 86, 50)]
    stem = b.path(W * K / 2, H * K - 1, -np.pi / 2, (H - 34) * K, 22, 0, .035)
    stem = [(W * K / 2 + (x - W * K / 2) * .6, y) for x, y in stem]
    at = lambda f: tuple(np.array(stem[int(f * 21)]) + (np.array(stem[int(f * 21) + 1]) - np.array(stem[int(f * 21)])) * (f * 21 % 1))
    b.strokes += [(.5, [stem[i], stem[i + 1]], (74, 54, 38), (6.5 - 5 * i / 22) * K) for i in range(22)]
    b.needles(stem[4:], .52, 11, .85, 1.5, .95, hue, 1.05); b.load(stem, 5, 3.4)
    for i in range(twigs):
        for s in (-1, 1):
            if r.random() < .07: continue
            f = .05 + (i + r.uniform(0, .8)) / twigs * .90; x, y = at(min(.985, f))
            L = K * wide * np.sin(np.pi * min(1, .24 + f * .74)) ** .75 * r.uniform(.62, 1.08) + 15 * K
            a = -np.pi / 2 + s * (1.12 - f * .52 + r.normal() * .09); z = r.random() * .5; lit = .62 + z * .95
            p = b.path(x, y, a, L, 7, -s * .35)
            b.needles(p, z, 10, .85, 1.35, lit, hue, 1.05); b.load(p, 4.8, 2.6)
            n = int(L / K / 15)
            for j in range(1, n):
                for o in (-1, 1):
                    if r.random() < .18: continue
                    q = j / n; X, Y = p[min(6, int(q * 7))]; l = L * (.40 - .24 * q) * r.uniform(.6, 1.1) + 6 * K
                    c = b.path(X, Y, a - s * .35 * q + o * r.uniform(.6, .95), l, 3, -o * .3)
                    b.needles(c, z - .04 + .06 * r.random(), 9, .85, 1.4, lit * r.uniform(.8, 1.15), hue, 1.0); b.load(c, 3.8, 2.0)
    return b.render()

def clump(seed):
    """End of a branch of red pine: long soft needles in brushes at the tips of the twigs"""
    W = H = 512; b = Bough(W, H, seed); r = b.r; hue = [(100, 128, 58), (84, 112, 52), (122, 146, 70), (68, 96, 46)]; c0 = np.array([W * K / 2, H * K * .66])
    root = b.path(W * K / 2, H * K - 1, -np.pi / 2, H * K * .34, 6, .12)
    b.strokes += [(-1, [root[i], root[i + 1]], (84, 58, 40), (9 - i * .7) * K) for i in range(6)]
    n = 34
    for i in range(n):
        a = -np.pi / 2 + (i / (n - 1) - .5) * 5.2 + r.normal() * .1; far = r.uniform(.30, 1); R = np.array([.39 * W, .46 * H]) * K * far
        tip = c0 + np.array([np.cos(a), np.sin(a) * (1 if np.sin(a) < 0 else .55)]) * R; o = np.array(root[4 if i % 2 else 5]); mid = (o + tip) / 2 + r.normal(size=2) * 9 * K
        t = np.linspace(0, 1, 9)[:, None]; p = (1 - t) ** 2 * o + 2 * t * (1 - t) * mid + t ** 2 * tip; z = (1 - far) * .5 + r.random() * .5; lit = .46 + .72 * z + r.random() * .16
        b.strokes += [(z - .3, [tuple(p[k]), tuple(p[k + 1])], (86, 60, 42), (4.6 - k * .35) * K) for k in range(8)]
        q = [tuple(v) for v in p[4:]]
        b.needles(q, z, 36, .95, 1.15, lit, hue, 1.25); b.load(q[::2], 7, 12); b.load([(x + r.normal() * 9 * K, y + r.normal() * 9 * K) for x, y in q], 3, 6)
        # The brush at the very tip
        e = np.arctan2(*(p[-1] - p[-2])[::-1]); g = [q[-1], (q[-1][0] + np.cos(e) * 7 * K, q[-1][1] + np.sin(e) * 7 * K)]
        for _ in range(5): b.needles(g, z + .01, 38, 1.0, 1.0, lit * 1.08, hue, 1.25)
    return b.render()

if __name__ == '__main__':
    sheet = np.zeros((1024, 1024, 4))
    for (g, s), x in ((spray(4, 18, 116), 0), (spray(11, 15, 120), 256), (clump(6), 512)):
        sheet[:512, x:x + g.shape[1]] = g; sheet[512:, x:x + g.shape[1]] = s
    im = Image.fromarray(np.clip(sheet, 0, 255).astype('u1'), 'RGBA'); im.save(OUT, quality=86, method=5, exact=True)
    print(OUT, os.path.getsize(OUT) // 1024, 'KB', 'cover', [round(float((sheet[:512, x:x + w, 3] > 92).mean()), 2) for x, w in ((0, 256), (256, 256), (512, 512))])
    if len(sys.argv) > 1:
        a = sheet[..., 3:] / 255; bg = np.array([120, 160, 215.]); up = sheet[:512, :, :3] * a[:512] + bg * (1 - a[:512])
        k = np.clip((a[512:] - .22) / .18, 0, 1); low = sheet[512:, :, :3] * k + up * (1 - k)
        Image.fromarray(np.clip(np.vstack([up, low]), 0, 255).astype('u1')).save(sys.argv[1])
