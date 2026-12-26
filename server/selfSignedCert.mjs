import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Browsers open the microphone only on localhost or over https, so players on the local network need https for the
 * radio. This makes a self-signed certificate once and keeps it in server/.cert (the browser warns on the first visit).
 */
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '.cert');
const VALID_DAYS = 3650;

export function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) out.push(a.address);
  }
  // Home networks first; virtual adapters (WSL, Docker, VPN) usually sit in 172.16/12 or 10/8
  const rank = (ip) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : 2);
  return out.sort((a, b) => rank(a) - rank(b));
}

// ---- just enough DER to write one certificate
function der(tag, ...parts) {
  const body = Buffer.concat(parts);
  const n = body.length;
  const len = n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255];
  return Buffer.concat([Buffer.from([tag, ...len]), body]);
}
const seq = (...p) => der(0x30, ...p);
const oid = (...bytes) => der(0x06, Buffer.from(bytes));
const time = (d) => der(0x18, Buffer.from(d.toISOString().replace(/[-:T]/g, '').slice(0, 14) + 'Z'));

function makeCertificate() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const serial = crypto.randomBytes(16);
  serial[0] = (serial[0] & 0x7f) | 0x40;
  const ecdsaSha256 = seq(oid(0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02));
  const name = seq(der(0x31, seq(oid(0x55, 0x04, 0x03), der(0x0c, Buffer.from('TERRA 4x4')))));
  const from = new Date(Date.now() - 86400e3);
  const to = new Date(Date.now() + VALID_DAYS * 86400e3);
  const ip = (a) => der(0x87, Buffer.from(a.split('.').map(Number)));
  const altNames = seq(der(0x82, Buffer.from('localhost')), ip('127.0.0.1'), ...lanAddresses().map(ip));
  const tbs = seq(
    der(0xa0, der(0x02, Buffer.from([2]))),
    der(0x02, serial),
    ecdsaSha256,
    name,
    seq(time(from), time(to)),
    name,
    publicKey.export({ type: 'spki', format: 'der' }),
    der(0xa3, seq(seq(oid(0x55, 0x1d, 0x11), der(0x04, altNames))))
  );
  const sig = crypto.sign('sha256', tbs, privateKey);
  const cert = seq(tbs, ecdsaSha256, der(0x03, Buffer.from([0]), sig));
  const b64 = cert.toString('base64').replace(/(.{64})/g, '$1\n').trimEnd();
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    cert: `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`
  };
}

export function loadCertificate() {
  const keyFile = path.join(DIR, 'key.pem');
  const certFile = path.join(DIR, 'cert.pem');
  try {
    const key = fs.readFileSync(keyFile, 'utf8');
    const cert = fs.readFileSync(certFile, 'utf8');
    if (Date.parse(new crypto.X509Certificate(cert).validTo) > Date.now() + 86400e3) return { key, cert };
  } catch {
    // Not made yet, or unreadable: make a new one
  }
  const pair = makeCertificate();
  try {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(keyFile, pair.key, { mode: 0o600 });
    fs.writeFileSync(certFile, pair.cert);
  } catch {
    // Read-only folder: works for this run
  }
  return pair;
}
