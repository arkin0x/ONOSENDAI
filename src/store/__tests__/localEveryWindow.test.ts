/**
 * localEveryWindow.test.ts - LOCAL chosen in one window is LOCAL in every
 * window of that identity, at once; LIVE chosen in one turns on no other
 * until a reload. A "window" is the modules fresh over one localStorage, two
 * of them side by side. The LOCAL of the /demo tour and of the swarm test's
 * address is only for the window it runs in.
 *
 * What would go wrong silently: a window behind another goes on publishing
 * and sharing live movement after the person chose LOCAL; or a tour in one
 * leaves the others LOCAL without a word.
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

// The swarm test is for a preview's host, and a test has no address.
vi.mock('../../lib/blueprint/devGrant', async (orig) => ({ ...(await orig<typeof import('../../lib/blueprint/devGrant')>()), previewHost: () => true }))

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

/** A window with what a page has beside it: the tour, the ground and its test grant. */
async function pageWith() {
  vi.resetModules()
  return {
    ...await import('../useCyberspace'), ...await import('../useDemo'), ...await import('../useTerrain'), grant: await import('../../lib/swarm/swarmGrant'),
    empty: (await import('../../lib/terrain/terrainDb')).emptyInventory,
  }
}

describe('the tour in one window', () => {
  /** A player LIVE in two windows, with a key they brought; or with the one the app made for them, which a tour ends LOCAL. */
  async function two(brought = true) {
    await page()
    if (brought) h.mem.set('onosendai:mintedKey', 'ab'.repeat(32))
    const a = await page(), b = await pageWith(), key = `onosendai:live:${who(a)}`
    expect([who(b), live(a), live(b)]).toEqual([who(a), true, true])
    return { a, b, key, on: () => [live(a), live(b)] }
  }
  it('leaves the other LIVE, and both are LIVE when it ends', async () => {
    const { a, b, key, on } = await two()
    b.useDemo.getState().start()
    told(key)
    expect(on()).toEqual([true, false])
    // Read before each live message.
    expect(a.savedLocal(who(a))).toBe(false)
    b.useDemo.getState().exit()
    told(key)
    expect(on()).toEqual([true, true])
    expect(live(await page())).toBe(true)
  })
  it('is still LOCAL after a reload, and LIVE when it ends there or on the next visit', async () => {
    for (const ends of ['exit', 'next visit'] as const) {
      h.mem.clear()
      const { a, b, key } = await two()
      b.useDemo.getState().start()
      told(key)
      const c = await pageWith()
      expect(live(c)).toBe(false)
      if (ends === 'exit') { c.useDemo.getState().start(); c.useDemo.getState().exit() } else c.restoreAfterUnfinishedTour()
      told(key)
      expect([live(a), live(c)]).toEqual([true, true])
      b.useDemo.getState().exit()
    }
  })
  it('gives way to LOCAL chosen in the other meanwhile: that is LOCAL everywhere, and stays so when the tour ends', async () => {
    const { a, b, key, on } = await two()
    const c = await page()
    b.useDemo.getState().start()
    told(key)
    a.useCyberspace.getState().setLive(false)
    told(key)
    expect(live(c)).toBe(false)
    b.useDemo.getState().exit()
    told(key)
    expect(on()).toEqual([false, false])
    expect(live(await page())).toBe(false)
  })
  it('with a key the app made ends LOCAL there, a reload too, and still leaves the other LIVE', async () => {
    const { b, key, on } = await two(false)
    b.useDemo.getState().start()
    told(key)
    b.useDemo.getState().exit()
    told(key)
    expect(on()).toEqual([true, false])
    expect(live(await page())).toBe(false)
  })
  it('begun in an earlier build, which saved its LOCAL as a choice, still ends LIVE', async () => {
    for (const ends of ['exit', 'next visit'] as const) {
      h.mem.clear()
      const { key } = await two()
      h.mem.set(key, '0')
      h.mem.set('onosendai:demo:prevLive', '1')
      const c = await pageWith()
      expect(live(c)).toBe(false)
      if (ends === 'exit') { c.useDemo.getState().start(); c.useDemo.getState().exit() } else c.restoreAfterUnfinishedTour()
      expect(live(c)).toBe(true)
    }
  })
})

describe('the swarm test\'s address in one window', () => {
  it('leaves the other LIVE; taken away it is LIVE again, unless LOCAL was chosen meanwhile', async () => {
    for (const chosen of [false, true]) {
      h.mem.clear()
      const a = await page(), b = await pageWith(), key = `onosendai:live:${who(a)}`
      b.grant.setSwarmGrantForTest(true, true)
      const inv = b.grantedSwarm(b.empty(), who(b))
      told(key)
      expect([live(a), live(b), a.savedLocal(who(a))]).toEqual([true, false, false])
      if (chosen) { a.useCyberspace.getState().setLive(false); told(key) }
      b.grant.setSwarmGrantForTest(false)
      b.grantedSwarm(inv, who(b))
      told(key)
      expect([live(a), live(b)]).toEqual([!chosen, !chosen])
    }
  })
})
