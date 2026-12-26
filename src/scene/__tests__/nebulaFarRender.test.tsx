/**
 * nebulaFarRender.test.tsx - the far levels of the nebula in the scene are turned as their own view was laid: the
 * real TerrainNebula in an R3F root with no WebGL, with far levels handed to it (the worker that makes them is not
 * run).
 *
 * How a level is placed is tested by itself (nebulaViewTurn.test.ts farLevelPlace); this is the scene using it. With
 * the turn left off the far group, a level still laid for the view before a turn stands a quarter turn off from the
 * world until its own comes, and goes back in one frame.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

const fake = vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>
  g.window ??= globalThis
  for (const k of ['addEventListener', 'removeEventListener']) g[k] ??= () => {}
  if (typeof g.localStorage === 'undefined') {
    const mem = new Map<string, string>()
    g.localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() } }
  }
  return { far: [] as unknown[] }
})
// The far levels as the scene would have them: handed over, not worked out.
vi.mock('../../hooks/useNebulaFar', async (real) => ({ ...(await real<object>()), useNebulaFar: () => fake.far }))

import { createElement } from 'react'
import { Quaternion } from 'three'
import { TerrainNebula } from '../TerrainNebula'
import { laidTurn } from '../viewTurnUpright'
import { FAR_SHARE_STRIDE } from '../../lib/nebulaField'
import type { Position, ViewAxes } from '../../lib/space'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'

let root: R3fRoot | null = null
afterEach(async () => { await root?.unmount(); root = null; fake.far = [] })

const R = 9
const N = R * 2 + 1
/** The view as it now is, and the one before a turn onto a wall: up was y, and is z. */
const NOW: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'z', dir: 1 }, out: { axis: 'y', dir: -1 } }
const BEFORE: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
const CENTRE: Position = { x: 1000n, y: 2000n, z: 3000n }

/** A whole volume with a nebula's core in its middle cell: a few puffs to draw. */
function volumeOf(axes: ViewAxes, scaleExp: number) {
  const values = new Uint8Array(N * N * N).fill(8)
  values[(R * N + R) * N + R] = 16
  return { values, radius: R, centre: CENTRE, axes, scaleExp }
}
/** A far level with no cloud in it (every cell's share nothing): its group and mesh stand in the scene all the same. */
const farOf = (level: number, axes: ViewAxes) => ({ ...volumeOf(axes, level), level, share: new Float32Array(N * N * N * FAR_SHARE_STRIDE) })

describe('the far levels of the nebula in the scene', () => {
  it('a level laid for the view before a turn is turned to stay where it is in the world; one laid for this view is not', async () => {
    const volume = volumeOf(NOW, 0)
    fake.far = [farOf(1, BEFORE), farOf(2, NOW)]
    root = await r3fRoot({ width: 800, height: 800 })
    await root.render(createElement(TerrainNebula, { volume: volume as never, win: { right: 0, up: 0, out: 0 } as never }))
    const scene = root.state().scene
    const old = scene.getObjectByName('terrain-nebula-far-1'), own = scene.getObjectByName('terrain-nebula-far-2')
    expect(old).toBeTruthy()
    expect(own).toBeTruthy()
    const turn = laidTurn(BEFORE, NOW, new Quaternion())
    // A quarter turn, and the far level's group has it.
    expect(turn.angleTo(new Quaternion())).toBeCloseTo(Math.PI / 2, 6)
    expect(old!.parent!.quaternion.angleTo(turn)).toBeCloseTo(0, 9)
    expect(own!.parent!.quaternion.angleTo(new Quaternion())).toBeCloseTo(0, 9)
  })
})
