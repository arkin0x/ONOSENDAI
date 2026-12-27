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
import { SIGHT, TIERS, nearestSmall, recentred, stateAt, wellOf, wildKey, type WildWell } from '../../lib/wildWells/wildWells'
import { walkFacing } from '../../lib/walkEye'
import { PLANT_ASIDE, PLANT_MARGIN, lookAround, nearestMember, resetWildWellsForTest, useWildWells, withPlanted } from '../useWildWells'
import { SAILFIN } from '../../lib/ships/shipDef'
import { setWildClockForTest } from '../wildClock'
import { wellField } from '../wellHold'
import { useTutorial } from '../useTutorial'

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

  it('is the nearest real small well, every element the same, its core just past its reach by two seconds of the Sailfin, a little right of ahead, and in sight', () => {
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
    expect(w.pair).toBe(false)
    expect(PLANT_MARGIN).toBe(Math.ceil(2 * SAILFIN.burn))
    const d = w.reach + PLANT_MARGIN
    const dx = Number(cx - HERE.x), dy = Number(cy - HERE.y), dz = Number(cz - HERE.z)
    expect(Math.abs(Math.hypot(dx, dy, dz) - d)).toBeLessThanOrEqual(2)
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
    expect(nearestMember(again, far, T)).toBeGreaterThanOrEqual(again.reach + PLANT_MARGIN)
    expect(Math.hypot(Number(c[0] - far.x), Number(c[1] - far.y), Number(c[2] - far.z))).toBeLessThan(SIGHT[0])
  })

  it('a pair: neither member starts you inside its pull, whichever way you face', () => {
    const pairs: WildWell[] = []
    for (let i = 0; i < 200_000 && pairs.length < 3; i++) {
      const w = wellOf(0, (3_000_000n + BigInt(i)) << 12n, 77n << 12n, (4_000_000n + BigInt(i % 23)) << 12n, 0)
      if (w?.pair) pairs.push(w)
    }
    expect(pairs).toHaveLength(3)
    // Each member's core from `at`, straight from the orbit (stateAt), not from the code under test.
    const members = (w: WildWell, at: { x: bigint; y: bigint; z: bigint }): [number, number] => {
      const q = new Float64Array(6), qv = new Float64Array(6)
      stateAt(w, T, q, qv)
      const ox = Number(w.bx - at.x), oy = Number(w.by - at.y), oz = Number(w.bz - at.z)
      return [Math.hypot(ox + q[0], oy + q[1], oz + q[2]), Math.hypot(ox + q[3], oy + q[4], oz + q[5])]
    }
    // Every way round, the 26 of a cube's faces, edges and corners.
    const ways: Array<[number, number, number]> = []
    for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) if (x || y || z) ways.push([x, y, z])
    let secondNearer = 0
    for (const pair of pairs) {
      // Standing at its first member's core: it is the nearest real small well.
      const p = new Float64Array(6), v = new Float64Array(6)
      stateAt(pair, T, p, v)
      const at = { x: pair.bx + BigInt(Math.round(p[0])), y: pair.by + BigInt(Math.round(p[1])), z: pair.bz + BigInt(Math.round(p[2])) }
      expect(nearestSmall(at.x, at.y, at.z, 0, T)!.id).toBe(pair.id)
      for (const [x, y, z] of ways) {
        resetWildWellsForTest()
        walkFacing.forward = { x, y, z }
        walkFacing.right = x === 0 && z === 0 ? { x: 1, y: 0, z: 0 } : { x: -z, y: 0, z: x }
        walkFacing.valid = true
        lookAround(at, 0)
        const w = plantedOf()!
        expect(w.pair).toBe(true)
        const [d0, d1] = members(w, at)
        if (d1 < d0) secondNearer++
        expect(d0).toBeGreaterThanOrEqual(w.reach + PLANT_MARGIN)
        expect(d1).toBeGreaterThanOrEqual(w.reach + PLANT_MARGIN)
        // Pushed out only as far as needed.
        expect(Math.min(d0, d1)).toBeLessThan(w.reach + PLANT_MARGIN + 3)
      }
    }
    // The case that matters was met: the other member nearer than the first.
    expect(secondNearer).toBeGreaterThan(0)
  })

  it('if no spot outside every pull is found, none is planted', () => {
    walkFacing.forward = { x: 1, y: 0, z: 0 }
    walkFacing.right = { x: 0, y: 0, z: 1 }
    walkFacing.valid = true
    // One try only, where that first spot leaves a pair's other member inside its pull: nothing planted, and the wells
    // as they were. (With every try the same spot gets one, pushed further out; so the first try was short.)
    const none: WildWell[] = []
    let shortFirst = 0
    for (let i = 0; i < 200_000 && shortFirst < 2; i++) {
      const pair = wellOf(0, (3_000_000n + BigInt(i)) << 12n, 77n << 12n, (4_000_000n + BigInt(i % 23)) << 12n, 0)
      if (!pair?.pair) continue
      const p = new Float64Array(6), v = new Float64Array(6)
      stateAt(pair, T, p, v)
      const at = { x: pair.bx + BigInt(Math.round(p[0])), y: pair.by + BigInt(Math.round(p[1])), z: pair.bz + BigInt(Math.round(p[2])) }
      for (const [x, z] of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) {
        walkFacing.forward = { x, y: 0, z }
        walkFacing.right = { x: -z, y: 0, z: x }
        walkFacing.valid = true
        resetWildWellsForTest()
        const all = withPlanted([], at, 0)
        if (all.length !== 1) continue
        const want = all[0].reach + PLANT_MARGIN
        // Where member 0 of the first try would stand: `want` ahead. Pushed further, the first try fell short.
        const q = new Float64Array(6), qv = new Float64Array(6)
        stateAt(all[0], T, q, qv)
        const d0 = Math.hypot(Number(all[0].bx - at.x) + q[0], Number(all[0].by - at.y) + q[1], Number(all[0].bz - at.z) + q[2])
        if (d0 < want + 2) continue
        resetWildWellsForTest()
        expect(withPlanted(none, at, 0, 1)).toBe(none)
        shortFirst++
        break
      }
    }
    expect(shortFirst).toBeGreaterThan(0)
    // And wherever one is planted, even pressed against the edge of space, where its base can go no lower than zero,
    // it never starts you inside a pull.
    walkFacing.forward = { x: -1, y: 0, z: 0 }
    walkFacing.right = { x: 0, y: 0, z: -1 }
    for (const at of [{ x: 40n, y: 40n, z: 40n }, { x: 3000n, y: 10n, z: 5000n }, { x: 0n, y: 0n, z: 0n }]) {
      resetWildWellsForTest()
      const got = withPlanted([], at, 0)
      for (const w of got) expect(nearestMember(w, at, T)).toBeGreaterThanOrEqual(w.reach + PLANT_MARGIN)
    }
  })

  it('the nearest real small well is the nearest: the search never stops at the first one it finds', () => {
    const size = 1n << BigInt(TIERS[0].n)
    const p = new Float64Array(6), v = new Float64Array(6)
    const distanceTo = (w: WildWell, at: typeof HERE): number => { stateAt(w, T, p, v); return Math.hypot(Number(w.bx - at.x) + p[0], Number(w.by - at.y) + p[1], Number(w.bz - at.z) + p[2]) }
    let firstWasNot = 0
    for (let n = 0; n < 12; n++) {
      const at = { x: HERE.x + BigInt(n * 7919) * 211n, y: HERE.y + BigInt(n * 104729) % size, z: HERE.z - BigInt(n * 3571) * 97n }
      // Every region within two each way, by hand, in the same order the search goes ring by ring.
      let best: WildWell | null = null, bestD = Infinity, first: WildWell | null = null
      const rx = at.x / size, ry = at.y / size, rz = at.z / size
      for (let r = 0n; r <= 2n; r++) for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) for (let l = -r; l <= r; l++) {
        if (i !== -r && i !== r && j !== -r && j !== r && l !== -r && l !== r) continue
        const w = wellOf(0, (rx + i) * size, (ry + j) * size, (rz + l) * size, 0)
        if (!w) continue
        first ??= w
        const d = distanceTo(w, at)
        if (d < bestD) { best = w; bestD = d }
      }
      const got = nearestSmall(at.x, at.y, at.z, 0, T, 2)
      expect(got?.id).toBe(best?.id)
      if (first && best && first.id !== best.id) firstWasNot++
    }
    // The case that matters was met: the first found was not the nearest, and the search went on past it.
    expect(firstWasNot).toBeGreaterThan(0)
  })

  it('moved toward the edge of space, a copy\'s region base stops at zero and never goes below it', () => {
    let real: WildWell | null = null
    for (let i = 0n; i < 200n && !real; i++) real = wellOf(0, i << 12n, 0n, 0n, 0)
    expect(real).not.toBeNull()
    const w = recentred(real!, 3n, 2n, 1n, T)
    expect(w.bx).toBe(0n)
    expect(w.by).toBe(0n)
    expect(w.bz).toBe(0n)
    // Away from the edge it is exactly where it was asked: its core in the gibson given.
    const far = recentred(real!, 50_000n, 60_000n, 70_000n, T)
    const q = new Float64Array(6), qv = new Float64Array(6)
    stateAt(far, T, q, qv)
    expect(far.bx + BigInt(Math.round(q[0]))).toBe(50_000n)
    expect(far.by + BigInt(Math.round(q[1]))).toBe(60_000n)
    expect(far.bz + BigInt(Math.round(q[2]))).toBe(70_000n)
  })

  it('the tutorial has no wild well at all, planted or real, and none pulls there', () => {
    walkFacing.forward = { x: 1, y: 0, z: 0 }
    walkFacing.right = { x: 0, y: 0, z: 1 }
    walkFacing.valid = true
    lookAround(HERE, 0)
    expect(useWildWells.getState().wells.length).toBeGreaterThan(0)
    useTutorial.setState({ active: true })
    const given = vi.spyOn(wellField, 'setWild')
    try {
      lookAround(HERE, 0)
      expect(useWildWells.getState().wells).toEqual([])
      // The field is given none: what it had eases out, as a well left behind does.
      expect(given).toHaveBeenLastCalledWith([], expect.any(Number))
    } finally { useTutorial.setState({ active: false }); given.mockRestore() }
    lookAround(HERE, 0)
    expect(plantedOf()).toBeDefined()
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
