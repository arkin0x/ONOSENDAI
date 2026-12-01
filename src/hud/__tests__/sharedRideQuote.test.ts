/**
 * sharedRideQuote.test.ts - the menu and the HYPERSPACE chip ask HOSAKA once
 * for the same ride (useRideQuote sharedQuote): a second asker joins the
 * request in flight, a fresh answer is reused, a stale one is asked again,
 * the last asker leaving an unanswered request aborts it, and a failure is
 * not kept. HOSAKA is a counting stub here; nothing leaves the process.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const hosaka = vi.hoisted(() => ({
  asked: 0,
  aborted: 0,
  fail: false,
  /** Resolvers for answers not yet given, oldest first. */
  pending: [] as Array<() => void>,
}))

vi.mock('../../store/useCyberspace', () => ({
  useCyberspace: Object.assign(() => null, { getState: () => ({}) }),
  cloudClient: () => ({
    rideQuote: (from: number, to: number, signal?: AbortSignal) => {
      hosaka.asked += 1
      signal?.addEventListener('abort', () => { hosaka.aborted += 1 })
      return new Promise((resolve, reject) => {
        hosaka.pending.push(() => (hosaka.fail
          ? reject(new Error('HOSAKA is down'))
          : resolve({ within_cap: true, from_height: from, to_height: to, cost_msats: 944_000, est_seconds: 571 })))
      })
    },
  }),
}))

import { QUOTE_FRESH_MS, sharedQuote } from '../useRideQuote'

const API = 'https://hosaka.test'
/** Give every pending answer, then let the promises settle. */
async function answer(): Promise<void> {
  for (const give of hosaka.pending.splice(0)) give()
  await new Promise((r) => setTimeout(r, 0))
}

let ride = 1000
beforeEach(() => {
  hosaka.asked = 0
  hosaka.aborted = 0
  hosaka.fail = false
  hosaka.pending.length = 0
  // A ride no earlier test asked about, so nothing cached carries over.
  ride += 10
})

describe('one HOSAKA quote for the menu and the chip', () => {
  it('a second asker joins the request in flight', async () => {
    const menu = sharedQuote(API, ride, ride + 5)
    const chip = sharedQuote(API, ride, ride + 5)
    expect(hosaka.asked).toBe(1)
    await answer()
    expect((await menu.promise)?.costMsats).toBe(944_000)
    expect(await chip.promise).toEqual(await menu.promise)
    menu.leave(); chip.leave()
  })

  it('a fresh answer is reused; a stale one is asked again', async () => {
    const first = sharedQuote(API, ride, ride + 5)
    await answer()
    await first.promise
    first.leave()
    const again = sharedQuote(API, ride, ride + 5, Date.now() + 1_000)
    expect(hosaka.asked).toBe(1)
    expect((await again.promise)?.costMsats).toBe(944_000)
    again.leave()
    sharedQuote(API, ride, ride + 5, Date.now() + QUOTE_FRESH_MS + 1_000).leave()
    expect(hosaka.asked).toBe(2)
  })

  it('another ride, or another HOSAKA, is its own request', () => {
    sharedQuote(API, ride, ride + 5)
    sharedQuote(API, ride, ride + 6)
    sharedQuote('https://other.test', ride, ride + 5)
    expect(hosaka.asked).toBe(3)
  })

  it('the last asker leaving before the answer aborts it; one leaving early does not', async () => {
    const menu = sharedQuote(API, ride, ride + 5)
    const chip = sharedQuote(API, ride, ride + 5)
    chip.leave()
    expect(hosaka.aborted).toBe(0)
    menu.leave()
    expect(hosaka.aborted).toBe(1)
    // Gone with it: the next ask is a new request.
    sharedQuote(API, ride, ride + 5).leave()
    expect(hosaka.asked).toBe(2)
  })

  it('a failure is not kept: the next ask tries again', async () => {
    hosaka.fail = true
    const first = sharedQuote(API, ride, ride + 5)
    const failed = first.promise.catch(() => 'failed')
    await answer()
    expect(await failed).toBe('failed')
    first.leave()
    hosaka.fail = false
    const retry = sharedQuote(API, ride, ride + 5)
    expect(hosaka.asked).toBe(2)
    await answer()
    expect((await retry.promise)?.costMsats).toBe(944_000)
    retry.leave()
  })
})
