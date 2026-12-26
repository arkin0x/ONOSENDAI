/**
 * wildNear.test.ts - `?wildnear=1` (coordinator's ruling, 2026-12-26): on a preview host whose origin is already a
 * sandbox, one small wild well is planted a short way ahead of you for that page load, a copy of the nearest real one
 * (store/useWildWells.ts withPlanted). Production ignores it, a preview without the sandbox ignores it, and planting
 * one sends nothing and keeps nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AbstractSimplePool } from 'nostr-tools/abstract-pool'
import { AbstractRelay } from 'nostr-tools/abstract-relay'
import { SANDBOX_KEY, readWildSwitch, setWildNearForTest, setWildSandboxForTest, setWildWellsSwitchForTest, wildNearOn, wildSandbox } from '../../lib/wildWells/switch'
import { SIGHT, nearestSmall, stateAt, wildKey, type WildWell } from '../../lib/wildWells/wildWells'
import { walkFacing } from '../../lib/walkEye'
import { PLANT_ASIDE, lookAround, plantDistance, resetWildWellsForTest, useWildWells } from '../useWildWells'
import { setWildClockForTest } from '../wildClock'
import { wellField } from '../wellHold'

/** A page at `host` with `search`, its own storage and cookies (kept across "reloads" until cleared). */
function page(host: string, search: string, store: Map<string, string>, jar: Set<string>): void {
  vi.stubGlobal('window', {})
  vi.stubGlobal('location', { hostname: host, search })
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, String(v)) },
    removeItem: (k: string) => { store.delete(k) },
  })
  vi.stubGlobal('document', {
    get cookie() { return [...jar].join('; ') },
    set cookie(v: string) { const [pair] = v.split(';'); const [name] = pair.split('='); for (const c of [...jar]) if (c.startsWith(`${name}=`)) jar.delete(c); jar.add(pair.trim()) },
  })
  readWildSwitch()
}

const T = Date.UTC(2026, 11, 26, 20, 0, 0)
const HERE = { x: 1_000_000n << 12n, y: 300n << 12n, z: 2_000_000n << 12n }
const facing = { ...walkFacing.forward }
const facingRight = { ...walkFacing.right }

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  setWildWellsSwitchForTest(null)
  setWildSandboxForTest(null)
  setWildNearForTest(null)
  setWildClockForTest(null)
  resetWildWellsForTest()
  walkFacing.forward = { ...facing }
  walkFacing.right = { ...facingRight }
  walkFacing.valid = false
  readWildSwitch()
})

describe('only on a preview host that is already a sandbox', () => {
  it('production ignores ?wildnear=1, even with the sandbox and the switch kept in storage', () => {
    const store = new Map([[SANDBOX_KEY, '1'], ['onosendai:wild-wells', '1']])
    const jar = new Set(['onosendai_wild_sandbox=1'])
    page('www.onosendai.tech', '?wildwells=1&wildnear=1', store, jar)
    expect(wildNearOn()).toBe(false)
    expect(wildSandbox()).toBe(false)
    page('onosendai.tech', '?wildnear=1', store, jar)
    expect(wildNearOn()).toBe(false)
  })

  it('a preview host that is not a sandbox ignores it, and keeps nothing for asking', () => {
    const store = new Map<string, string>()
    const jar = new Set<string>()
    page('localhost', '?wildnear=1', store, jar)
    expect(wildNearOn()).toBe(false)
    expect(store.size).toBe(0)
    expect(jar.size).toBe(0)
  })

  it('a sandbox with the switch on takes it, for that page load only: nothing of it is kept', () => {
    const store = new Map<string, string>()
    const jar = new Set<string>()
    page('localhost', '?wildwells=1&wildnear=1', store, jar)
    expect(wildNearOn()).toBe(true)
    expect([...store.keys()].sort()).toEqual([SANDBOX_KEY, 'onosendai:wild-wells'].sort())
    page('localhost', '', store, jar)
    expect(wildNearOn()).toBe(false)
  })
})

describe('the planted well', () => {
  let poolSends: ReturnType<typeof vi.spyOn>
  let relaySends: ReturnType<typeof vi.spyOn>
  let relayOpens: ReturnType<typeof vi.spyOn>
  let fetched: ReturnType<typeof vi.fn>
  const kept = new Map<string, string>()
  beforeEach(() => {
    setWildWellsSwitchForTest(true)
    setWildSandboxForTest(true)
    setWildNearForTest(true)
    setWildClockForTest(() => T)
    poolSends = vi.spyOn(AbstractSimplePool.prototype, 'publish')
    relaySends = vi.spyOn(AbstractRelay.prototype, 'publish')
    relayOpens = vi.spyOn(AbstractRelay.prototype, 'connect')
    fetched = vi.fn()
    vi.stubGlobal('fetch', fetched)
    kept.clear()
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v) }, removeItem: (k: string) => { kept.delete(k) } })
  })

  const plantedOf = (): WildWell | undefined => useWildWells.getState().wells.find((w) => w.id.startsWith('near:'))
  const centre = (w: WildWell): [bigint, bigint, bigint] => {
    const p = new Float64Array(6), v = new Float64Array(6)
    stateAt(w, T, p, v)
    return [w.bx + BigInt(Math.round(p[0])), w.by + BigInt(Math.round(p[1])), w.bz + BigInt(Math.round(p[2]))]
  }

  it('is the nearest real small well, every element the same, its core about 300 gibsons ahead (a little right) and in sight', () => {
    walkFacing.forward = { x: 1, y: 0, z: 0 }
    walkFacing.right = { x: 0, y: 0, z: 1 }
    walkFacing.valid = true
    lookAround(HERE, 0)
    const real = nearestSmall(HERE.x, HERE.y, HERE.z, 0, T)
    expect(real).not.toBeNull()
    const w = plantedOf()!
    expect(w).toBeDefined()
    expect(useWildWells.getState().wells.filter((x) => x.id.startsWith('near:'))).toHaveLength(1)
    const { bx: _a, by: _b, bz: _c, id: _d, ...elements } = w
    const { bx: _e, by: _f, bz: _g, id: _h, ...realElements } = real!
    expect(elements).toEqual(realElements)
    expect(w.tier).toBe(0)
    const [cx, cy, cz] = centre(w)
    const d = plantDistance(w.reach)
    expect(d).toBeGreaterThanOrEqual(300)
    expect(d).toBeGreaterThan(w.reach)
    const dx = Number(cx - HERE.x), dy = Number(cy - HERE.y), dz = Number(cz - HERE.z)
    expect(Math.hypot(dx, dy, dz)).toBeCloseTo(d, -1)
    expect(Math.abs(dy)).toBeLessThanOrEqual(1)
    expect(dz / dx).toBeCloseTo(PLANT_ASIDE, 2)
    expect(d).toBeLessThan(SIGHT[0])
  })

  it('goes into the walk field as a moving well, as a real one does: the pull and the carry read it there', () => {
    walkFacing.forward = { x: 0, y: 0, z: -1 }
    walkFacing.valid = true
    lookAround(HERE, 0)
    const w = plantedOf()!
    const slot = wellField.slotOf(wildKey(w, 0))
    expect(slot).toBeGreaterThanOrEqual(0)
    expect(wellField.isMoving(slot)).toBe(true)
  })

  it('stays where it was planted while in sight, and is planted again ahead of you once out of it', () => {
    walkFacing.forward = { x: 1, y: 0, z: 0 }
    walkFacing.right = { x: 0, y: 0, z: 1 }
    walkFacing.valid = true
    lookAround(HERE, 0)
    const first = plantedOf()!
    lookAround({ ...HERE, x: HERE.x + 50n }, 0)
    expect(plantedOf()!.id).toBe(first.id)
    const far = { ...HERE, x: HERE.x + 100_000n }
    lookAround(far, 0)
    const again = plantedOf()!
    expect(again.id).not.toBe(first.id)
    const c = centre(again)
    expect(Math.hypot(Number(c[0] - far.x), Number(c[1] - far.y), Number(c[2] - far.z))).toBeCloseTo(plantDistance(again.reach), -1)
  })

  it('without ?wildnear=1 there is none', () => {
    setWildNearForTest(false)
    lookAround(HERE, 0)
    expect(plantedOf()).toBeUndefined()
  })

  it('planting sends nothing and keeps nothing', () => {
    lookAround(HERE, 0)
    lookAround({ ...HERE, x: HERE.x + 100_000n }, 0)
    expect(plantedOf()).toBeDefined()
    expect(poolSends).not.toHaveBeenCalled()
    expect(relaySends).not.toHaveBeenCalled()
    expect(relayOpens).not.toHaveBeenCalled()
    expect(fetched).not.toHaveBeenCalled()
    expect(kept.size).toBe(0)
  })
})
