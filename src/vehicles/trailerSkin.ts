import * as THREE from 'three';

/** Pictures on the trailers in one sheet: planks, chequer plate, film-faced plywood, plate, stickers. */
const S = 1024;
type Cell = [number, number, number, number];
const cell = (x: number, y: number, w: number, h: number, e = 1.5): Cell => [(x + e) / S, 1 - (y + h - e) / S, (x + w - e) / S, 1 - (y + e) / S];
/** Tiles have a border of the same pattern, so that far away nothing bleeds in from next door */
const TILE = 32;
export const SKIN = {
  planks: [0, 1, 2, 3].map((i) => cell(i * 128, 0, 128, S, 4)),
  chequer: cell(512, 0, 256, 256, TILE), ply: cell(768, 0, 256, 256, TILE),
  plate: cell(512, 256, 256, 60), tape: cell(768, 256, 256, 28), chevron: cell(768, 290, 256, 60),
  dealer: cell(512, 352, 512, 66), type: cell(768, 430, 128, 90),
  kg: [0, 1, 2, 3].map((i) => cell(512, 430 + i * 50, 250, 46))
};

let sheet: { map: THREE.Texture; normalMap: THREE.Texture } | null = null;
export function trailerSkin(): { map: THREE.Texture; normalMap: THREE.Texture } {
  if (sheet) return sheet;
  const make = (read: boolean): CanvasRenderingContext2D => { const c = document.createElement('canvas'); c.width = c.height = S; return c.getContext('2d', { willReadFrequently: read })!; };
  const g = make(false), r = make(true);
  r.fillStyle = '#808080'; r.fillRect(0, 0, S, S);
  let s = 4711;
  const rnd = (): number => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const inside = (x: number, y: number, w: number, h: number, draw: (c: CanvasRenderingContext2D, relief: boolean) => void): void => {
    for (const c of [g, r]) { const keep = s; c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip(); c.translate(x, y); draw(c, c === r); c.restore(); if (c === g) s = keep; }
  };
  // Weathered larch: grain along the board, a few knots, two screws at every beam
  for (let i = 0; i < 4; i++) inside(i * 128, 0, 128, S, (c, relief) => {
    const tone = 0.9 + rnd() * 0.24;
    c.fillStyle = relief ? '#a0a0a0' : `rgb(${132 * tone},${104 * tone},${76 * tone})`; c.fillRect(0, 0, 128, S);
    const knots = Array.from({ length: 3 }, () => [18 + rnd() * 92, rnd() * S, 5 + rnd() * 6]);
    for (let n = 0; n < 110; n++) {
      const x0 = rnd() * 132 - 2, dark = rnd() < 0.62, a = 0.05 + rnd() * 0.24, w = 0.6 + rnd() * 2, y0 = rnd() < 0.5 ? 0 : rnd() * S, y1 = Math.min(S, y0 + 260 + rnd() * S);
      c.strokeStyle = relief ? `rgba(${dark ? '60,60,60' : '210,210,210'},${a})` : `rgba(${dark ? '52,36,22' : '196,170,134'},${a})`; c.lineWidth = w; c.beginPath();
      for (let y = y0; y <= y1; y += 26) { let x = x0 + Math.sin(y * 0.006 + i * 2) * 5 + Math.sin(y * 0.017 + n * 0.02) * 1.5; for (const [kx, ky, kr] of knots) { const d = (y - ky) / (kr * 3); x += Math.sign(x0 - kx || 1) * kr * Math.exp(-d * d) * Math.exp(-Math.abs(x0 - kx) / 26); } c.lineTo(x, y); }
      c.stroke();
    }
    for (const [x, y, q] of knots) for (let k = 3; k > 0; k--) { c.fillStyle = relief ? `rgba(70,70,70,.35)` : `rgba(58,37,20,.42)`; c.beginPath(); c.ellipse(x, y, (q * k) / 3, (q * 1.5 * k) / 3, 0, 0, 7); c.fill(); }
    // Worn grey where feet and loads go
    if (!relief) for (let n = 0; n < 16; n++) { const x = rnd() * 128, y = rnd() * S, q = 30 + rnd() * 70, f = c.createRadialGradient(x, y, 0, x, y, q); f.addColorStop(0, `rgba(${rnd() < 0.5 ? '150,142,130' : '56,46,36'},.2)`); f.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = f; c.fillRect(0, 0, 128, S); }
    for (const y of [22, S * 0.26, S * 0.5, S * 0.74, S - 22]) for (const x of [34, 94]) { c.fillStyle = relief ? '#404040' : '#2a221a'; c.beginPath(); c.arc(x, y, 5.5, 0, 7); c.fill(); c.fillStyle = relief ? '#8a8a8a' : '#a7aaad'; c.beginPath(); c.arc(x, y, 4, 0, 7); c.fill(); c.fillStyle = relief ? '#303030' : '#3a3d40'; c.fillRect(x - 2.4, y - 0.8, 4.8, 1.6); c.fillRect(x - 0.8, y - 2.4, 1.6, 4.8); }
  });
  // Chequer plate: bars crosswise in turns
  inside(512, 0, 256, 256, (c, relief) => {
    c.fillStyle = relief ? '#606060' : '#b2b7bb'; c.fillRect(0, 0, 256, 256);
    if (!relief) for (let i = 0; i < 260; i++) { c.fillStyle = `rgba(${rnd() < 0.5 ? '70,74,78' : '236,240,243'},${rnd() * 0.12})`; c.fillRect(rnd() * 256, rnd() * 256, 1 + rnd() * 26, 1); }
    for (let i = -1; i < 9; i++) for (let j = -1; j < 9; j++) { c.save(); c.translate(i * 32 + 16, j * 32 + 16); c.rotate(((i + j) & 1 ? 1 : -1) * Math.PI / 4); const w = 26, h = 7; if (!relief) { c.fillStyle = 'rgba(30,33,36,.5)'; c.beginPath(); c.ellipse(1, 1.5, w / 2 + 1, h / 2 + 1, 0, 0, 7); c.fill(); } c.fillStyle = relief ? '#e0e0e0' : '#dfe3e6'; c.beginPath(); c.ellipse(0, 0, w / 2, h / 2, 0, 0, 7); c.fill(); c.restore(); }
  });
  // Film-faced plywood with its hexagon grip
  inside(768, 0, 256, 256, (c, relief) => {
    c.fillStyle = relief ? '#909090' : '#4c3426'; c.fillRect(0, 0, 256, 256);
    c.strokeStyle = relief ? '#404040' : '#2c1d14'; c.lineWidth = 1.6;
    const a = 6.4, w = 12.8, h = 64 / 6; // the pattern repeats on 192 px
    for (let j = -1; j < 26; j++) for (let i = -1; i < 22; i++) { const x = i * w + (j & 1 ? a : 0), y = j * h; c.beginPath(); for (let k = 0; k < 6; k++) { const q = (k + 0.5) * Math.PI / 3; c.lineTo(x + Math.cos(q) * 5.4, y + Math.sin(q) * 5.4); } c.closePath(); c.stroke(); }
  });
  g.textAlign = 'center'; g.textBaseline = 'middle';
  inside(512, 256, 256, 60, (c, relief) => { if (relief) return; c.fillStyle = '#f2f3f1'; c.fillRect(0, 0, 256, 60); c.fillStyle = '#1c49b4'; c.fillRect(0, 0, 25, 60); c.fillStyle = '#fff'; c.font = 'bold 13px Arial'; c.fillText('TR', 13, 50); c.strokeStyle = '#15181c'; c.lineWidth = 4; c.strokeRect(2, 2, 252, 56); c.fillStyle = '#15181c'; c.font = 'bold 41px "Arial Narrow", Arial'; c.fillText('07 ABO 07', 141, 32, 208); });
  inside(768, 256, 256, 28, (c, relief) => { if (relief) return; for (let i = 0; i < 4; i++) { c.fillStyle = i & 1 ? '#e4e6e6' : '#b3140f'; c.fillRect(i * 64, 0, 64, 28); } c.strokeStyle = 'rgba(255,255,255,.12)'; c.lineWidth = 1; for (let i = -28; i < 256; i += 7) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + 28, 28); c.moveTo(i + 28, 0); c.lineTo(i, 28); c.stroke(); } });
  inside(768, 290, 256, 60, (c, relief) => { if (relief) return; c.fillStyle = '#e8e9e8'; c.fillRect(0, 0, 256, 60); c.fillStyle = '#b3140f'; for (let i = -1; i < 5; i++) { c.beginPath(); c.moveTo(i * 64, 60); c.lineTo(i * 64 + 32, 60); c.lineTo(i * 64 + 92, 0); c.lineTo(i * 64 + 60, 0); c.fill(); } });
  g.clearRect(512, 352, 512, 270);
  const word = (x: number, y: number, w: number, h: number, text: string, font: string): void => { g.font = font; g.fillStyle = '#f4f4f0'; g.fillText(text, x + w / 2, y + h / 2 + 2, w - 10); };
  word(512, 352, 512, 66, 'AHMET BAYIK OTO', 'italic 900 58px "Arial Black", Arial');
  ['1300 KG', '2000 KG', '1700 KG', '3000 KG'].forEach((t, i) => word(512, 430 + i * 50, 250, 46, t, '900 38px "Arial Black", Arial'));
  inside(768, 430, 128, 90, (c, relief) => { if (relief) return; c.fillStyle = '#c3c8cb'; c.fillRect(0, 0, 128, 90); c.fillStyle = '#22262a'; c.font = 'bold 13px Arial'; c.fillText('AHMET BAYIK OTO', 64, 13, 118); for (let i = 0; i < 5; i++) { c.fillRect(8, 26 + i * 12, 44, 2); c.fillRect(60, 24 + i * 12, 30 + ((i * 17) % 28), 5); } c.strokeStyle = '#5a6064'; c.lineWidth = 2; c.strokeRect(2, 2, 124, 86); });

  // Relief into a normal map
  const rel = r.getImageData(0, 0, S, S), d = rel.data, h = new Uint8Array(S * S);
  for (let i = 0; i < h.length; i++) h[i] = d[i * 4];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const o = y * S, i = o + x, nx = (h[o + Math.max(0, x - 1)] - h[o + Math.min(S - 1, x + 1)]) / 110, ny = (h[Math.min(S - 1, y + 1) * S + x] - h[Math.max(0, y - 1) * S + x]) / 110, l = 127 / Math.sqrt(nx * nx + ny * ny + 1);
    d[i * 4] = 128 + nx * l; d[i * 4 + 1] = 128 + ny * l; d[i * 4 + 2] = 128 + l; d[i * 4 + 3] = 255;
  }
  r.putImageData(rel, 0, 0);
  const tex = (c: CanvasRenderingContext2D, srgb: boolean): THREE.Texture => { const t = new THREE.CanvasTexture(c.canvas); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.userData.shared = true; return t; };
  return (sheet = { map: tex(g, true), normalMap: tex(r, false) });
}
