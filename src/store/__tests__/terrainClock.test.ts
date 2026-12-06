/**
 * terrainClock.test.ts: MINING's time in TERRAIN counts only while you stand
 * in a surveyed or developed chunk (owner, 2026-12-06). The clock is driven by
 * hand here: `counting` stands for where you are (store/miningStatsLive.ts
 * terrainTimeOwner gives the real one; terrainOpenGround.test.ts checks it on
 * real chunks), and nothing touches a relay.
 */

import { describe, expect, it } from 'vitest'
import { terrainClock } from '../terrainClock'

const ME = 'a'.repeat(64)

/** A clock on a hand-moved time, where `here` says whether the chunk you stand in counts. */
function rig(start: 'surveyed' | 'developed' | 'unsurveyed') {
  let t = 0
  let here = start
  const added: Array<[number, string]> = []
  const clock = terrainClock({
    now: () => t,
    counting: () => (here === 'unsurveyed' ? '' : ME),
    add: (sec, who) => { added.push([sec, who]) },
  })
  const total = (): number => added.reduce((n, [s]) => n + s, 0)
  /** Walk the clock forward `ms`, sampling every second as the app does. */
  const run = (ms: number): void => {
    for (let i = 0; i < ms / 1000; i++) { t += 1000; clock.sample() }
  }
  return { clock, added, total, run, at: (ms: number) => { t = ms }, go: (to: typeof here) => { here = to } }
}

describe('time in TERRAIN counts only in a surveyed or developed chunk', () => {
  it('in an unsurveyed chunk, nothing accrues', () => {
    const r = rig('unsurveyed')
    r.clock.tick()
    r.run(30_000)
    r.clock.tick()
    r.run(30_000)
    r.clock.tick()
    expect(r.added).toEqual([])
  })

  it('in a surveyed chunk, it accrues', () => {
    const r = rig('surveyed')
    r.clock.tick()
    r.run(30_000)
    r.clock.tick()
    expect(r.added).toEqual([[30, ME]])
  })

  it('in a developed chunk, it accrues', () => {
    const r = rig('developed')
    r.clock.tick()
    r.run(30_000)
    r.clock.tick()
    r.run(30_000)
    r.clock.tick()
    expect(r.total()).toBe(60)
  })

  it('walking from a surveyed chunk into an unsurveyed one mid-tick counts only the time before the crossing', () => {
    const r = rig('surveyed')
    r.clock.tick()
    r.run(12_000)
    r.go('unsurveyed')
    r.run(18_000)
    r.clock.tick()
    // The crossing is seen at the next sample, at most a second later.
    expect(r.total()).toBeGreaterThanOrEqual(12)
    expect(r.total()).toBeLessThanOrEqual(13)
  })

  it('walking from an unsurveyed chunk into a surveyed one mid-tick counts only the time after the crossing', () => {
    const r = rig('unsurveyed')
    r.clock.tick()
    r.run(10_000)
    r.go('surveyed')
    r.run(20_000)
    r.clock.tick()
    expect(r.total()).toBeGreaterThanOrEqual(19)
    expect(r.total()).toBeLessThanOrEqual(20)
  })

  it('a crossing between two samples is placed to within one sample, never the whole tick', () => {
    const r = rig('surveyed')
    r.clock.tick()
    r.at(12_400)
    r.go('unsurveyed')
    r.at(13_000)
    r.clock.sample()
    r.at(30_000)
    r.clock.tick()
    expect(r.total()).toBe(13)
  })

  it('surveyed to developed is still counting: one stretch, no break', () => {
    const r = rig('surveyed')
    r.clock.tick()
    r.run(10_000)
    r.go('developed')
    r.run(20_000)
    r.clock.tick()
    expect(r.added).toEqual([[30, ME]])
  })

  it('in and out and in again within one tick counts both stretches inside', () => {
    const r = rig('surveyed')
    r.clock.tick()
    r.run(5_000)
    r.go('unsurveyed')
    r.run(10_000)
    r.go('developed')
    r.run(15_000)
    r.clock.tick()
    expect(r.total()).toBeGreaterThanOrEqual(19)
    expect(r.total()).toBeLessThanOrEqual(21)
  })
})
