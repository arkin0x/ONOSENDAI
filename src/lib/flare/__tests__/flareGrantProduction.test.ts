/**
 * flareGrantProduction.test.ts - `?flare=all` never works in production
 * (owner, 2026-12-11). The preview grant (lib/flare/flareGrant.ts) is gated
 * by previewHost (lib/blueprint/devGrant.ts): on the production host, and on
 * a production deployment's own *.vercel.app address, the address grants
 * nothing, a grant already kept on the device is ignored, and a flare is
 * held only as the real inventory holds it. On a preview deployment it
 * still grants. Each case loads the module afresh, as a page load does.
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

const KEY = 'onosendai:flare-grant'
/** A page load on `hostname` with `search`, in a build of `env` (Vercel's environment). */
async function load(hostname: string, search: string, env: { dev: boolean; vercel?: string }): Promise<typeof import('../flareGrant')> {
  vi.stubGlobal('window', {})
  vi.stubGlobal('location', { hostname, search })
  vi.stubEnv('DEV', env.dev)
  if (env.vercel !== undefined) vi.stubEnv('VITE_VERCEL_ENV', env.vercel)
  return import('../flareGrant')
}

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); localStorage.clear() })

describe('the flare grant in production', () => {
  it('on www.onosendai.tech, ?flare=all grants nothing, in any build', async () => {
    const g = await load('www.onosendai.tech', '?flare=all', { dev: true })
    expect(g.grantedFlares()).toEqual([])
    expect(g.flareGranted(42)).toBe(false)
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('there, a grant already kept on the device is ignored, and a flare is held only as the inventory holds it', async () => {
    localStorage.setItem(KEY, JSON.stringify([42, 197]))
    const g = await load('www.onosendai.tech', '', { dev: false, vercel: 'production' })
    expect(g.grantedFlares()).toEqual([])
    expect(g.flaresHeld({}, 42)).toBe(0)
    expect(g.flaresHeld({ flares: { 42: 2 } }, 42)).toBe(2)
    expect(g.flaresHeld({ flares: { 42: 2 } }, 197)).toBe(0)
    expect(g.heldFlareBlocks({ flares: { 42: 1 } })).toEqual([42])
  })

  it('the same on onosendai.tech and on a production deployment\'s own *.vercel.app address', async () => {
    localStorage.setItem(KEY, JSON.stringify([42]))
    const bare = await load('onosendai.tech', '?flare=all', { dev: false, vercel: 'production' })
    expect(bare.grantedFlares()).toEqual([])
    vi.resetModules()
    const g = await load('onosendai-abc123.vercel.app', '?flare=all', { dev: false, vercel: 'production' })
    expect(g.grantedFlares()).toEqual([])
    expect(g.flaresHeld({}, 42)).toBe(0)
    expect(g.flaresHeld({ flares: { 42: 1 } }, 42)).toBe(1)
  })

  it('on a preview deployment it still grants, and ?flare=0 takes it away', async () => {
    const g = await load('onosendai-git-beacon-flare.vercel.app', '?flare=42,197', { dev: false, vercel: 'preview' })
    expect(g.grantedFlares()).toEqual([42, 197])
    expect(g.flaresHeld({}, 42)).toBe(1)
    vi.resetModules()
    const off = await load('onosendai-git-beacon-flare.vercel.app', '?flare=0', { dev: false, vercel: 'preview' })
    expect(off.grantedFlares()).toEqual([])
  })
})
