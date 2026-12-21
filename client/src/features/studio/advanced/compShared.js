import { useStudio } from '../store';
export const S = useStudio.getState;
export const near = (a, b) => Math.abs(a - b) < 1e-4;

export function tickStep(pps, fps) {
  const steps = [1 / fps, 2 / fps, 5 / fps, 10 / fps, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
  return steps.find((s) => s * pps >= 64) || 600;
}

// the layer outline's fixed columns plus a minimum name column: 12 pad + 48 + 30 + 60 + 72 + 92 + 70 + 110 + 7 gaps x 4 + border
export const OUTLINE_MIN = 530;
// how much narrower the layer outline gets while Switches / Modes is off (the switch, Mode and TrkMat
// columns are 246px; the rest of that goes to the layer names)
export const SWITCH_COLS_W = 120;
// the width the switch, Mode and TrkMat columns take when shown (72 + 92 + 70 + 3 gaps of 4): the
// outline grows by this much, so showing them never squeezes the layer names
export const SWITCH_COLS_SHOWN = 246;
