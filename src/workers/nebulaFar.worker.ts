/**
 * nebulaFar.worker.ts - works out the nebula's far levels off the page's
 * thread (hooks/useNebulaFar.ts): each far cell the mean of the cells it
 * stands for (lib/nebulaField.ts farCellShare), a few hashes at most.
 *
 * Given every level at once (FarAsk), nearest level first and nearest cells
 * first, it hands cells back as it goes (FarCells), every FAR_POST_MS of
 * work, and looks for a newer ask between slices: a step or a zoom replaces
 * the whole set. A step keeps every cell worked out that is still in a
 * level's ball, and hands back the ones the page lacks (takeAsk); a zoom or a
 * turn starts afresh. The cells it was given as known it skips.
 *
 * Nothing here reads or changes K, a proof, a move or the chain: it is drawing.
 */

import type { Plane } from 'cyberspace-core'
import type { Position, ViewAxes } from '../lib/space'
import { FAR_SHARE_STRIDE } from '../lib/nebulaField'
import { BALL, newFarJob, stepFarJob, type FarJob } from '../lib/nebulaFarJob'
import { UNKNOWN } from '../lib/terrainUnknown'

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
/** When cells were last handed back: kept across slices, so an answer goes every FAR_POST_MS of work, not only at a level's end. */
let lastPost = 0

/** A cell's mark in a job here: worked out here (its share is in the job), or known only to the page (nothing here to send). */
const WORKED = 0
const ON_PAGE = 1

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

/**
 * A newer ask: each level laid out again round its new middle, keeping every
 * cell this worker already worked out that is still in its ball (newFarJob),
 * sent or not; those the page does not have yet (the ask's `values`, or an
 * answer it dropped as one for an older ask) go back to it at once, under the
 * new ask. Moving, an ask comes every step, and nothing done is lost.
 */
export function takeAsk(ask: FarAsk): void {
  gen = ask.gen
  const was = new Map(jobs.map((j) => [j.level, j]))
  pending.clear()
  jobs = ask.levels.map((l) => {
    const job = newFarJob(l.level, l.scaleExp, l.centre, l.axes, l.plane, was.get(l.level) ?? null)
    const owed: number[] = []
    for (let at = 0; at < l.values.length; at++) {
      const v = job.values[at]
      if (l.values[at] !== UNKNOWN) {
        if (v === UNKNOWN) { job.values[at] = ON_PAGE; job.done++ }
      } else if (v === WORKED) owed.push(at)
      else if (v === ON_PAGE) { job.values[at] = UNKNOWN; job.done-- }
    }
    pending.set(job.level, owed)
    return job
  })
  for (const job of jobs) post(job)
  lastPost = performance.now()
  if (!running) {
    running = true
    setTimeout(slice, 0)
  }
}

self.onmessage = (event: MessageEvent<FarAsk>) => { takeAsk(event.data) }

const ready: FarReady = { ready: true }
self.postMessage(ready)
