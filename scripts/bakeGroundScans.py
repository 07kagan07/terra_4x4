"""Bakes scanned CC0 materials into the ground layers of public/textures/, over the drawn ones of bakeTextures.py.
Usage: python scripts/bakeGroundScans.py <folder with the scans> [preview.jpg]   (needs numpy + pillow)

Sources, all CC0 1.0, 1K JPG (colour, OpenGL normal, displacement, AO):
  Poly Haven (polyhaven.com)  rocky_trail, brown_mud_03, rock_face_03, snow_02, forrest_ground_03, forrest_ground_01
      as <id>_diff.jpg, <id>_nor.jpg, <id>_disp.jpg, <id>_ao.jpg
  ambientCG (ambientcg.com)   Grass004, Ground080, Asphalt015   as unpacked folders of the 1K-JPG archives

Every layer keeps the average colour and the slow height waves of the drawn layer it replaces: the far view, the
puddles and the tints of the maps rely on them, and mud has to stay as dark as the driver knows it.
"""
import os, sys
import numpy as np
from PIL import Image
import bakeTextures as B

S, SRC = B.S, sys.argv[1]
lin = lambda c: np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
srgb = lambda c: np.where(c <= .0031308, c * 12.92, 1.055 * np.clip(c, 1e-9, None) ** (1 / 2.4) - .055)

def img(path, mode):
    im = Image.open(os.path.join(SRC, path)).convert(mode)
    return np.asarray(im if im.size == (S, S) else im.resize((S, S), Image.LANCZOS)) / 255.

def scan(name):
    if os.path.isdir(os.path.join(SRC, name)):
        f = lambda s: f'{name}/{name}_1K-JPG_{s}.jpg'
        return img(f('Color'), 'RGB'), img(f('NormalGL'), 'RGB'), img(f('Displacement'), 'L'), img(f('AmbientOcclusion'), 'L') if os.path.exists(os.path.join(SRC, f('AmbientOcclusion'))) else np.ones((S, S))
    return img(name + '_diff.jpg', 'RGB'), img(name + '_nor.jpg', 'RGB'), img(name + '_disp.jpg', 'L'), img(name + '_ao.jpg', 'L')

def blur(a, sigma):
    """Gaussian that wraps around the tile."""
    k = np.fft.fftfreq(S); g = np.exp(-2 * (np.pi * sigma) ** 2 * (k[:, None] ** 2 + k[None, :] ** 2))
    if a.ndim == 3: return np.stack([blur(a[..., i], sigma) for i in range(a.shape[2])], -1)
    return np.real(np.fft.ifft2(np.fft.fft2(a) * g))

def layer(k, name, sat=1., flat=.75, bump=1., relief=.15, cavity=.8, under=None, floor=0., tint=(1, 1, 1)):
    """flat: how far slow brightness changes are taken out, because they are what the eye finds in a repeat."""
    old_c, old_n = B.bake(k)
    c, n, h, ao = scan(name)
    if under: c, n, h, ao = under(c, n, h, ao)
    c = lin(c); lum = c @ np.array([.3, .55, .15])
    c = c * ((lum.mean() / np.clip(blur(lum, 90), .02, None)) ** flat)[..., None] * (ao ** cavity)[..., None]
    c = (lum := c @ np.array([.3, .55, .15]))[..., None] * (1 - sat) + c * sat
    if floor: c = c.mean((0, 1)) * floor + np.maximum(c - c.mean((0, 1)) * floor, 0)
    c = np.clip(c, 0, None) * lin(old_c / 255.).mean((0, 1)) * np.array(tint) / c.mean((0, 1))
    high = h - blur(h, 60); high = np.clip(high / high.std(), -2.6, 2.6) * relief
    low = blur(old_n[..., 2] / 255., 14)
    xy = (n[..., :2] * 2 - 1) * np.array([1, -1]) / np.clip(n[..., 2:] * 2 - 1, .2, 1) * bump
    xy = xy / np.sqrt((xy ** 2).sum(-1, keepdims=True) + 1)
    q = lambda a: (np.clip(a, 0, 1) * 255 + .5).astype('u1')
    print(k, name, 'normal spread', round(float(xy.std()), 3), 'was', round(float((old_n[..., :2] / 127.5 - 1).std()), 3), flush=True)
    return q(srgb(c)), q(np.concatenate([xy * .5 + .5, np.clip(low + high, 0, 1)[..., None]], -1))

def moss(c, n, h, ao):
    """Green of the clearing next door grows through the needles in patches."""
    c2, n2, h2, ao2 = scan('forrest_ground_01')
    c2 = srgb(lin(c2) * .62)
    t = B.ss(.50, .64, B.spec(74, 1.7, 2) + (h2 - h) * .25)[..., None]
    return c + (c2 - c) * t, n + (n2 - n) * t, h + (h2 - h) * t[..., 0], ao + (ao2 - ao) * t[..., 0]

LAYERS = {
    1: dict(name='rocky_trail', bump=1., sat=.95),
    2: dict(name='Grass004', bump=.9),
    3: dict(name='brown_mud_03', bump=1.15, relief=.17),
    4: dict(name='Ground080', bump=1.3),
    5: dict(name='rock_face_03', bump=1.3, sat=.35, relief=.18),
    6: dict(name='snow_02', bump=1.2, floor=.85, cavity=.2, flat=.9),
    7: dict(name='forrest_ground_03', bump=1.2, under=moss, tint=(.88, 1.02, 1.05)),
}

def bake(k):
    return layer(k, **LAYERS[k]) if k in LAYERS else B.bake(k)

def asphalt():
    """Rolled chippings for roadMaterial.ts: normal x, normal y, root of brightness / 0.6, below each other."""
    c, n, _, ao = scan('Asphalt015'); lum = lin(c) @ np.array([.3, .55, .15])
    lum = lum * (lum.mean() / blur(lum, 60)) * ao ** .5; lum = lum / lum.mean() * 0.0772
    n = n * 2 - 1
    return np.concatenate([n[..., 0] * .5 + .5, -n[..., 1] * .5 + .5, np.sqrt(np.clip(lum / .6, 0, 1))])

if __name__ == '__main__':
    Image.fromarray((np.clip(asphalt(), 0, 1) * 255 + .5).astype('u1')).save(os.path.join(B.OUT, 'asphalt.webp'), quality=60, method=6)
    if len(sys.argv) > 2 and sys.argv[2] == 'asphalt': sys.exit()
    res = [bake(k) for k in range(8)]
    alb = np.concatenate([a for a, _ in res]); nrm = np.concatenate([n for _, n in res])
    if len(sys.argv) > 2:
        p = Image.new('RGB', (2048, 2048))
        for k in range(8):
            p.paste(Image.fromarray(res[k][0]).resize((512, 512), Image.LANCZOS), (k % 4 * 512, k // 4 * 1024))
            p.paste(Image.fromarray(res[k][1]).resize((512, 512), Image.LANCZOS), (k % 4 * 512, k // 4 * 1024 + 512))
        p.save(sys.argv[2], quality=90)
        np.save(sys.argv[2] + '.npy', np.concatenate([alb, nrm], -1))
    Image.fromarray(alb).save(os.path.join(B.OUT, 'ground_albedo.webp'), quality=82, method=6)
    # One grey picture per channel: lossy WebP halves the resolution of colour, which cost a coloured normal map most of its detail.
    for i, name in enumerate(['nx', 'ny', 'height']):
        Image.fromarray(nrm[..., i]).save(os.path.join(B.OUT, f'ground_{name}.webp'), quality=[45, 45, 35][i], method=6)
