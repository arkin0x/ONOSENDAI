/** boost.test.ts - a BOOST PAD holds ACCEL for you for BOOST.seconds after it, on the road only, for any craft (lib/track/boost.ts). */
import { describe, expect, it } from 'vitest'
import { BOOST, boostReset, boostStep } from '../../boost'
import { layBuild } from '../build'

describe('the boost pad', () => {
  const c = layBuild({ kit: 'hover', name: 'T', steps: [{ id: 'HV-ST-256' }, { id: 'HV-BOOST' }, { id: 'HV-ST-256' }] }).course
  const stack = { courses: [c], placed: c.placed, offset: { [c.def.id]: 0 }, minY: c.minY, maxY: c.maxY }
  const pad = c.placed.findIndex((q) => q.def.id === 'HV-BOOST')
  it('pushes for its seconds after the pad, then stops', () => {
    boostReset()
    expect(boostStep(stack, 1, true, 0.016)).toBe(0)
    expect(boostStep(stack, pad, true, 0.016)).toBe(BOOST.seconds)
    let t = 0
    while (boostStep(stack, pad + 1, true, 0.1) > 0) t += 0.1
    expect(t).toBeGreaterThan(BOOST.seconds - 0.25)
    expect(t).toBeLessThan(BOOST.seconds + 0.05)
  })
  it('gives nothing to a craft flying over the pad', () => {
    boostReset()
    expect(boostStep(stack, pad, false, 0.016)).toBe(0)
  })
})
