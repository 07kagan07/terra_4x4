import { makeBody, type Beast } from './beastBody';

/** Cuts the bodies of the animals while the game goes on */
const cut = (b: Beast, coarse: boolean): unknown => { const B = makeBody(b, coarse); return { ...B, S: { ...B.S, coat: null } }; }; // a function cannot be posted
self.onmessage = (e: MessageEvent<Beast>) => { (self as unknown as Worker).postMessage({ b: e.data, near: cut(e.data, false), far: cut(e.data, true) }); };
