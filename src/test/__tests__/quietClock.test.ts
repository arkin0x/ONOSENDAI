/** quietClock.test.ts: the test clock skips waiting, never work (src/test/quietClock.ts). */
import '../quietClock'
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'

// Real time, read where the clock does not reach.
const realMs = (): number => Number(process.hrtime.bigint()) / 1e6
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

afterEach(() => { vi.useRealTimers() })

describe('the quiet clock', () => {
  it('a long wait passes at once, and Date and performance.now pass with it', async () => {
    const [t, d, p] = [realMs(), Date.now(), performance.now()]
    await sleep(60_000)
    expect(realMs() - t).toBeLessThan(5_000)
    expect(Date.now() - d).toBeGreaterThanOrEqual(59_999)
    expect(performance.now() - p).toBeGreaterThanOrEqual(60_000)
    expect(new Date().getTime() - d).toBeGreaterThanOrEqual(59_999)
    expect(new Date()).toBeInstanceOf(Date)
    expect(new Date(5).getTime()).toBe(5)
  })

  it('timers fire in the order they are due, an interval between them, a cleared one never', async () => {
    const seen: string[] = []
    setTimeout(() => seen.push('300'), 300)
    setTimeout(() => seen.push('100'), 100)
    clearTimeout(setTimeout(() => seen.push('never'), 50))
    const every = setInterval(() => seen.push('every'), 120)
    await sleep(310)
    clearInterval(every)
    await sleep(1_000)
    expect(seen).toEqual(['100', 'every', 'every', '300'])
  })

  it('never runs ahead of an IndexedDB write, WebCrypto or a module still loading', async () => {
    const seen: string[] = []
    const db = await new Promise<IDBDatabase>((resolve) => {
      const r = indexedDB.open('quiet', 1)
      r.onupgradeneeded = () => { r.result.createObjectStore('s') }
      r.onsuccess = () => resolve(r.result)
    })
    void (async () => {
      for (let i = 0; i < 50; i++) await new Promise((r) => { const tx = db.transaction('s', 'readwrite'); tx.objectStore('s').put(i, i); tx.oncomplete = r })
      seen.push('saved')
    })()
    await sleep(1)
    expect(seen).toEqual(['saved'])
    void crypto.subtle.digest('SHA-256', new Uint8Array(30_000_000)).then(() => seen.push('hashed'))
    await sleep(1)
    expect(seen).toEqual(['saved', 'hashed'])
    void import('../elementRoot').then(() => seen.push('loaded'))
    await sleep(1)
    expect(seen).toEqual(['saved', 'hashed', 'loaded'])
  })

  it('vi.waitFor and vi.useFakeTimers work on it', async () => {
    let ready = false
    setTimeout(() => { ready = true }, 700)
    await vi.waitFor(() => { expect(ready).toBe(true) })
    await expect(vi.waitFor(() => { throw new Error('not yet') }, { timeout: 200 })).rejects.toThrow('not yet')
    vi.useFakeTimers()
    let fired = false
    setTimeout(() => { fired = true }, 1_000)
    await vi.advanceTimersByTimeAsync(999)
    expect(fired).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(fired).toBe(true)
  })
})
