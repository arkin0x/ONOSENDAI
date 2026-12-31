/**
 * beaconViewTurn.test.tsx - the starred chunk's beacon in the scene comes round with the view: the real
 * StarredChunkMarks in an R3F root with no WebGL, with SET WAYPOINT on for a chunk next to the one you stand in.
 *
 * The helper it calls is tested by itself (viewTurnUpright.test.ts); this is the call. With it gone the beacon keeps
 * no turn of its own, and on the frame the view turns its beam goes from the old up to the new at once.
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
  return { session: { plane: 0, world: { origin: { x: 0n, y: 0n, z: 0n } } } }
})
// TERRAIN is on, with a field whose origin is the middle of everything: no world is built for this.
vi.mock('../../store/useTerrain', async (real) => ({ ...(await real<object>()), terrainSession: fake.session, headNow: () => ({ x: 0n, y: 0n, z: 0n }) }))
// The field is drawn where it is: one step of the scene is one gibson.
vi.mock('../TerrainLayer', () => ({ fieldMatrix: (_s: unknown, _a: unknown, _e: unknown, out: { identity: () => unknown }) => out.identity(), drawnAnchor: () => fake.session.world.origin, drawnScale: () => 0 }))
vi.mock('../../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }))

import { createElement } from 'react'
import { Quaternion, Vector3 } from 'three'
import { StarredChunkMarks } from '../StarredChunkMarks'
import { beginViewTurn, endViewTurn, viewTurnLeft } from '../../lib/materials/mossWalls'
import { chunkKey } from '../../lib/terrain/coords'
import { useCyberspace } from '../../store/useCyberspace'
import { useStarredChunks } from '../../store/starredChunks'
import { useTerrain } from '../../store/useTerrain'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'

let root: R3fRoot | null = null
afterEach(async () => { endViewTurn(); useStarredChunks.setState({ guide: null }); await root?.unmount(); root = null })

const QUARTER = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2)

describe("the starred chunk's beacon through a turn of the view", () => {
  it('has no turn of its own until the view turns, then what is left of the turn, then none again', async () => {
    const cs = useCyberspace.getState()
    fake.session.plane = cs.plane
    useTerrain.setState({ active: true })
    useStarredChunks.setState({ guide: { key: chunkKey({ plane: cs.plane, x: 64n, y: 0n, z: 0n }), waypoint: true, hud: false }, entries: [] })
    root = await r3fRoot({ width: 800, height: 800 }, { frameClock: true })
    await root.render(createElement(StarredChunkMarks, { axes: cs.axes() }))
    await root.frame()
    const beacon = root.state().scene.getObjectByName('starred-chunk-beacon')
    expect(beacon).toBeTruthy()
    // The beacon is on: it stands in the scene, upright.
    expect(beacon!.visible).toBe(true)
    expect(beacon!.quaternion.angleTo(new Quaternion())).toBeCloseTo(0, 9)

    beginViewTurn(new Quaternion(), QUARTER, performance.now())
    await root.frame()
    const left = viewTurnLeft(performance.now(), new Quaternion())!
    expect(beacon!.quaternion.angleTo(left)).toBeCloseTo(0, 6)
    // Nearly the whole quarter turn is still to come on the first frame.
    expect(beacon!.quaternion.angleTo(new Quaternion())).toBeGreaterThan(1.4)
    for (let i = 0; i < 34; i++) await root.frame()
    expect(beacon!.quaternion.angleTo(new Quaternion())).toBeCloseTo(0, 9)
  })
})
