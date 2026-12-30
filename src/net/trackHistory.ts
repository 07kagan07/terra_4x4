import type { WheelSoilStamp } from '../physics/soilDeformationTypes';

const MOST = 100000, FIELDS = 10, BYTES = 12;
/** Distance between two notes of one wheel (m), shallowest hole worth telling (m), stamps in one message */
const STEP = 0.5, SHALLOW = 0.012, PACK = 180;

/** Every hole of the room, own and of others, so that it can be told to whoever comes later. The same place counts once. */
export class TrackHistory {
  private readonly data = new Float32Array(MOST * FIELDS);
  private readonly keys = new Float64Array(MOST).fill(-1);
  private readonly slots = new Map<number, number>();
  private readonly wheels = new Map<string, { x: number; z: number; depth: number }>();
  private next = 0;
  /** Goes up when everything was wiped away */
  era = 0;

  get size(): number { return this.slots.size; }

  clear(): void { this.slots.clear(); this.wheels.clear(); this.keys.fill(-1); this.next = 0; this.era++; }

  /** A wheel at x, z over a hole that deep; `who` tells the wheels apart. A negative depth = in the air */
  wheel(who: string, x: number, z: number, fx: number, fz: number, depth: number, width: number, mud: number, tread = 0): void {
    const w = this.wheels.get(who);
    if (!w || depth < 0) { if (depth >= 0) this.wheels.set(who, { x, z, depth: 0 }); else this.wheels.delete(who); return; }
    const moved = Math.hypot(x - w.x, z - w.z);
    if (moved < STEP && depth < w.depth + 0.01) return;
    if (moved > 1.4) { w.x = x; w.z = z; }
    if (depth >= SHALLOW) this.put(x, z, w.x, w.z, fx, fz, depth, width, mud, tread);
    w.x = x; w.z = z; w.depth = depth;
  }

  put(x: number, z: number, px: number, pz: number, fx: number, fz: number, depth: number, width: number, mud: number, tread = 0): void {
    const key = ((Math.floor(x * 4) + 262144) * 524288 + Math.floor(z * 4) + 262144) * 8 + (Math.round(Math.atan2(fx, fz) / (Math.PI / 4)) & 7);
    let i = this.slots.get(key);
    if (i === undefined) {
      i = this.next;
      this.next = (this.next + 1) % MOST;
      // Full: the oldest place is forgotten
      if (this.keys[i] >= 0) this.slots.delete(this.keys[i]);
      this.keys[i] = key;
      this.slots.set(key, i);
    } else if (this.data[i * FIELDS + 6] >= depth) return;
    this.data.set([x, z, px, pz, fx, fz, depth, width, mud, tread], i * FIELDS);
  }

  /** Everything as messages, the newest places first */
  *pack(): Generator<string> {
    const all = [...this.slots.values()].reverse();
    for (let a = 0; a < all.length; a += PACK) {
      const part = all.slice(a, a + PACK), v = new DataView(new ArrayBuffer(part.length * BYTES)), D = this.data;
      const small = (n: number, most: number): number => Math.max(0, Math.min(most, Math.round(n)));
      part.forEach((slot, k) => {
        const o = k * BYTES, d = slot * FIELDS, x = Math.round(D[d] * 100), z = Math.round(D[d + 1] * 100);
        v.setInt16(o, x >> 8); v.setUint8(o + 2, x & 255);
        v.setInt16(o + 3, z >> 8); v.setUint8(o + 5, z & 255);
        v.setInt8(o + 6, small((D[d + 2] - D[d]) / 0.012 + 127, 254) - 127);
        v.setInt8(o + 7, small((D[d + 3] - D[d + 1]) / 0.012 + 127, 254) - 127);
        v.setUint8(o + 8, small((Math.atan2(D[d + 4], D[d + 5]) / Math.PI + 1) * 127.5, 255));
        v.setUint8(o + 9, small(D[d + 6] / 0.0025, 255));
        // Tread in the upper two bits, width in the others
        v.setUint8(o + 10, D[d + 9] * 64 + small((D[d + 7] - 0.15) / 0.003, 63));
        v.setUint8(o + 11, small(D[d + 8] * 255, 255));
      });
      yield btoa(String.fromCharCode(...new Uint8Array(v.buffer)));
    }
  }

  /** Reads one message into `s`, hole by hole */
  static unpack(text: string, s: WheelSoilStamp, each: (s: WheelSoilStamp) => void): void {
    let raw: string;
    try { raw = atob(text); } catch { return; }
    const v = new DataView(Uint8Array.from(raw, (c) => c.charCodeAt(0)).buffer);
    for (let o = 0; o + BYTES <= v.byteLength; o += BYTES) {
      s.x = ((v.getInt16(o) << 8) | v.getUint8(o + 2)) / 100;
      s.z = ((v.getInt16(o + 3) << 8) | v.getUint8(o + 5)) / 100;
      s.prevX = s.x + v.getInt8(o + 6) * 0.012;
      s.prevZ = s.z + v.getInt8(o + 7) * 0.012;
      const a = (v.getUint8(o + 8) / 127.5 - 1) * Math.PI;
      s.fwdX = Math.sin(a); s.fwdZ = Math.cos(a);
      s.sinkageM = v.getUint8(o + 9) * 0.0025;
      const w = v.getUint8(o + 10);
      s.tread = Math.min(2, w >> 6);
      s.tireWidthM = 0.15 + (w & 63) * 0.003;
      s.mudCoat = v.getUint8(o + 11) / 255;
      each(s);
    }
  }
}
