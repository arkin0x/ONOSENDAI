/**
 * swarmGrantProduction.test.ts - `?swarm=1` never works in production (the
 * brief: "impossible on production: test it"). The preview grant
 * (lib/swarm/swarmGrant.ts) is gated by previewHost: on the production host
 * and on a production deployment's own *.vercel.app address the address
 * grants nothing, a grant already kept on the device is ignored, a granted
 * pod and test missiles in a kept inventory are not read, and nothing
 * switches to LOCAL. On a preview deployment it grants. Each case loads the
 * modules afresh, as a page load does.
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

const KEY = 'onosendai:swarm-grant'
async function load(hostname: string, search: string, env: { dev: boolean; vercel?: string }) {
  vi.stubGlobal('window', {})
  vi.stubGlobal('location', { hostname, search })
  vi.stubEnv('DEV', env.dev)
  if (env.vercel !== undefined) vi.stubEnv('VITE_VERCEL_ENV', env.vercel)
  const grant = await import('../swarmGrant')
  const db = await import('../../terrain/terrainDb')
  return { grant, db }
}

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); localStorage.clear() })

const kept = { counts: {}, hotbar: [1002, 0, 0, 0, 0, 0, 0, 0, 0], slot: 0, pod: 'granted', testMissiles: 300 }

describe('the swarm grant in production', () => {
  for (const [host, env] of [['www.onosendai.tech', { dev: true }], ['onosendai.tech', { dev: false, vercel: 'production' }], ['onosendai-abc.vercel.app', { dev: false, vercel: 'production' }]] as const) {
    it(`on ${host}, ?swarm=1 grants nothing and keeps nothing`, async () => {
      const { grant } = await load(host, '?swarm=1', env)
      expect(grant.swarmGranted()).toBe(false)
      expect(grant.swarmAskedThisVisit()).toBe(false)
      expect(localStorage.getItem(KEY)).toBeNull()
    })

    it(`on ${host}, a grant kept on the device is ignored, and a granted pod and its test missiles are not read`, async () => {
      localStorage.setItem(KEY, '1')
      const { grant, db } = await load(host, '', env)
      expect(grant.swarmGranted()).toBe(false)
      const inv = db.tidyInventory(JSON.parse(JSON.stringify(kept)))
      expect(inv.pod).toBeUndefined()
      expect(inv.testMissiles).toBeUndefined()
      expect(inv.hotbar).not.toContain(db.POD_ID)
      expect(db.ownsPod({ pod: 'granted' })).toBe(false)
      expect(db.missilesHeld({ testMissiles: 300 })).toBe(0)
      // A pod made from its recipe is yours everywhere.
      expect(db.ownsPod({ pod: 'made' })).toBe(true)
      expect(db.missilesHeld({ missiles: 10, testMissiles: 300 })).toBe(10)
    })
  }

  it('on a Vercel preview, ?swarm=1 grants, asks for LOCAL once, and ?swarm=0 takes it away', async () => {
    let { grant } = await load('onosendai-git-swarm-pod.vercel.app', '?swarm=1', { dev: false, vercel: 'preview' })
    expect(grant.swarmGranted()).toBe(true)
    expect(grant.swarmAskedThisVisit()).toBe(true)
    grant.swarmLocalDone()
    expect(grant.swarmAskedThisVisit()).toBe(false)
    vi.resetModules()
    ;({ grant } = await load('onosendai-git-swarm-pod.vercel.app', '?swarm=0', { dev: false, vercel: 'preview' }))
    expect(grant.swarmGranted()).toBe(false)
    expect(localStorage.getItem(KEY)).toBeNull()
  })
})
