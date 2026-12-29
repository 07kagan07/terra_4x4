/** Spoken lines from public/voice. A line without a recording is simply not heard; its text is always on the screen. */
let index: Promise<Set<string>> | null = null;
const cache = new Map<string, Promise<AudioBuffer | null>>();

const known = (): Promise<Set<string>> => (index ??= fetch('/voice/index.json').then((r) => (r.ok ? r.json() : [])).then((l: string[]) => new Set(l)).catch(() => new Set<string>()));

export function loadVoice(ctx: BaseAudioContext, key: string): Promise<AudioBuffer | null> {
  let b = cache.get(key);
  if (!b) {
    b = known().then((l) => (l.has(key) ? fetch(`/voice/${key}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : null)).then((a) => (a ? ctx.decodeAudioData(a) : null)) : null)).catch(() => { cache.delete(key); return null; });
    // Old ones make room
    if (cache.size > 24) cache.delete(cache.keys().next().value!);
    cache.set(key, b);
  }
  return b;
}
