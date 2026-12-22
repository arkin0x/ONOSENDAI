/**
 * shipGrantProduction.test.ts - `?ship=1` never works in production (the
 * brief: "Production must never grant it"). The preview grant
 * (lib/ships/shipGrant.ts) is gated by previewHost: on the production host
 * and on a production deployment's own *.vercel.app address the address
 * grants nothing, a grant already kept on the device is ignored, and a
 * granted ship in a kept inventory is not read. On a preview deployment it
 * grants, and `?ship=0` takes it away. Each case loads the modules afresh,
 * as a page load does.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
})

const KEY = 'onosendai:ship-grant'
async function load(hostname: string, search: string, env: { dev: boolean; vercel?: string }) {
  vi.stubGlobal('window', {})
  vi.stubGlobal('location', { hostname, search })
  vi.stubEnv('DEV', env.dev)
  if (env.vercel !== undefined) vi.stubEnv('VITE_VERCEL_ENV', env.vercel)
  const grant = await import('../shipGrant')
  const db = await import('../../terrain/terrainDb')
  return { grant, db }
}

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); localStorage.clear() })

const kept = { counts: {}, hotbar: [1100, 0, 0, 0, 0, 0, 0, 0, 0], slot: 0, ships: { skiff: 'granted' } }

describe('the ship grant in production', () => {
  for (const [host, env] of [['www.onosendai.tech', { dev: true }], ['onosendai.tech', { dev: false, vercel: 'production' }], ['onosendai-abc.vercel.app', { dev: false, vercel: 'production' }]] as const) {
    it(`on ${host}, ?ship=1 grants nothing and keeps nothing`, async () => {
      const { grant } = await load(host, '?ship=1', env)
      expect(grant.shipGranted()).toBe(false)
      expect(localStorage.getItem(KEY)).toBeNull()
    })

    it(`on ${host}, a grant kept on the device is ignored, and a granted ship in a kept inventory is not read`, async () => {
      localStorage.setItem(KEY, '1')
      const { grant, db } = await load(host, '', env)
      expect(grant.shipGranted()).toBe(false)
      // Even forced on, the host says no.
      grant.setShipGrantForTest(true)
      expect(grant.shipGranted()).toBe(false)
      const inv = db.tidyInventory(JSON.parse(JSON.stringify(kept)))
      expect(inv.ships).toBeUndefined()
      expect(inv.hotbar).not.toContain(1100)
      expect(db.ownsShip({ ships: { skiff: 'granted' } }, 'skiff')).toBe(false)
      // A ship made from its recipe is yours everywhere its kind is out, and nowhere else: shut, it is kept aside, off the bar.
      const released = await import('../released')
      expect(db.ownsShip({ ships: { skiff: 'made' } }, 'skiff')).toBe(false)
      const shut = db.tidyInventory({ ...JSON.parse(JSON.stringify(kept)), ships: { skiff: 'made' } })
      expect([shut.ships, shut.shipsShut, shut.hotbar.includes(1100)]).toEqual([undefined, { skiff: 'made' }, false])
      released.setShipReleasedForTest('skiff')
      expect(db.ownsShip({ ships: { skiff: 'made' } }, 'skiff')).toBe(true)
      const made = db.tidyInventory({ ...JSON.parse(JSON.stringify(kept)), ships: { skiff: 'made' } })
      expect(made.hotbar).toContain(1100)
      // The one kept aside while shut comes out onto the bar.
      const out = db.shipsOpened(db.tidyInventory(JSON.parse(JSON.stringify(shut))))
      expect([out.ships, out.shipsShut, out.hotbar.includes(1100)]).toEqual([{ skiff: 'made' }, undefined, true])
      released.setShipReleasedForTest()
    })
  }

  it('on a Vercel preview, ?ship=1 grants and is kept, and ?ship=0 takes it away', async () => {
    let { grant, db } = await load('onosendai-git-ships.vercel.app', '?ship=1', { dev: false, vercel: 'preview' })
    expect(grant.shipGranted()).toBe(true)
    expect(db.tidyInventory(JSON.parse(JSON.stringify(kept))).hotbar).toContain(1100)
    vi.resetModules()
    ;({ grant } = await load('onosendai-git-ships.vercel.app', '', { dev: false, vercel: 'preview' }))
    expect(grant.shipGranted()).toBe(true)
    vi.resetModules()
    ;({ grant, db } = await load('onosendai-git-ships.vercel.app', '?ship=0', { dev: false, vercel: 'preview' }))
    expect(grant.shipGranted()).toBe(false)
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('reads only 1, on, 0 and off', async () => {
    const { grant } = await load('localhost', '', { dev: true })
    expect([grant.shipAsked('1'), grant.shipAsked('on'), grant.shipAsked('0'), grant.shipAsked('off'), grant.shipAsked('yes'), grant.shipAsked(null)]).toEqual([true, true, false, false, null, null])
  })
})
