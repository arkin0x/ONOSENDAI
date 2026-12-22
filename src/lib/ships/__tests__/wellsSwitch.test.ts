/**
 * wellsSwitch.test.ts - `?shipwells=1` never works in production: gravity wells act on ships only where a preview,
 * localhost or a dev server asked for it (lib/ships/wellsSwitch.ts). Each case loads the modules afresh, as a page
 * load does.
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

const KEY = 'onosendai:ship-wells'
async function load(hostname: string, search: string, env: { dev: boolean; vercel?: string }) {
  vi.resetModules()
  vi.stubGlobal('window', {})
  vi.stubGlobal('location', { hostname, search })
  vi.stubEnv('DEV', env.dev)
  if (env.vercel !== undefined) vi.stubEnv('VITE_VERCEL_ENV', env.vercel)
  return import('../wellsSwitch')
}

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); localStorage.clear() })

describe('gravity wells on ships', () => {
  for (const [host, env] of [['www.onosendai.tech', { dev: true }], ['onosendai.tech', { dev: false, vercel: 'production' }], ['www.onosendai.tech', { dev: false, vercel: 'preview' }], ['onosendai-abc.vercel.app', { dev: false, vercel: 'production' }]] as const) {
    it(`on ${host} (${JSON.stringify(env)}): off, whatever the address asks, the device kept or anything sets`, async () => {
      expect((await load(host, '?ship=1&shipwells=1', env)).shipWellsOn()).toBe(false)
      expect(localStorage.getItem(KEY)).toBeNull()
      localStorage.setItem(KEY, '1')
      const kept = await load(host, '', env)
      expect(kept.shipWellsOn()).toBe(false)
      kept.setShipWellsSwitchForTest(true)
      expect(kept.shipWellsOn()).toBe(false)
    })
  }

  it('on a preview: off until asked, kept once asked, and off again when asked', async () => {
    const at = async (search: string): Promise<boolean> => (await load('onosendai-git-x.vercel.app', search, { dev: false, vercel: 'preview' })).shipWellsOn()
    expect(await at('?ship=1')).toBe(false)
    expect(await at('?ship=1&shipwells=1')).toBe(true)
    expect(await at('')).toBe(true)
    expect(await at('?shipwells=0')).toBe(false)
    expect(await at('')).toBe(false)
  })
})
