/**
 * spriteRoute.test.tsx - ROUTE's line and ring in a real R3F root (scene/SpriteRoute.tsx): the route's points where the
 * field would place them, all of them sent to the GPU the frame after the route is written, then only the moving
 * point; and nothing drawn in the other plane.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import type { BufferAttribute, Line, Points } from 'three'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

const U = 65536
vi.mock('../../lib/sprites', async (real) => ({ ...(await real<object>()), pageBlocks: () => ({ clock: () => 100, version: () => 0, time: () => 0, hash: () => 'h', want: () => {} }) }))
// The sprite rests 7 gibsons along x from its base, where the route's last glide ended.
vi.mock('../../lib/sprites/watch', async (real) => ({ ...(await real<object>()), pathNow: () => ({ k: 99, kLo: 99, hold: true, A: [7 * U, 0, 0], B: null, m0: 0, m1: Infinity, P: [7 * U, 0, 0] }) }))

import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import type { Sprite } from '../../lib/sprites/resident'
import { ROUTE_OLDEST, ROUTE_TOP, SpriteRoute, routeLight } from '../SpriteRoute'
import { useSpriteFollow } from '../../store/spriteFollow'
import { useCyberspace } from '../../store/useCyberspace'

const BASE = 1n << 40n
const SPRITE = { id: 's', kind: 'resident', n: 6, bx: BASE, by: BASE, bz: BASE, plane: 0, side: 'blue', hardness: 1, hue: 0 } as unknown as Sprite
const AXES = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } } as never

let root: R3fRoot | null = null
afterEach(async () => { await root?.unmount(); root = null; useSpriteFollow.setState({ follow: null, route: null }) })

async function drawn(plane: 0 | 1 = 0): Promise<{ line: Line | undefined; ring: Points | undefined }> {
  useCyberspace.setState({ anchor: { x: BASE, y: BASE, z: BASE }, anchorPlane: plane, scaleExp: 0 })
  useSpriteFollow.setState({ route: { id: 's', plane: 0, label: 'S ROUTE', sprite: SPRITE, points: new Float64Array([0, 0, 0, 4 * U, 0, 0, 4 * U, 3 * U, 0]), last: 98 } })
  root = await r3fRoot()
  await root.render(createElement(SpriteRoute, { axes: AXES }))
  const all: unknown[] = []
  root.state().scene.traverse((o) => all.push(o))
  return { line: all.find((o) => (o as Line).isLine) as Line | undefined, ring: all.find((o) => (o as Points).isPoints) as Points | undefined }
}

describe('ROUTE in the scene', () => {
  it("the route's turns where the field places them, then on to where the sprite is", async () => {
    const { line, ring } = await drawn()
    expect(line).toBeDefined()
    expect(line!.geometry.drawRange.count).toBe(4)
    await root!.frame()
    const p = line!.geometry.getAttribute('position') as BufferAttribute
    const at = (i: number): number[] => [p.getX(i), p.getY(i), p.getZ(i)]
    // A gibson g from the corner is at g - 0.5 in cells at 2^0, as the field draws a light.
    expect(at(0)).toEqual([-0.5, -0.5, -0.5])
    expect(at(1)).toEqual([3.5, -0.5, -0.5])
    expect(at(2)).toEqual([3.5, 2.5, -0.5])
    expect(at(3)).toEqual([6.5, -0.5, -0.5])
    const r = ring!.geometry.getAttribute('position') as BufferAttribute
    expect([r.getX(0), r.getY(0), r.getZ(0)]).toEqual([6.5, -0.5, -0.5])
  })

  it('all of a route written again goes to the GPU on the next frame; after that only the point that moves', async () => {
    const { line } = await drawn()
    const p = line!.geometry.getAttribute('position') as BufferAttribute
    await root!.frame()
    expect(p.updateRanges).toEqual([])
    await root!.frame()
    expect(p.updateRanges).toEqual([{ start: 9, count: 3 }])
    await act(async () => { useSpriteFollow.setState({ route: { ...useSpriteFollow.getState().route!, points: new Float64Array([0, 0, 0, 5 * U, 0, 0]), last: 99 } }) })
    await root!.frame()
    expect(p.updateRanges).toEqual([])
  })

  it('the route fades from faint at its start to brightest at the sprite, and nothing along it is cut off', async () => {
    const { line } = await drawn()
    const c = line!.geometry.getAttribute('color') as BufferAttribute
    const top = (i: number): number => Math.max(c.getX(i), c.getY(i), c.getZ(i))
    // The newest point, at the sprite, is the brightest: ROUTE_TOP, which the bloom reads as full.
    expect(top(3)).toBeCloseTo(ROUTE_TOP, 6)
    for (let i = 0; i < 3; i++) expect(top(i)).toBeLessThan(top(i + 1))
    // The oldest is ROUTE_OLDEST of the newest, in every channel: the colour is the same all along, only fainter.
    expect(top(0)).toBeCloseTo(ROUTE_OLDEST * ROUTE_TOP, 6)
    for (const ch of ['getX', 'getY', 'getZ'] as const) expect(c[ch](0)).toBeCloseTo(c[ch](3) * ROUTE_OLDEST, 6)
    expect(ROUTE_OLDEST).toBeGreaterThanOrEqual(0.1)
    expect(ROUTE_OLDEST).toBeLessThanOrEqual(0.15)
    // Halfway along it is well under half: most of the route reads as dim, the last turns bright.
    expect(routeLight(0.5)).toBeLessThan(0.5)
  })

  it('nothing in the other plane', async () => {
    const { line, ring } = await drawn(1)
    expect(line).toBeUndefined()
    expect(ring).toBeUndefined()
  })
})
