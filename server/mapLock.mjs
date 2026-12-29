import { createHash, timingSafeEqual } from 'node:crypto';

/** Maps that open only with the code. Empty the list to open them to everybody. */
export const LOCKED_MAPS = ['kanyon_parkuru', 'buzul_parkuru', 'nehir_parkuru', 'kanyon_bolgesi', 'buzul_bolgesi', 'nehir_bolgesi', 'dort_diyar'];

const digest = (code) => createHash('sha256').update(`terra-4x4:${code}`).digest();
/** MAP_CODE on the host replaces the usual code */
const wanted = process.env.MAP_CODE ? digest(process.env.MAP_CODE) : Buffer.from('e7b0c6eccff82631eaa2eb9d1357ea39cfdea9b5087db4b96ea1f9eb9e5d482d', 'hex');

export const isLocked = (map) => LOCKED_MAPS.includes(map);
export const codeFits = (code) => typeof code === 'string' && code.length <= 40 && timingSafeEqual(digest(code), wanted);
