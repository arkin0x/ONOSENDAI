/**
 * toy.ts: the Voidsiren as the prize that floats where its build stood (scene/PrizeToys.tsx): the instrument's own
 * shape (loadModel.ts, worked out off the page's thread, and the one it is then held by), its colours lifted for plain
 * light, since its black stone and its crystal are drawn by its own material only in the hand. It stands on its tines,
 * yoke up: lying flat, as the model does, it turned edge on to whoever looked at it.
 */

import type { ToyGeometry } from '../blueprint/toyModel'
import { loadVoidsiren } from './loadModel'

let made: Promise<ToyGeometry> | null = null

/** A vertex of the model: where, its normal, its colour, its matter, and what its strings do (model.ts). */
const STRIDE = 19
/** Its matters (model.ts): stone and metal are lifted, the window into the void has no colour of its own, pearl and crystal are as they are. */
const STONE = 0, VOID = 3
const DARK = [0.05, 0.04, 0.1]

export function voidsirenToy(): Promise<ToyGeometry> {
  return made ??= loadVoidsiren().then(({ data, index }) => {
    const n = data.length / STRIDE, positions = new Float32Array(n * 3), colors = new Float32Array(n * 3)
    for (let v = 0; v < n; v++) {
      const at = v * STRIDE, matter = Math.round(data[at + 11])
      positions[v * 3] = data[at]
      positions[v * 3 + 1] = -data[at + 2]
      positions[v * 3 + 2] = data[at + 1]
      for (let a = 0; a < 3; a++) {
        const c = data[at + 6 + a]
        colors[v * 3 + a] = matter === VOID ? DARK[a] : matter === STONE ? 0.07 + 0.6 * c : c
      }
    }
    return { positions, colors, index: Array.from(index) }
  }).catch((e: unknown) => { made = null; throw e })
}
