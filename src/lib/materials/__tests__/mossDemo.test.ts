import { afterEach, describe, expect, it, vi } from 'vitest'

const host = vi.hoisted(() => ({ preview: true }))
const held = vi.hoisted(() => ({ marked: 0 }))
vi.mock('../../blueprint/devGrant', () => ({ previewHost: () => host.preview }))
vi.mock('../../swarm/swarmGrant', () => ({ markSwarmHeld: () => { held.marked++ } }))

import { DEMO_BOX, demoMoss, demoStands, layMossDemo, mossDemoOn, startMossDemo } from '../mossDemo'

/** A world of open air that only remembers its cells. */
function airWorld(): { cells: Map<string, number>; setCs: (x: number, y: number, z: number, id: number) => unknown; blockCs: (x: number, y: number, z: number) => number } {
  const cells = new Map<string, number>()
  return { cells, setCs: (x, y, z, id) => { const k = `${x},${y},${z}`; if ((cells.get(k) ?? 0) === id) return null; cells.set(k, id); return {} }, blockCs: (x, y, z) => cells.get(`${x},${y},${z}`) ?? 0 }
}

afterEach(() => { vi.unstubAllGlobals(); host.preview = true; held.marked = 0 })

describe('the Mossweave demo (preview only)', () => {
  it('is a small wall, a wall of 500 blocks, and a roofed nook open only toward you', () => {
    const m = demoMoss(), at = (x: number, y: number, z: number): boolean => m.some((c) => c[0] === x && c[1] === y && c[2] === z)
    expect(m.filter((c) => c[2] === 4).length).toBe(15)
    expect(m.filter((c) => c[2] === 10).length).toBe(500)
    // Inside the nook is air, its mouth at x 6 is open, and it has a roof, a back and two sides.
    expect(at(8, 1, 1)).toBe(false); expect(at(6, 1, 1)).toBe(false); expect(at(5, 1, 1)).toBe(false)
    expect(at(8, 3, 1)).toBe(true); expect(at(11, 1, 1)).toBe(true); expect(at(8, 1, -1)).toBe(true); expect(at(8, 1, 3)).toBe(true)
    expect(m.every((c) => c[3] === 71)).toBe(true)
  })

  it('lays it where you stand, on rock, and knows when it has been drawn over', () => {
    const w = airWorld(), you = [100, 40, -7] as const
    expect(layMossDemo(w, you)).toBeGreaterThan(500)
    expect(w.blockCs(100, 39, -7)).toBe(1)
    expect(w.blockCs(100, 41, -3)).toBe(71)
    expect(w.blockCs(100, 40, -7)).toBe(0)
    expect([...w.cells.values()].filter((v) => v === 71).length).toBe(demoMoss().length)
    expect(demoStands(w, you)).toBe(true)
    expect(layMossDemo(w, you)).toBe(0)
    w.setCs(100, 45, 3, 0)
    expect(demoStands(w, you)).toBe(false)
    expect(DEMO_BOX.x1 - DEMO_BOX.x0).toBeGreaterThanOrEqual(24)
  })

  it('sends no event: laying it opens no socket, asks nothing of the network, and only writes cells', () => {
    let sockets = 0, asked = 0
    vi.stubGlobal('WebSocket', class { constructor() { sockets++ } send(): void { sockets++ } })
    vi.stubGlobal('fetch', () => { asked++; return Promise.reject(new Error('no network in the demo')) })
    const calls: string[] = []
    const w = airWorld(), watched = new Proxy(w, { get: (t, k) => { calls.push(String(k)); return t[k as keyof typeof t] } })
    layMossDemo(watched, [0, 0, 0]); demoStands(watched, [0, 0, 0])
    expect(sockets).toBe(0); expect(asked).toBe(0)
    expect(new Set(calls)).toEqual(new Set(['setCs', 'blockCs']))
  })

  it('is off on production whatever is asked, and off without the switch', async () => {
    vi.stubGlobal('location', { search: '?mossdemo=1', hostname: 'onosendai.tech' })
    host.preview = false
    expect(mossDemoOn()).toBe(false)
    await startMossDemo()
    expect(held.marked).toBe(0)
    host.preview = true
    expect(mossDemoOn()).toBe(true)
    vi.stubGlobal('location', { search: '?mosswalls=1', hostname: 'localhost' })
    expect(mossDemoOn()).toBe(false)
    await startMossDemo()
    expect(held.marked).toBe(0)
  })
})
