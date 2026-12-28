/**
 * The Brawler, round 4 (owner, 2026-12-28, after flying the preview):
 * - "the missiles still dont look like they are coming out of the tubes. the pointy missiles in the tubes never change":
 *   a launch takes the next tube in a fixed order, its missile leaves it, the flying missile starts in that tube along
 *   its way, and the empty tubes load again one at a time with a short slide in, while the pod has missiles;
 * - "the pointy missiles in the tubes need to be the same purple prismite color that the tips of the actual missiles are";
 * - "on narrow phone, the degrees world rotation is too small to read ... move it below the speed, but keep the compass
 *   line where it is";
 * - "i want the triangle to be on the point where the missile will land, not the missile itself".
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as packed from '../brawlerData'
import { setBrawlerDataForTest, type BrawlerPacked } from '../data'
import { TUBES, RELOAD_MS, RELOAD_WAIT_MS, SLIDE_MS, claimTube, fillRack, lastTube, stepRack, tubeLoad, tubeRack } from '../tubeRack'
import { tubeMissileGeometry } from '../tubeMissiles'
import { brawlerLaunch, brawlerMuzzle, brawlerSeat } from '../launch'
import { brawlerLaunchers } from '../model'
import { landingPoint } from '../targetMarks'
import { dashParts } from '../hud'
import { shipDrive } from '../../drive'
import { DART_NOSE, PRISMITE_TIP_GLSL } from '../../../swarm/dartShape'
import { PATH_FLOATS, planFlight, setDash } from '../../../swarm/swarmFlight'

const loaded = (side: 1 | -1, now: number): number[] => Array.from({ length: TUBES }, (_, k) => tubeLoad(side, k, now))

beforeEach(() => { fillRack() })

describe('the tubes: a launch takes the next in a fixed order and its missile leaves', () => {
  it('each side goes round its seven tubes in the same order, again and again', () => {
    const right: number[] = [], left: number[] = []
    for (let n = 0; n < 2 * TUBES; n++) { right.push(claimTube(1, n * 400)); left.push(claimTube(-1, n * 400 + 200)) }
    expect(right).toEqual([0, 1, 2, 3, 4, 5, 6, 0, 1, 2, 3, 4, 5, 6])
    expect(left).toEqual(right)
    expect(lastTube(1)).toBe(6)
  })

  it('the tube a launch takes is empty at once; the others stay full', () => {
    expect(loaded(1, 0)).toEqual([1, 1, 1, 1, 1, 1, 1])
    claimTube(1, 1000)
    expect(loaded(1, 1000)).toEqual([0, 1, 1, 1, 1, 1, 1])
    expect(loaded(-1, 1000)).toEqual([1, 1, 1, 1, 1, 1, 1])
  })

  it('an empty tube waits, then its missile slides in, and the tubes load one at a time', () => {
    claimTube(1, 0); claimTube(1, 10); claimTube(1, 20)
    stepRack(RELOAD_WAIT_MS - 1, 100)
    expect(tubeRack.right.loading).toBeNull()
    expect(loaded(1, RELOAD_WAIT_MS - 1).slice(0, 3)).toEqual([0, 0, 0])
    const t0 = RELOAD_WAIT_MS
    stepRack(t0, 100)
    expect(tubeRack.right.loading?.tube).toBe(0)
    // Out of sight until the slide, then sliding in, then home.
    expect(tubeLoad(1, 0, t0 + RELOAD_MS - SLIDE_MS - 1)).toBe(0)
    const mid = tubeLoad(1, 0, t0 + RELOAD_MS - SLIDE_MS / 2)
    expect(mid).toBeGreaterThan(0); expect(mid).toBeLessThan(1)
    // Only one tube loads at a time.
    expect(tubeLoad(1, 1, t0 + RELOAD_MS - 1)).toBe(0)
    stepRack(t0 + RELOAD_MS, 100)
    expect(tubeLoad(1, 0, t0 + RELOAD_MS)).toBe(1)
    expect(tubeRack.right.loading?.tube).toBe(1)
    stepRack(t0 + 2 * RELOAD_MS, 100); stepRack(t0 + 3 * RELOAD_MS, 100)
    expect(loaded(1, t0 + 3 * RELOAD_MS)).toEqual([1, 1, 1, 1, 1, 1, 1])
  })

  it('a barrage every 200 ms, the sides in turn: the tubes keep up, a tube or two empty at a time', () => {
    let side: 1 | -1 = 1, emptiest = 0
    for (let t = 0; t < 10_000; t += 16) {
      if (t % 192 === 0) { claimTube(side, t); side = side === 1 ? -1 : 1 }
      stepRack(t, 500)
      emptiest = Math.max(emptiest, tubeRack.right.empty.length, tubeRack.left.empty.length)
    }
    expect(emptiest).toBeLessThanOrEqual(2)
  })

  it('the tubes never hold more than the pod: past its count they stay empty, and none load', () => {
    stepRack(0, 5)
    const shown = (): number => [1, -1].reduce((n, s) => n + loaded(s as 1 | -1, 0).filter((x) => x > 0).length, 0)
    expect(shown()).toBe(5)
    // The next launches still have their missiles: each side's first tubes are the ones kept.
    expect(tubeLoad(1, 0, 0)).toBe(1); expect(tubeLoad(-1, 0, 0)).toBe(1)
    stepRack(5000, 5)
    expect(tubeRack.right.loading).toBeNull(); expect(tubeRack.left.loading).toBeNull()
    // No pod: every tube empty. Docked again with plenty: they load one at a time.
    stepRack(6000, 0)
    expect(shown()).toBe(0)
    stepRack(6000 + RELOAD_WAIT_MS, 50)
    expect(tubeRack.right.loading).not.toBeNull()
  })
})

describe('the missiles in the tubes are drawn on their own, in the darts\' Prismite', () => {
  beforeEach(() => { setBrawlerDataForTest(packed as unknown as BrawlerPacked) })
  afterEach(() => { setBrawlerDataForTest(null) })

  it('are the model\'s own: six faces a tube, all seven tubes', () => {
    const g = tubeMissileGeometry()
    expect(g.pos.length / 9).toBe(42)
    const per = new Map<number, number>()
    for (let i = 0; i < g.tube.length; i += 3) per.set(g.tube[i], (per.get(g.tube[i]) ?? 0) + 1)
    expect([...per.keys()].sort()).toEqual([0, 1, 2, 3, 4, 5, 6])
    for (const n of per.values()) expect(n).toBe(6)
  })

  it('a docked pod\'s launchers are drawn as ever but for the missiles, which are drawn apart', () => {
    const apart = brawlerLaunchers(null, true), whole = brawlerLaunchers(null, true, false)
    expect(whole.launchers.triangles - apart.launchers.triangles).toBe(2 * 42)
    expect(apart.launcherLights.triangles).toBe(whole.launcherLights.triangles)
  })

  it('their colour is the darts\' nose, one sum for both', () => {
    expect(PRISMITE_TIP_GLSL).toContain('vec3 prismiteTip(vec3 tip, float rim)')
  })
})

describe('a launch leaves from its tube, along it', () => {
  const eye = [0, 0, 0], frame = { F: [0, 0, -1], R: [1, 0, 0], V: [0, 1, 0] }
  afterEach(() => { shipDrive.outsideAim = false; brawlerSeat.place = null; brawlerSeat.dip = 0.03 })

  it('from behind, the missile points the way the tube does (brawler-final-pivots.json fireDirection), its nose at the mouth', () => {
    shipDrive.outsideAim = true
    for (const side of [1, -1] as const) {
      fillRack()
      const out = [0, 0, 0], dir = [0, 0, 0], mouth = [0, 0, 0], d2 = [0, 0, 0]
      brawlerLaunch(eye, frame, side, 1000, out, dir)
      expect(lastTube(side)).toBe(0)
      expect(tubeLoad(side, 0, 1000)).toBe(0)
      const want = [side * -0.173, -0.0872, -0.9811]
      const l = Math.hypot(...want)
      for (let a = 0; a < 3; a++) expect(dir[a]).toBeCloseTo(want[a] / l, 2)
      brawlerMuzzle(eye, frame, side, 0, mouth, d2)
      for (let a = 0; a < 3; a++) expect(out[a] + DART_NOSE * dir[a]).toBeCloseTo(mouth[a], 6)
    }
  })

  it('the flight leaves along the tube: its first straight is the tube\'s way, with no sweep', () => {
    const p = new Float32Array(PATH_FLOATS)
    const f = { F: [0, 0, -1] as [number, number, number], R: [1, 0, 0] as [number, number, number], U: [0, 1, 0] as [number, number, number], V: [0, 1, 0] as [number, number, number] }
    const dir = [-0.3, -0.4, -0.866]
    const l = Math.hypot(...dir)
    planFlight(p, 0, { p0: [0, 0, 0], p3: [0, 0, -40], frame: f, side: 1, launchS: 0, seed: 7, lead: 3, leadDir: dir.map((x) => x / l) })
    const t = [p[4] - p[0], p[5] - p[1], p[6] - p[2]]
    const tl = Math.hypot(...t)
    for (let a = 0; a < 3; a++) expect(t[a] / tl).toBeCloseTo(dir[a] / l, 6)
  })
})

describe('each missile\'s triangle is on where it will land', () => {
  it('the end of its curve, or of its dash when it flies on', () => {
    const p = new Float32Array(PATH_FLOATS)
    const f = { F: [0, 0, -1] as [number, number, number], R: [1, 0, 0] as [number, number, number], U: [0, 1, 0] as [number, number, number], V: [0, 1, 0] as [number, number, number] }
    planFlight(p, 0, { p0: [0, 0, 0], p3: [3, 4, -20], frame: f, side: 1, launchS: 0, seed: 11, lead: 3 })
    expect(landingPoint(p, 0, [0, 0, 0])).toEqual([3, 4, -20])
    setDash(p, 0, [3, 4, -30], 0.4)
    expect(landingPoint(p, 0, [0, 0, 0])).toEqual([3, 4, -30])
  })
})

describe('the heading on a narrow phone', () => {
  it('sits under the speed, larger, on a darker plate; the tape stays where it was', () => {
    const tall = dashParts(true), wide = dashParts(false)
    expect(tall.tapeY).toBe(wide.tapeY)
    expect(tall.headY + tall.headH / 2).toBeLessThanOrEqual(tall.speedY - tall.speedH / 2 + 0.05)
    expect(tall.headH).toBeGreaterThanOrEqual(2 * wide.headH)
    expect(tall.headY - tall.headH / 2).toBeGreaterThan(-0.48)
    expect(tall.back).toBeGreaterThan(wide.back)
    // On a wide screen as it was: over the caret.
    expect(wide.headY).toBeGreaterThan(wide.tapeY)
  })
})
