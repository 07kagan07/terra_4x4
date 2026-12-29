// Paints the pictures of the land under the big map (key M) into public/maps/photos.
// Run it again after the land, the roads or the buildings of a map were changed:
//   npm run dev                     (or any other server with the game)
//   PUPPETEER=<folder with node_modules/puppeteer-core> CHROME=<chrome.exe> node scripts/bakeMapPhotos.mjs <address> [map ...]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const puppeteer = createRequire(path.join(process.env.PUPPETEER ?? process.cwd(), 'x.js'))('puppeteer-core');
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'maps', 'photos'), index = path.join(out, 'index.json');
const [address = 'http://localhost:5173', ...wish] = process.argv.slice(2);
/** Level of detail: 2 is 6 m per pixel, about 1 MB a map; closer up the game paints for itself */
const MAPS = { orman_parkuru: 2, kanyon_parkuru: 2, buzul_parkuru: 2, nehir_parkuru: 2, orman_bolgesi: 2, kanyon_bolgesi: 2, buzul_bolgesi: 2, nehir_bolgesi: 2, dort_diyar: 2, konyaalti_feslikan: 2 };
const SHEET = 8;

fs.mkdirSync(out, { recursive: true });
const b = await puppeteer.launch({ executablePath: process.env.CHROME, headless: 'new', protocolTimeout: 600000, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
try {
  const page = await b.newPage();
  await page.evaluateOnNewDocument((code) => { if (code) localStorage.setItem('terra_map_code', code); }, process.env.MAP_CODE ?? '');
  await page.goto(`${address}/?debug`);
  await page.waitForFunction('window.__app', { timeout: 120000 });
  for (const map of wish.length ? wish : Object.keys(MAPS)) {
    const p = await page.evaluate(async (map, l) => {
      const a = window.__app;
      await a.startSession('ranger', '#c6ccd2', map === 'konyaalti_feslikan' ? 'konyaalti' : 'kamp', map, null);
      a.renderer?.setAnimationLoop?.(null);
      return a.bigMap.land.plan(l);
    }, map, MAPS[map]);
    for (const f of fs.readdirSync(out)) if (f.startsWith(`${map}_`)) fs.rmSync(path.join(out, f));
    let size = 0;
    for (let j = p.j0; j <= p.j1; j += SHEET) for (let i = p.i0; i <= p.i1; i += SHEET) {
      const url = await page.evaluate((p, i, j) => window.__app.bigMap.land.bake(p, i, j), p, i, j), data = Buffer.from(url.split(',')[1], 'base64');
      fs.writeFileSync(path.join(out, `${map}_${(i - p.i0) / SHEET}_${(j - p.j0) / SHEET}.webp`), data);
      size += data.length;
    }
    const all = fs.existsSync(index) ? JSON.parse(fs.readFileSync(index, 'utf8')) : {};
    all[map] = p;
    fs.writeFileSync(index, JSON.stringify(all));
    console.log(map, JSON.stringify(p), `${Math.round(size / 1024)} KB`);
  }
} finally { await b.close(); }
