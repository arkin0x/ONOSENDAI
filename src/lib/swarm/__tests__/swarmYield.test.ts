/**
 * swarmYield.test.ts - what a 400-missile volley clears at flat surveyed ground (owner, 2026-12-18: "a lot of
 * missiles do nothing"). The test field of the store's tests is one chunk, 32 cells deep, and a volley digs through it
 * in about 100 missiles, so this one runs the swarm's own pure parts on ground with no floor and no edge, as
 * store/useSwarm.ts runs them: launchOne's aim (the reticle's face, scattered, then the first block along the ray from
 * the eye, read as written), planFlight's path and flight time, arrive's fly-on along the arrival direction against
 * the blocks left (the cells strikes waiting for the batch will take counted as gone) with its dash (dashTime) before
 * the strike, land's planStrike, and the batch
 * written at most every STRIKE_COALESCE_MS. Twenty a second; a beat with nothing under the reticle launches nothing.
 * Every cell is in range and writable (flat surveyed ground of one kind, no one else's blocks).
 *
 * SWARM_YIELD_REPORT=<file> writes each run's numbers to that file; otherwise only the checks run.
 */

import { appendFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DEFAULT_TUNING, PATH_FLOATS, arrival, dashTime, frameOf, launcherAt, planFlight, type Vec3 } from '../swarmFlight'
import { LAUNCH_EVERY_MS, FLY_ON_CELLS, LAUNCH_RANGE, MISSILE_SCATTER, STRIKE_COALESCE_MS, STRIKE_SALT, missileSeed, planStrike, scatterOffset, seeded, type StrikePlan } from '../swarmRules'
import { emptyTally, perMissile, withFired, withLanded, type StrikeTally } from '../swarmStats'
import { aimTest, raycast } from '../../terrain/raycast'

const GROUND = 1
const key = (x: number, y: number, z: number): string => `${x},${y},${z}`

/** Where the player stands and looks: the eye's cell (cs, a cell centred on its integer) and the look. */
interface Stance { name: string; eye: Vec3; look: Vec3 }

/** Standing on the ground (the eye 2 cells over it) aiming 12 cells ahead; and from 6 cells up, 10 ahead (about 31 degrees down). */
const STANCES: readonly Stance[] = [
  { name: 'standing, 12 ahead', eye: [0, 2, -12], look: [0, -2, 12] },
  { name: '6 up, 10 ahead', eye: [0, 6, -10], look: [0, -6, 10] },
]

/** A volley of `missiles` at flat ground (its top at y 0, solid all the way down) from `stance` at `scatter`. */
function volley(scatter: number, stance: Stance, missiles = 400, reach = FLY_ON_CELLS, barrage = 0): StrikeTally {
  const gone = new Set<string>()
  const claimed = new Set<string>()
  const world = (x: number, y: number, z: number): number => (y <= 0 && !gone.has(key(x, y, z)) ? GROUND : 0)
  const left = (x: number, y: number, z: number): number => (claimed.has(key(x, y, z)) ? 0 : world(x, y, z))
  const solid = (id: number): boolean => id > 0
  const look = stance.look
  const l = Math.hypot(look[0], look[1], look[2])
  const lookN: Vec3 = [look[0] / l, look[1] / l, look[2] / l]
  const eye = stance.eye
  const eyeD: Vec3 = [eye[0] + 0.5, eye[1] + 0.5, eye[2] + 0.5]
  const frame = frameOf(lookN)
  let tally = emptyTally()
  // Timers in time order (ties in the order set), as the store's setTimeout runs them.
  type Timer = { at: number; n: number; run: () => void }
  const timers: Timer[] = []
  let made = 0
  const later = (at: number, run: () => void): void => { timers.push({ at, n: made++, run }) }
  const runUntil = (t: number): void => {
    for (;;) {
      let k = -1
      for (let i = 0; i < timers.length; i++) if (timers[i].at <= t && (k < 0 || timers[i].at < timers[k].at || (timers[i].at === timers[k].at && timers[i].n < timers[k].n))) k = i
      if (k < 0) return
      const [tm] = timers.splice(k, 1)
      now = tm.at
      tm.run()
    }
  }
  let now = 0
  const queued: StrikePlan[] = []
  let lastFlush = -Infinity
  let flushSet = false
  const flush = (): void => {
    flushSet = false
    lastFlush = now
    claimed.clear()
    for (const plan of queued.splice(0)) {
      let n = 0
      for (const c of plan.cells) if (world(c.at[0], c.at[1], c.at[2]) > 0) { gone.add(key(c.at[0], c.at[1], c.at[2])); n++ }
      tally = withLanded(tally, n, n ? null : plan.why ?? 'other')
    }
  }
  const faceCentre = (cell: readonly number[], normal: readonly number[], rand: () => number, out: Vec3): Vec3 => {
    for (let a = 0; a < 3; a++) out[a] = cell[a] + 0.5 + normal[a] * 0.5 + (normal[a] === 0 ? (rand() * 2 - 1) * 0.3 : 0)
    return out
  }
  let side: 1 | -1 = 1
  let index = 0
  const launch = (): void => {
    const hit = raycast(eye, lookN, LAUNCH_RANGE, aimTest(world))
    if (!hit) return
    const seed = missileSeed(barrage, index)
    index++
    const rand = seeded(seed ^ 0x5bd1e995)
    const centre = faceCentre(hit.cell, hit.normal, rand, [0, 0, 0])
    const off = [0, 0, 0]
    scatterOffset(rand, scatter, frame.R, frame.V, off)
    const aim: Vec3 = [centre[0] + off[0], centre[1] + off[1], centre[2] + off[2]]
    const dir: Vec3 = [aim[0] - eyeD[0], aim[1] - eyeD[1], aim[2] - eyeD[2]]
    const along = Math.hypot(dir[0], dir[1], dir[2])
    const struck = along > 1e-3 ? raycast(eye, dir, along + LAUNCH_RANGE, aimTest(world)) : hit
    let cell: Vec3 | null = null
    const p3: Vec3 = [aim[0], aim[1], aim[2]]
    if (struck) { cell = [struck.cell[0], struck.cell[1], struck.cell[2]]; faceCentre(struck.cell, struck.normal, rand, p3) }
    const from = side
    side = side === 1 ? -1 : 1
    const p0 = launcherAt(eyeD, frame, from, [0, 0, 0])
    const path = new Float32Array(PATH_FLOATS)
    const tf = planFlight(path, 0, { p0, p3, frame, side: from, launchS: now / 1000, seed, reduced: false, tuning: DEFAULT_TUNING })
    tally = withFired(tally)
    // useSwarm.ts land: the strike where the missile ends, again on if its cell went during the dash.
    const land = (c0: Vec3, from: number[], left0: number): void => {
      let c: Vec3 | null = c0
      if (left(c[0], c[1], c[2]) <= 0) {
        const d = arrival(path, 0, [0, 0, 0])
        const on = left0 > 0 ? raycast([from[0] - 0.5, from[1] - 0.5, from[2] - 0.5], [d[0], d[1], d[2]], left0, aimTest(left, true)) : null
        c = on ? [on.cell[0], on.cell[1], on.cell[2]] : null
      }
      if (!c) { tally = withLanded(tally, 0, 'empty'); return }
      const plan = planStrike(c, left, solid, () => false, seeded(seed ^ STRIKE_SALT))
      for (const x of plan.cells) claimed.add(key(x.at[0], x.at[1], x.at[2]))
      queued.push(plan)
      if (flushSet) return
      const wait = lastFlush + STRIKE_COALESCE_MS - now
      if (wait <= 0) flush()
      else { flushSet = true; later(now + wait, flush) }
    }
    // useSwarm.ts arrive: its cell there, it strikes; gone, it flies on and strikes at the end of its dash.
    later(now + tf * 1000, () => {
      const point = [path[12], path[13], path[14]]
      if (cell && left(cell[0], cell[1], cell[2]) <= 0) {
        const d = arrival(path, 0, [0, 0, 0])
        const on = raycast([point[0] - 0.5, point[1] - 0.5, point[2] - 0.5], [d[0], d[1], d[2]], reach, aimTest(left, true))
        if (!on) { tally = withLanded(tally, 0, 'empty'); return }
        const to = [point[0] + d[0] * on.distance, point[1] + d[1] * on.distance, point[2] + d[2] * on.distance]
        const ext = dashTime(path, 0, on.distance, DEFAULT_TUNING.exponent)
        const c: Vec3 = [on.cell[0], on.cell[1], on.cell[2]]
        later(now + ext * 1000, () => land(c, to, reach - on.distance))
        return
      }
      if (!cell) { tally = withLanded(tally, 0, 'empty'); return }
      land(cell, point, 0)
    })
  }
  // As the store's tests drive it: a launch, then the timers up to the next beat; the last flights after.
  for (let beat = 0; tally.fired < missiles && beat < missiles * 4; beat++) {
    now = beat * LAUNCH_EVERY_MS
    launch()
    runUntil((beat + 1) * LAUNCH_EVERY_MS)
  }
  runUntil(Infinity)
  if (queued.length) flush()
  return tally
}

describe('a 400-missile volley at flat ground (the yield)', () => {
  const out = process.env.SWARM_YIELD_REPORT
  const scatters = out ? [2, MISSILE_SCATTER, 6, 8] : [MISSILE_SCATTER]
  const reaches = out ? [3, FLY_ON_CELLS] : [FLY_ON_CELLS]
  for (const stance of out ? STANCES : STANCES.slice(0, 1)) {
    for (const reach of reaches) {
      for (const scatter of scatters) {
        it(`${stance.name}, fly on ${reach}, scatter ${scatter}: every missile fired lands and is counted, every zero with its reason`, () => {
          // Held at one aim, a volley that flies on far tunnels along the aim past LAUNCH_RANGE, and then nothing under the
          // reticle launches (as in play): fewer than 400 may go.
          const t = volley(scatter, stance, 400, reach)
          const first = volley(scatter, stance, 200, reach)
          expect(first.fired).toBe(200)
          expect(t.fired).toBeGreaterThanOrEqual(200)
          expect(t.landed).toBe(t.fired)
          expect(Object.values(t.why).reduce((n, k) => n + k, 0)).toBe(t.zero)
          expect(t.zero).toBeLessThanOrEqual(t.weak)
          // Flat ground, nothing protected, nothing out of range: a missile that clears nothing found its cell gone.
          expect(t.why.protected + t.why.locked + t.why.range + t.why.other).toBe(0)
          expect(perMissile(t)).toBeGreaterThan(1)
          if (out) {
            appendFileSync(out, `${stance.name}\tfly on ${reach}\tscatter ${scatter}\tfired ${t.fired}\tzero ${t.zero}\tunder5 ${t.weak}\tavg ${perMissile(t).toFixed(2)}\tcleared ${t.cleared}\tfirst200 zero ${first.zero} under5 ${first.weak} avg ${perMissile(first).toFixed(2)}\n`)
          }
        })
      }
    }
  }

  it('flying on 16 cells leaves fewer of 200 missiles clearing nothing than 3 did', () => {
    const three = volley(MISSILE_SCATTER, STANCES[0], 200, 3)
    const sixteen = volley(MISSILE_SCATTER, STANCES[0], 200, 16)
    expect(sixteen.zero).toBeLessThan(three.zero)
    expect(perMissile(sixteen)).toBeGreaterThan(perMissile(three))
  })

  it('the same volley, the same numbers', () => {
    expect(volley(MISSILE_SCATTER, STANCES[1], 60)).toEqual(volley(MISSILE_SCATTER, STANCES[1], 60))
  })
})
