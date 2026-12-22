/** retries.test.ts - a chunk that failed is asked for again at once, then after waits that grow, and never forgotten. */
import { expect, it } from 'vitest'
import { FIRST_WAIT_MS, LONGEST_WAIT_MS, Retries } from '../retries'

it('waits longer each time after the second failure, up to five minutes, and starts afresh once it works', () => {
  const r = new Retries<string>()
  expect([r.ready('a', 0), r.next(0)]).toEqual([true, null])
  r.failed('a', 0)
  expect([r.times('a'), r.ready('a', 0), r.next(0)]).toEqual([1, true, null])
  let now = 0
  const waits: number[] = []
  for (let k = 0; k < 12; k++) {
    r.failed('a', now)
    const at = r.next(now)!
    expect([r.ready('a', at - 1), r.ready('a', at), r.ready('b', now)]).toEqual([false, true, true])
    waits.push(at - now)
    now = at
  }
  expect(waits.slice(0, 4)).toEqual([1, 2, 4, 8].map((k) => k * FIRST_WAIT_MS))
  expect(waits.at(-1)).toBe(LONGEST_WAIT_MS)
  r.done('a')
  expect([r.times('a'), r.ready('a', now)]).toEqual([0, true])
})

it('one that has changed since it was asked for waits for nothing, and one that has not still waits', () => {
  const r = new Retries<string>()
  for (let k = 0; k < 12; k++) r.failed('a', 0, 5)
  expect([r.ready('a', 1, () => 5), r.ready('a', 1, () => 6), r.ready('a', 1)]).toEqual([false, true, false])
})
