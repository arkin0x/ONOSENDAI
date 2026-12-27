/**
 * hammerAgainProduction.test.ts - `?hammer=again` (the Hammer falling out of every third block taken, even once it is
 * yours, so the owner can try its fall again and again on a preview) never works in production. Gated by previewHost
 * (devGrant.ts) as the other preview switches are: on the production host, and on a production deployment's own
 * *.vercel.app address, the address turns nothing on and a switch already kept on the device is ignored. On a preview
 * deployment it turns on, and `?hammer=once` turns it off. Each case loads the module afresh, as a page load does.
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

const KEY = 'onosendai:hammer-again'
async function load(hostname: string, search: string, env: { dev: boolean; vercel?: string }): Promise<typeof import('../devGrant')> {
  vi.stubGlobal('window', {})
  vi.stubGlobal('location', { hostname, search })
  vi.stubEnv('DEV', env.dev)
  if (env.vercel !== undefined) vi.stubEnv('VITE_VERCEL_ENV', env.vercel)
  return import('../devGrant')
}

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); localStorage.clear() })

describe('?hammer=again', () => {
  it('on www.onosendai.tech turns nothing on, in any build, and one kept on the device is ignored', async () => {
    const g = await load('www.onosendai.tech', '?hammer=again', { dev: true })
    expect(g.hammerAgain()).toBe(false)
    expect(localStorage.getItem(KEY)).toBeNull()
    vi.resetModules()
    localStorage.setItem(KEY, '1')
    const kept = await load('onosendai.tech', '', { dev: false, vercel: 'production' })
    expect(kept.hammerAgain()).toBe(false)
  })

  it('on a production deployment\'s own *.vercel.app address, nothing either', async () => {
    localStorage.setItem(KEY, '1')
    const g = await load('onosendai-abc123.vercel.app', '?hammer=again', { dev: false, vercel: 'production' })
    expect(g.hammerAgain()).toBe(false)
  })

  it('on a preview deployment it turns on and stays on this device; ?hammer=once turns it off', async () => {
    const g = await load('onosendai-git-hammer-preview.vercel.app', '?hammer=again', { dev: false, vercel: 'preview' })
    expect(g.hammerAgain()).toBe(true)
    vi.resetModules()
    const later = await load('onosendai-git-hammer-preview.vercel.app', '', { dev: false, vercel: 'preview' })
    expect(later.hammerAgain()).toBe(true)
    vi.resetModules()
    const off = await load('onosendai-git-hammer-preview.vercel.app', '?hammer=once', { dev: false, vercel: 'preview' })
    expect(off.hammerAgain()).toBe(false)
  })
})
