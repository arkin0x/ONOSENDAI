/**
 * nebulaFar.worker.ts - works out the nebula's far levels off the page's
 * thread (hooks/useNebulaFar.ts): each far cell the mean of the cells it
 * stands for (lib/nebulaField.ts farCellShare), a few hashes at most.
 *
 * Given every level at once (FarAsk), nearest level first and nearest cells
 * first, it hands cells back as it goes (FarCells), every FAR_POST_MS of
 * work, and looks for a newer ask between slices: a step or a zoom replaces
 * the whole set, and what the old one was doing is dropped. The cells it was
 * given as known (a step's overlap, kept on the page) it skips.
 *
 * Nothing here reads or changes K, a proof, a move or the chain: it is drawing.
 */

import type { Plane } from 'cyberspace-core'
import type { Position, ViewAxes } from '../lib/space'
import { FAR_SHARE_STRIDE } from '../lib/nebulaField'
import { BALL, newFarJob, stepFarJob, type FarJob } from '../lib/nebulaFarJob'

/** One level to work out: where, and which of its cells are known already (UNKNOWN: not yet). */
export interface FarAskLevel {
  level: number
  scaleExp: number
  centre: Position
  axes: ViewAxes
  plane: Plane
  values: Uint8Array
}

/** Every level the page wants now; `gen` names this set, and every answer carries it. */
export interface FarAsk { gen: number; levels: FarAskLevel[] }

/** Cells of one level worked out: their indices in the level's volume, and FAR_SHARE_STRIDE floats each. */
export interface FarCells { gen: number; level: number; cells: Int32Array; share: Float32Array }

/** Posted once the module has loaded. */
export interface FarReady { ready: true }

/** Work between looks for a newer ask, and between answers. */
const FAR_SLICE_MS = 12
const FAR_POST_MS = 40

let gen = -1
let jobs: FarJob[] = []
let running = false

/** The cells worked out since the last answer, by level. */
const pending = new Map<number, number[]>()

function post(job: FarJob): void {
  const at = pending.get(job.level)
  if (!at || at.length === 0) return
  const cells = Int32Array.from(at)
  const share = new Float32Array(cells.length * FAR_SHARE_STRIDE)
  for (let i = 0; i < cells.length; i++) share.set(job.share.subarray(cells[i] * FAR_SHARE_STRIDE, (cells[i] + 1) * FAR_SHARE_STRIDE), i * FAR_SHARE_STRIDE)
  at.length = 0
  const out: FarCells = { gen, level: job.level, cells, share }
  self.postMessage(out, [cells.buffer, share.buffer])
}

function slice(): void {
  const started = performance.now()
  let lastPost = started
  for (const job of jobs) {
    if (job.next >= BALL.length) continue
    let list = pending.get(job.level)
    if (!list) pending.set(job.level, (list = []))
    const into = list
    for (;;) {
      const finished = stepFarJob(job, Math.min(started + FAR_SLICE_MS, lastPost + FAR_POST_MS), undefined, (at) => { into.push(at) })
      const t = performance.now()
      if (finished || t - lastPost >= FAR_POST_MS) { post(job); lastPost = t }
      if (finished) break
      if (t - started >= FAR_SLICE_MS) {
        // A look for a newer ask (it replaces `jobs`) before going on.
        setTimeout(slice, 0)
        return
      }
    }
  }
  running = false
}

self.onmessage = (event: MessageEvent<FarAsk>) => {
  const ask = event.data
  gen = ask.gen
  pending.clear()
  jobs = ask.levels.map((l) => {
    const job = newFarJob(l.level, l.scaleExp, l.centre, l.axes, l.plane, null)
    job.values.set(l.values)
    return job
  })
  if (!running) {
    running = true
    setTimeout(slice, 0)
  }
}

const ready: FarReady = { ready: true }
self.postMessage(ready)
