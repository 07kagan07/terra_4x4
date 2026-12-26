import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { attachMultiplayerRelay } from './mpRoomRelay.mjs';
import { startHttpsTwin } from './httpsTwin.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, '..', 'dist');
const port = Number(process.env.PORT) || 3000;
/** On the internet the host in front of us does https, and rooms of strangers stay out of the list. */
const isPublic = process.env.PUBLIC === '1' || process.env.RENDER === 'true';

/** Compressed copies of the text files, made once per version of a file */
const packed = new Map();
function compressed(file, mtimeMs, encoding) {
  const key = `${encoding}:${file}`, hit = packed.get(key);
  if (hit?.mtimeMs === mtimeMs) return hit.body;
  const body = new Promise((resolve, reject) => {
    const raw = fs.readFileSync(file), done = (e, out) => (e ? reject(e) : resolve(out));
    if (encoding === 'br') zlib.brotliCompress(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 } }, done);
    else zlib.gzip(raw, done);
  });
  packed.set(key, { mtimeMs, body });
  return body;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2'
};

const serve = async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end();
    return;
  }
  let reqUrl;
  try {
    reqUrl = new URL(req.url || '/', 'http://localhost');
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }
  if (reqUrl.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  let decodedPath = '/';
  try {
    decodedPath = decodeURIComponent(reqUrl.pathname);
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }

  const relativePath = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
  const resolved = path.resolve(distDir, relativePath);

  // Prevent path traversal outside dist/
  if (!resolved.startsWith(distDir + path.sep) && resolved !== path.join(distDir, 'index.html')) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  let filePath = resolved;
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    // SPA fallback to index.html for routes without a file extension
    if (!path.extname(relativePath)) {
      filePath = path.join(distDir, 'index.html');
    } else {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
  }

  if (!fs.existsSync(filePath)) {
    res.writeHead(404);
    res.end('dist/index.html not found. Run npm run build first.');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const { mtimeMs, size } = fs.statSync(filePath), etag = `"${size.toString(36)}-${Math.floor(mtimeMs).toString(36)}"`;
  const headers = {
    'Content-Type': contentType,
    ETag: etag,
    // Built files carry a hash in their name; everything else is asked for again and usually answered with 304.
    'Cache-Control': relativePath.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'X-Frame-Options': 'SAMEORIGIN'
  };
  if (String(req.headers['if-none-match'] || '').replace('W/', '') === etag) {
    res.writeHead(304, headers);
    res.end();
    return;
  }
  const accept = String(req.headers['accept-encoding'] || ''), encoding = !/^(text|application)\//.test(contentType) ? null : /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : null;
  if (encoding) {
    const body = await compressed(filePath, mtimeMs, encoding);
    res.writeHead(200, { ...headers, 'Content-Encoding': encoding, 'Content-Length': body.length, Vary: 'Accept-Encoding' });
    res.end(req.method === 'HEAD' ? undefined : body);
    return;
  }
  res.writeHead(200, { ...headers, 'Content-Length': size });
  if (req.method === 'HEAD') res.end();
  else fs.createReadStream(filePath).on('error', () => res.destroy()).pipe(res);
};
const handler = (req, res) => {
  serve(req, res).catch(() => {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
};
const server = http.createServer(handler);

attachMultiplayerRelay(server, '/mp', { isPublic });
if (!isPublic) startHttpsTwin(server, handler);

server.listen(port, '0.0.0.0', () => {
  console.log(`[TERRA 4x4 MP] http://0.0.0.0:${port} (WS: /mp)`);
});
