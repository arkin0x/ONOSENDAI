/** mossSteps.test.ts - the footfalls Mossweave lights (owner, 2026-12-25: "lit footprints", cheap to draw). */
import { beforeEach, describe, expect, it } from 'vitest'
import { STEP_FADE_S, STEPS, footPoint, mossStand, noteMossStep, resetMossSteps, writeMossSteps } from '../mossSteps'

const out = (): Array<{ set: (x: number, y: number, z: number, w: number) => void; v: number[] }> => Array.from({ length: STEPS }, () => { const o = { v: [0, 0, 0, 0], set: (x: number, y: number, z: number, w: number) => { o.v = [x, y, z, w] } }; return o })

describe('the footfalls Mossweave lights', () => {
  beforeEach(() => resetMossSteps())

  it('none yet: every one is long faded, so nothing is lit', () => {
    const o = out(), stand = out()[0]
    writeMossSteps(o, stand, [0, 0, 0], 10)
    for (const s of o) expect(s.v[3]).toBeGreaterThanOrEqual(STEP_FADE_S)
    expect(stand.v[3]).toBe(0)
  })

  it('a footfall is told as where it fell from you, and how long ago', () => {
    noteMossStep([105.5, 20, 7.25], 3)
    const o = out()
    writeMossSteps(o, out()[0], [100, 20, 5], 4.5)
    expect(o[0].v).toEqual([5.5, 0, 2.25, 1.5])
  })

  it('keeps the last eight: a ninth takes the oldest one\'s place', () => {
    for (let i = 0; i < 9; i++) noteMossStep([i, 0, 0], i / 10)
    const o = out()
    writeMossSteps(o, out()[0], [0, 0, 0], 1)
    expect(o.map((s) => s.v[0]).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })

  it('where you stand is lit only while you stand on it', () => {
    const stand = out()[0]
    mossStand([3.5, 1, 3.5])
    writeMossSteps(out(), stand, [3, 1, 3], 0)
    expect(stand.v).toEqual([0.5, 0, 0.5, 1])
    mossStand(null)
    writeMossSteps(out(), stand, [3, 1, 3], 0)
    expect(stand.v[3]).toBe(0)
  })

  it('a foot comes down on the face under the walker, wherever in its cell it is', () => {
    expect(footPoint([10, 5, -3], [0.25, 0, -0.4], { axis: 'y', dir: -1 })).toEqual([10.75, 5, -2.9])
    expect(footPoint([10, 5, -3], [0, 0.3, 0], { axis: 'x', dir: 1 })).toEqual([11, 5.8, -2.5])
  })
})
