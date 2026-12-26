import { BakeSet, bakeJobs } from './bake';

const post = (globalThis as unknown as { postMessage(m: unknown, t?: Transferable[]): void }).postMessage.bind(globalThis);

globalThis.onmessage = (e: MessageEvent<BakeSet>): void => {
  for (const job of bakeJobs(e.data)) {
    const sounds = job();
    post(sounds, sounds.flatMap((s) => s.data.map((d) => d.buffer as ArrayBuffer)));
  }
  post(e.data); // this set is complete
};
