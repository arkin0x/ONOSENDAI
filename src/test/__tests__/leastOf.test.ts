/** Measurements of memory taken again (test/leastOf.ts). */
import { describe, expect, it } from 'vitest'
import { afterFirst, leastOf } from '../leastOf'

const of = (...all: number[]): { measure: () => number; taken: () => number } => { let n = 0; return { measure: () => all[n++], taken: () => n } }

describe('afterFirst', () => {
  it('one measurement when the first is under the limit', async () => {
    const m = of(3, 99)
    expect(await afterFirst(m.measure, 64)).toBe(3)
    expect(m.taken()).toBe(1)
  })
  it('a first one out of line is let go when the four after it are under', async () => {
    const m = of(76, 10, 2, 11, 3, 99)
    expect(await afterFirst(m.measure, 64)).toBe(11)
    expect(m.taken()).toBe(5)
  })
  it('what the code makes every time is over the limit', async () => {
    expect(await afterFirst(of(90, 80, 85, 81, 82).measure, 64)).toBe(80)
  })
  it('a list that only grows is caught, though some measurements of it are 0', async () => {
    // As measured with one push a step put into the well walk.
    expect(await afterFirst(of(265, 607, 0, 1342, 0).measure, 64)).toBeGreaterThanOrEqual(64)
    expect(await afterFirst(of(265, 0, 0, 0, 607).measure, 64)).toBeGreaterThanOrEqual(64)
  })
  it('one at the limit itself is over', async () => {
    expect(await afterFirst(of(64, 64, 0, 0, 0).measure, 64)).toBe(64)
  })
})

describe('leastOf', () => {
  it('the lowest of them all', async () => {
    expect(await leastOf(of(9, 7, 8, 6, 7).measure)).toBe(6)
  })
})
