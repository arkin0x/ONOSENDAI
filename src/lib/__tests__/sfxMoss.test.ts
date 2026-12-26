/**
 * sfxMoss.test.ts - the timing of a jump from Mossweave (lib/sfxMoss.ts jumpCrinkles; the owner, 2026-12-25: "make the
 * jump similar to the caught sound, but really fast crinkles then slowing down to a couple slow ones"). What it
 * sounds like is for ears (scripts/sfx-render.mjs renders it); when its crinkles fall is checked here, for every
 * chance it can be given.
 */
import { describe, expect, it } from 'vitest'
import { jumpCrinkles } from '../sfxMoss'

const CHANCES: Array<[string, () => number]> = [
  ['always 0', () => 0], ['always 1', () => 1], ['the middle', () => 0.5],
  ['a mix', (() => { let n = 0; return () => ((n += 0.37) % 1) })()],
]
const gaps = (t: readonly number[]): number[] => t.slice(1).map((v, i) => v - t[i])

describe('a jump from Mossweave: its crinkles', () => {
  for (const [name, chance] of CHANCES) {
    it(`${name}: a really fast run that slows, then two slow ones, all inside 0.6 s`, () => {
      const t = jumpCrinkles(chance)
      const g = gaps(t)
      // Enough of a run to hear as one, then the two.
      expect(t.length).toBeGreaterThanOrEqual(9)
      expect(t[0]).toBeGreaterThanOrEqual(0)
      // Really fast to begin: the first three come within 45 ms.
      expect(t[2] - t[0]).toBeLessThan(0.045)
      const run = g.slice(0, -2), slow = g.slice(-2)
      // The run slows: never two crinkles at once, each gap under 70 ms, and its end at least three times as slow as its start.
      for (const v of run) { expect(v).toBeGreaterThan(0.009); expect(v).toBeLessThan(0.07) }
      expect(run[run.length - 1]).toBeGreaterThan(run[0] * 3)
      for (let i = 2; i < run.length; i++) expect(run[i]).toBeGreaterThan(run[i - 2])
      // A couple of slow ones: each plainly slower than anything in the run, the last the slowest.
      for (const v of slow) expect(v).toBeGreaterThan(Math.max(...run) * 1.5)
      expect(slow[1]).toBeGreaterThan(slow[0])
      // The last crinkle starts by 0.53 s, so with its own 60 ms the sound is done inside 0.6 s.
      expect(t[t.length - 1]).toBeLessThanOrEqual(0.53)
    })
  }

  it('no two jumps are quite alike', () => {
    expect(jumpCrinkles(() => 0)).not.toEqual(jumpCrinkles(() => 1))
  })
})
