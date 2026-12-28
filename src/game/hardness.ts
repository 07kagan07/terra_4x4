/** How hard the regions are. The founder of a room chooses, and it counts for everybody. */
export interface Hardness { name: string; /** Strength of the mires */ mire: number; /** How much less a quick wheel sinks in */ hurry: number; /** What jobs pay */ pay: number; /** Most goods on bad roads (kg) */ kg: number }
export const HARDNESS: readonly Hardness[] = [
  { name: 'Rahat', mire: 0.4, hurry: 0.5, pay: 1, kg: 300 },
  { name: 'Zor', mire: 1.15, hurry: 0.3, pay: 1.3, kg: 400 },
  { name: 'Çılgın', mire: 1.5, hurry: 0.1, pay: 1.7, kg: 500 }
];
export const hardnessOf = (n: number): Hardness => HARDNESS[Math.max(0, Math.min(2, Math.round(n)))];
