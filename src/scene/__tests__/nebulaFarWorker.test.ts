/**
 * nebulaFarWorker.test.ts - the far levels keep loading while the cursor
 * moves (owner, 2026-12-18: "the clouds only load when I stop moving ...
 * this needs to load constantly while I move").
 *
 * The real worker (workers/nebulaFar.worker.ts), loaded with a stand-in
 * `self`, is asked as the page asks it (hooks/useNebulaFar.ts): a new ask
 * every NEBULA_FOLLOW_MS while the cursor steps one cell at a time, each
 * carrying what the page already has, and answers of an older ask dropped.
 * The coarser levels must arrive while moving, not only once the cursor
 * stops: cells go back every FAR_POST_MS of work, not only when a level is
 * done, and a newer ask keeps what was worked out, sent or not, rather than
 * working it out again (the nibble cache, which once hid that, is emptied
 * before every ask here).
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { clearNibbles } from '../../lib/nebulaField'
import { BALL, farCentre, farLevels, newFarJob, takeFarCells, type FarJob } from '../../hooks/useNebulaFar'
import { NEBULA_FOLLOW_MS } from '../../hooks/useViewWindow'
import type { Position, ViewAxes } from '../../lib/space'
import type { FarAsk, FarCells, FarReady } from '../../workers/nebulaFar.worker'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }

let ask: (a: FarAsk) => void
let reply: (m: FarCells | FarReady) => void = () => {}
beforeAll(async () => {
  const self: { onmessage?: (m: { data: FarAsk }) => void; postMessage: (m: FarCells | FarReady) => void } = { postMessage: (m) => reply(m) }
  vi.stubGlobal('self', self)
  await import('../../workers/nebulaFar.worker')
  ask = (a) => self.onmessage!({ data: a })
})
afterAll(() => { vi.unstubAllGlobals() })

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/**
 * The page's side, as useNebulaFar keeps it: a job per level, carried over a step, answers of an older ask dropped.
 * Steps on until every level holds `enough` cells or `steps` are taken (how many a level needs depends on the
 * machine's speed; one that loses its work on a new ask never gets there however long it moves).
 */
async function moveFor(scaleExp: number, steps: number, enough: number): Promise<{ done: Map<number, number>; answers: number; took: number }> {
  clearNibbles()
  const step = 1n << BigInt(scaleExp)
  const start: Position = { x: 10436878108191043394656832n >> 12n << 12n, y: 6482171450978586118752576n >> 12n << 12n, z: 26980298092821694634498240n >> 12n << 12n }
  let kept = new Map<number, FarJob>()
  let jobs: FarJob[] = []
  let mine = 0
  let answers = 0
  reply = (m) => {
    if ('ready' in m || m.gen !== mine) return
    const job = jobs.find((j) => j.level === m.level)
    if (job && takeFarCells(job, m.cells, m.share) > 0) answers++
  }
  let took = 0
  for (let i = 0; i < steps; i++) {
    if (jobs.length > 0 && jobs.every((j) => j.done >= enough)) break
    took++
    const centre = { ...start, x: start.x + BigInt(i) * step }
    jobs = farLevels(scaleExp).map((m) => newFarJob(m, scaleExp + m, farCentre(centre, scaleExp + m), AXES, 1, kept.get(m) ?? null))
    kept = new Map(jobs.map((j) => [j.level, j]))
    mine++
    // The nibble cache (capped at a few MB) may have let them go: the worker keeps up without it.
    clearNibbles()
    ask({ gen: mine, levels: jobs.map((j) => ({ level: j.level, scaleExp: j.scaleExp, centre: j.centre, axes: j.axes, plane: j.plane, values: j.values.slice() })) })
    await sleep(NEBULA_FOLLOW_MS)
  }
  // Still moving: what the page has now, before any stop.
  const done = new Map(jobs.map((j) => [j.level, j.done]))
  // Stand the worker down: an ask for nothing.
  ask({ gen: ++mine, levels: [] })
  return { done, answers, took }
}

/** At most this many steps (12 s of moving); on a quiet machine about 16 do (3.2 s). */
const MAX_STEPS = 60

describe('the far-level worker while the cursor moves', () => {
  // 2^3: level 1 reads eight nibbles a cell (its octants), so it takes longer than a step; 2^7: level 3 does.
  for (const scaleExp of [3, 7]) {
    it(`levels 3 and 4 arrive while moving a cell every ${NEBULA_FOLLOW_MS} ms at 2^${scaleExp}`, async () => {
      const enough = Math.ceil(BALL.length / 4)
      const { done, answers, took } = await moveFor(scaleExp, MAX_STEPS, enough)
      expect(answers).toBeGreaterThan(0)
      // Every step of it a move: the cursor never stopped.
      for (const level of [1, 2, 3, 4]) expect(done.get(level), `level ${level} after ${took} steps`).toBeGreaterThanOrEqual(enough)
    }, MAX_STEPS * NEBULA_FOLLOW_MS + 30_000)
  }
})
