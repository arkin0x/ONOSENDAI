/**
 * nebulaFarJob.ts - a far level of the nebula being worked out, a cell at a
 * time (hooks/useNebulaFar.ts, workers/nebulaFar.worker.ts): plain data and
 * plain functions, so the page and the worker share them.
 *
 * Nothing here reads or changes K, a proof, a move or the chain: it is drawing.
 */

import type { Plane } from 'cyberspace-core'
import type { Position, ViewAxes } from './space'
import type { TerrainVolume } from '../hooks/useTerrainVolume'
import { farCellShare, FAR_SHARE_STRIDE } from './nebulaField'
import { UNKNOWN } from './terrainUnknown'

/** A far level's ball reaches this many of its cells: the volume round you's (useTerrainVolume VOLUME_RADIUS; a test holds them equal). */
export const FAR_RADIUS = 9
export const FAR_SIZE = FAR_RADIUS * 2 + 1

/**
 * A far level: a ball of FAR_RADIUS cells at scaleExp (the volume's plus `level`), round `centre`. `values` says
 * which cells are worked out (UNKNOWN: not yet), `share` what each stands for (BuildOptions.share).
 */
export interface FarVolume extends TerrainVolume {
  level: number
  share: Float32Array
}

const stepFor = (scaleExp: number): bigint => 1n << BigInt(scaleExp)

const R = FAR_RADIUS
const N = FAR_SIZE

/** The ball's cells, nearest the middle first: the order a level is worked out in. */
export const BALL: Int32Array = (() => {
  const cells: [number, number][] = []
  for (let d = 0; d < N; d++) for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const d2 = (c - R) ** 2 + (r - R) ** 2 + (d - R) ** 2
    if (d2 < R * R) cells.push([(d * N + r) * N + c, d2])
  }
  cells.sort((a, b) => a[1] - b[1] || a[0] - b[0])
  return Int32Array.from(cells.map((c) => c[0]))
})()

/** A far level being worked out: its cells so far, and where in BALL the next one is. */
export interface FarJob {
  level: number
  scaleExp: number
  centre: Position
  axes: ViewAxes
  plane: Plane
  values: Uint8Array
  share: Float32Array
  /** The next BALL entry to look at, and how many cells are worked out. */
  next: number
  done: number
  /** The volume last handed on, and the count of cells it had. */
  shown: FarVolume | null
  shownDone: number
}

/** The same view axes, by value: the worker's come through a message, a new object each time. */
function sameAxes(a: ViewAxes, b: ViewAxes): boolean {
  return a === b || (a.right.axis === b.right.axis && a.right.dir === b.right.dir && a.up.axis === b.up.axis && a.up.dir === b.up.dir && a.out.axis === b.out.axis && a.out.dir === b.out.dir)
}

/**
 * A far level round `centre` at `scaleExp`, taking every cell `was` (the same level before a step) already worked
 * out where the two overlap, so a step works out only the new ones.
 */
export function newFarJob(level: number, scaleExp: number, centre: Position, axes: ViewAxes, plane: Plane, was: FarJob | null): FarJob {
  const job: FarJob = {
    level, scaleExp, centre, axes, plane,
    values: new Uint8Array(N * N * N).fill(UNKNOWN), share: new Float32Array(N * N * N * FAR_SHARE_STRIDE),
    next: 0, done: 0, shown: null, shownDone: -1,
  }
  if (was && was.scaleExp === scaleExp && sameAxes(was.axes, axes) && was.plane === plane && was.done > 0) {
    const step = stepFor(scaleExp)
    const shift = [axes.right, axes.up, axes.out].map((a) => Number((centre[a.axis] - was.centre[a.axis]) / step) * a.dir)
    if (shift.every((s) => Math.abs(s) < N)) {
      for (let i = 0; i < BALL.length; i++) {
        const at = BALL[i]
        const c = (at % N) + shift[0], r = (Math.floor(at / N) % N) + shift[1], d = Math.floor(at / (N * N)) + shift[2]
        if (c < 0 || r < 0 || d < 0 || c >= N || r >= N || d >= N) continue
        const from = (d * N + r) * N + c
        if (was.values[from] === UNKNOWN) continue
        job.values[at] = was.values[from]
        job.share.set(was.share.subarray(from * FAR_SHARE_STRIDE, (from + 1) * FAR_SHARE_STRIDE), at * FAR_SHARE_STRIDE)
        job.done++
      }
    }
  }
  return job
}

/** Works out `job`'s next cells until `until` (by `clock`), each handed to `onCell` as it is; true once every cell of its ball is. */
export function stepFarJob(job: FarJob, until: number, clock: () => number = () => performance.now(), onCell?: (at: number) => void): boolean {
  const step = stepFor(job.scaleExp)
  const { right, up, out } = job.axes
  let n = 0
  while (job.next < BALL.length) {
    const at = BALL[job.next++]
    if (job.values[at] !== UNKNOWN) continue
    const c = at % N, r = Math.floor(at / N) % N, d = Math.floor(at / (N * N))
    const p: Position = { ...job.centre }
    p[right.axis] += BigInt((c - R) * right.dir) * step
    p[up.axis] += BigInt((r - R) * up.dir) * step
    p[out.axis] += BigInt((d - R) * out.dir) * step
    // Past the world's edge there is no cell, and nothing to draw: worked out as no cloud.
    if (!farCellShare(p.x, p.y, p.z, job.plane, job.scaleExp, job.share, at * FAR_SHARE_STRIDE)) job.share.fill(0, at * FAR_SHARE_STRIDE, (at + 1) * FAR_SHARE_STRIDE)
    job.values[at] = 0
    job.done++
    onCell?.(at)
    // The clock read every few cells: a cell is a few hashes at most.
    if ((++n & 7) === 0 && clock() >= until) break
  }
  return job.next >= BALL.length
}

/** The volume to hand on for `job`: a new object only when cells were worked out since the last. */
export function farVolumeOf(job: FarJob): FarVolume | null {
  if (job.done === 0) return null
  if (job.shown && job.shownDone === job.done) return job.shown
  job.shownDone = job.done
  job.shown = { values: job.values, share: job.share, radius: R, centre: job.centre, axes: job.axes, scaleExp: job.scaleExp, level: job.level }
  return job.shown
}

/** Cells the worker worked out (their indices, and FAR_SHARE_STRIDE floats each) taken into `job`; how many were new. */
export function takeFarCells(job: FarJob, cells: Int32Array, share: Float32Array): number {
  let n = 0
  for (let i = 0; i < cells.length; i++) {
    const at = cells[i]
    if (job.values[at] !== UNKNOWN) continue
    job.values[at] = 0
    job.share.set(share.subarray(i * FAR_SHARE_STRIDE, (i + 1) * FAR_SHARE_STRIDE), at * FAR_SHARE_STRIDE)
    job.done++
    n++
  }
  return n
}
