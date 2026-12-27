/**
 * blockStars.worker.ts - picks the block stars off the page's thread
 * (lib/blockStars/stars.ts, scene/BlockStars.tsx).
 *
 * Given the stop line once (and again when it has grown): every stop's
 * coordinate, the six bytes of its merkle root a star's look is read from,
 * its height and its kind (port or landfall). It keeps the places as float64 and drops the coordinates.
 * Then, on each ask, the nearest ports and the nearest landfalls to where you
 * are, placed and with their looks, and how long that took.
 *
 * Nothing here reads or changes a move, the chain or the line itself: it is
 * drawing. Nothing is fetched or sent.
 */

import { coordsToXyz, splitLine, splitStarField, type SplitLine, type StarField } from '../lib/blockStars/stars'

/** The line, handed over whole: `count` rows of each. */
export interface StarLine { type: 'line'; count: number; coords: ArrayBuffer; looks: ArrayBuffer; heights: ArrayBuffer; kinds: ArrayBuffer }
/** An ask: the nearest `ports` ports and `landfalls` landfalls to `at` (float64 gibsons). `gen` names it. */
export interface StarAsk { type: 'pick'; gen: number; at: [number, number, number]; ports: number; landfalls: number }
/** The line taken: how many stops, and how long their places took to work out. */
export interface StarLineTaken { type: 'line-taken'; count: number; ms: number }
/** An answer. */
export interface StarAnswer { type: 'field'; gen: number; field: StarField; ms: number; stops: number }
/** Something could not be done: the line could not be taken, or the pick `gen` could not be made. */
export interface StarFailed { type: 'failed'; what: 'line' | 'pick'; gen: number }
/** Posted once the module has loaded. */
export interface StarReady { type: 'ready' }

let xyz: Float64Array = new Float64Array(0)
let looks: Uint8Array = new Uint8Array(0)
let heights: Uint32Array = new Uint32Array(0)
let split: SplitLine = splitLine(xyz, new Uint8Array(0))

self.onmessage = (event: MessageEvent<StarLine | StarAsk>) => {
  const m = event.data
  if (m.type === 'line') {
    try {
      const t = performance.now()
      xyz = coordsToXyz(new Uint8Array(m.coords), m.count)
      looks = new Uint8Array(m.looks)
      heights = new Uint32Array(m.heights)
      split = splitLine(xyz, new Uint8Array(m.kinds))
      const taken: StarLineTaken = { type: 'line-taken', count: m.count, ms: performance.now() - t }
      self.postMessage(taken)
    } catch {
      const failed: StarFailed = { type: 'failed', what: 'line', gen: 0 }
      self.postMessage(failed)
    }
    return
  }
  if (m.type === 'pick') {
    try {
      const t = performance.now()
      const field = splitStarField(split, xyz, looks, heights, m.at, m.ports, m.landfalls)
      const answer: StarAnswer = { type: 'field', gen: m.gen, field, ms: performance.now() - t, stops: heights.length }
      ;(self as unknown as Worker).postMessage(answer, [field.places.buffer, field.looks.buffer, field.tints.buffer, field.depths.buffer, field.heights.buffer])
    } catch {
      // The page asks again once you move (lib/blockStars/stars.ts wantsPick).
      const failed: StarFailed = { type: 'failed', what: 'pick', gen: m.gen }
      self.postMessage(failed)
    }
  }
}

const ready: StarReady = { type: 'ready' }
self.postMessage(ready)
