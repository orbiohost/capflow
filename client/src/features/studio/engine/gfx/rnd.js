/* The same 0..1 numbers as rnd() in dual.js, for what is worked out in JavaScript. */
const pcg = (v) => {
  const s = (Math.imul(v, 747796405) + 2891336453) >>> 0;
  const w = Math.imul((s >>> ((s >>> 28) + 4)) ^ s, 277803737) >>> 0;
  return ((w >>> 22) ^ w) >>> 0;
};
/** 0..1 from two whole numbers and a third. */
export const rnd = (x, y, k = 0) => (pcg(((x | 0) + pcg(((y | 0) + pcg((k | 0) >>> 0)) >>> 0)) >>> 0) >>> 8) / 16777216;
