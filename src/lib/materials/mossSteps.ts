/**
 * mossSteps.ts - the footfalls Mossweave lights (owner, 2026-12-25: needle velvet with lit footprints, cheap to draw).
 *
 * The pile's shader (terrain/craftMaterial.ts, VELVET) is told your last eight footfalls on it, where and how long ago,
 * and where you stand on it now; it brightens the tips near them. No decal, no extra draw, nothing made each frame.
 * Only your own, and only on this device: nobody else is told where you walked.
 *
 * | told | by | read |
 * |---|---|---|
 * | a footfall on Mossweave | store/footsteps.ts, as its footstep sounds | terrain/terrainMaterial.ts setReach, every frame |
 * | where you stand on it, or that you do not | store/footsteps.ts, every frame | the same |
 *
 * Places are cs offsets from the field's origin (store/useTerrain.ts offsetOf), times in seconds on one clock.
 */

/** How many footfalls stay lit: the shader's loop is this long. */
export const STEPS = 8
/** How long a footfall stays lit, seconds. */
export const STEP_FADE_S = 4
/** A footfall never made: long faded. */
const NEVER = 1e3

type P3 = readonly [number, number, number]
/** What the shader's numbers are written into (a three.js Vector4 fits). */
export interface StepOut { set: (x: number, y: number, z: number, w: number) => unknown }

const at = new Float64Array(STEPS * 3), when = new Float64Array(STEPS).fill(-Infinity)
let next = 0
let stand: [number, number, number] | null = null

/** A footfall on Mossweave, at a point on its face. */
export function noteMossStep(p: P3, nowS: number): void {
  at[3 * next] = p[0]; at[3 * next + 1] = p[1]; at[3 * next + 2] = p[2]
  when[next] = nowS
  next = (next + 1) % STEPS
}

/** Where you stand on Mossweave now, or null while you do not. */
export function mossStand(p: P3 | null): void {
  if (!p) { stand = null; return }
  stand ??= [0, 0, 0]
  stand[0] = p[0]; stand[1] = p[1]; stand[2] = p[2]
}

/** Whether you stand on Mossweave now (the walk is slower on it: store/walkFluid.ts). */
export function mossUnderfoot(): boolean {
  return stand !== null
}

/**
 * How strongly the ring where you stand is drawn, of its own strength: 1 always, in play. A picture taken of the same
 * spot at another strength sets it (scripts/mossweave-shots.mjs), so a change of the ring can be judged side by side.
 */
export const mossRing = { gain: 1 }

/** For the shader: each footfall as (where from you, seconds ago), and where you stand as (where from you, its strength: 1, or 0 for nowhere). */
export function writeMossSteps(steps: readonly StepOut[], standing: StepOut, you: P3, nowS: number): void {
  for (let i = 0; i < STEPS; i++) {
    const age = nowS - when[i]
    if (age < STEP_FADE_S && age >= 0) steps[i].set(at[3 * i] - you[0], at[3 * i + 1] - you[1], at[3 * i + 2] - you[2], age)
    else steps[i].set(0, 0, 0, NEVER)
  }
  if (stand) standing.set(stand[0] - you[0], stand[1] - you[1], stand[2] - you[2], mossRing.gain)
  else standing.set(0, 0, 0, 0)
}

/** The point a walker's foot comes down on: under the middle of its cell, moved by how far it has walked from there, on the face gravity presses it to. */
export function footPoint(cell: P3, frac: P3, down: { axis: 'x' | 'y' | 'z'; dir: 1 | -1 }): [number, number, number] {
  const a = down.axis === 'x' ? 0 : down.axis === 'y' ? 1 : 2
  const p: [number, number, number] = [cell[0] + 0.5 + frac[0], cell[1] + 0.5 + frac[1], cell[2] + 0.5 + frac[2]]
  p[a] = cell[a] + 0.5 + 0.5 * down.dir
  return p
}

/** For tests: no footfall, standing nowhere. */
export function resetMossSteps(): void { when.fill(-Infinity); next = 0; stand = null }
