/**
 * localEveryWindow.test.ts - LOCAL chosen in one window is LOCAL in every
 * window of that identity, at once; LIVE chosen in one turns on no other
 * until a reload. A "window" is the modules fresh over one localStorage, two
 * of them side by side.
 *
 * What would go wrong silently: a window behind another goes on publishing
 * and sharing live movement after the person chose LOCAL.
 */

import { setMaxListeners } from 'node:events'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.setConfig({ testTimeout: 60_000 })

const h = vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    get length() { return mem.size },
    key: (i: number) => [...mem.keys()][i] ?? null,
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
  // Tests run without a DOM: a window to hear another window's `storage` event on, as a browser's.
  const win = new EventTarget()
  ;(globalThis as { window?: unknown }).window = win
  return { mem, win }
})
setMaxListeners(100, h.win)

vi.mock('../../lib/relay', async (orig) => {
  const { offlineRelay } = await import('../../test/offlineRelay')
  return { ...(await orig<typeof import('../../lib/relay')>()), ...offlineRelay }
})

type Page = typeof import('../useCyberspace')
async function page(): Promise<Page> {
  vi.resetModules()
  return import('../useCyberspace')
}
/** What a browser tells every other window when one writes `key`. */
const told = (key: string): void => { h.win.dispatchEvent(Object.assign(new Event('storage'), { key })) }
const live = (p: Page): boolean => p.useCyberspace.getState().live
const who = (p: Page): string => p.useCyberspace.getState().identity.pubkey

beforeEach(() => { h.mem.clear() })

describe('LOCAL in one window', () => {
  it('is LOCAL in the other at once, and LIVE again there only after a reload', async () => {
    const a = await page(), b = await page()
    expect(who(b)).toBe(who(a))
    expect([live(a), live(b)]).toEqual([true, true])
    a.useCyberspace.getState().setLive(false)
    // Known before it is heard: the saved choice is read before each live message.
    expect(b.savedLocal(who(b))).toBe(true)
    told(`onosendai:live:${who(a)}`)
    expect(live(b)).toBe(false)

    a.useCyberspace.getState().setLive(true)
    told(`onosendai:live:${who(a)}`)
    expect([live(a), live(b)]).toEqual([true, false])
    expect(live(await page())).toBe(true)
  })
  it('of another identity changes nothing', async () => {
    const a = await page(), other = 'ab'.repeat(32)
    h.mem.set(`onosendai:live:${other}`, '0')
    h.mem.set('onosendai:live', '0')
    told(`onosendai:live:${other}`)
    told('onosendai:live')
    expect(live(a)).toBe(true)
    expect(a.savedLocal(who(a))).toBe(false)
  })
})
