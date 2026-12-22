/** The lowest of several measurements of memory (test/leastOf.ts). */
import { describe, expect, it } from 'vitest'
import { leastOf } from '../leastOf'

const of = (...all: number[]): { measure: () => number; taken: () => number } => { let n = 0; return { measure: () => all[n++], taken: () => n } }

describe('leastOf', () => {
  it('one measurement when the first is under the limit', async () => {
    const m = of(3, 99)
    expect(await leastOf(m.measure, 64)).toBe(3)
    expect(m.taken()).toBe(1)
  })
  it('a first one out of line is measured again', async () => {
    expect(await leastOf(of(76, 10).measure, 64)).toBe(10)
  })
  it('what the code makes every time is over the limit every time', async () => {
    const m = of(90, 80, 85, 81, 82, 1)
    expect(await leastOf(m.measure, 64)).toBe(80)
    expect(m.taken()).toBe(5)
  })
  it('with no limit, the lowest of them all', async () => {
    expect(await leastOf(of(9, 7, 8, 6, 7).measure)).toBe(6)
  })
})
