/**
 * uprightWiring.test.tsx - the things in the scene that keep themselves upright are the ones held through a turn of
 * the view (scene/viewTurnUpright.ts): the real spawn marker and the real Black Sun in an R3F root with no WebGL.
 *
 * - The spawn marker's model has no turn of its own with no turn on, and what is left of the view's turn during one.
 * - The Black Sun's words are a label at the sun's middle dropped under the ring, so they come round with the view as
 *   every label's drop does (worldLabelViewTurn.test.tsx); as a label standing under the ring with a small drop they
 *   swung a quarter round the ring in one frame.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

const seen = vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>
  g.window ??= globalThis
  for (const k of ['addEventListener', 'removeEventListener']) g[k] ??= () => {}
  if (typeof g.localStorage === 'undefined') {
    const mem = new Map<string, string>()
    g.localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() } }
  }
  return { labels: [] as Array<{ text: string; at?: number[]; offset?: number[] }> }
})
// The labels are drei text, which needs a browser: what each is asked to be is kept instead.
vi.mock('../WorldLabel', async (real) => ({ ...(await real<object>()), WorldLabel: (p: { text: string; at?: number[]; offset?: number[] }) => { seen.labels.push(p); return null } }))
// The marker's model is a file: one with no parts, so only its group is in the scene.
vi.mock('@react-three/drei', () => ({ useGLTF: Object.assign(() => ({ nodes: {}, materials: {} }), { preload: () => {} }) }))

import { createElement } from 'react'
import { Quaternion, Vector3, type Mesh, type Object3D, type RingGeometry } from 'three'
import { BlackSun } from '../BlackSun'
import { SpawnMarker, spawnPlane, spawnPosition } from '../SpawnMarker'
import { beginViewTurn, endViewTurn, viewTurnLeft } from '../../lib/materials/mossWalls'
import { useCyberspace } from '../../store/useCyberspace'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'

let root: R3fRoot | null = null
afterEach(async () => { endViewTurn(); await root?.unmount(); root = null; seen.labels.length = 0 })

const PUBKEY = '3f'.repeat(32)
const QUARTER = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2)

describe('the spawn marker through a turn of the view', () => {
  it('has no turn of its own until the view turns, then what is left of the turn, then none again', async () => {
    useCyberspace.setState({ anchor: spawnPosition(PUBKEY), anchorPlane: spawnPlane(PUBKEY), scaleExp: 0 })
    const axes = useCyberspace.getState().axes()
    root = await r3fRoot({ width: 800, height: 800 }, { frameClock: true })
    await root.render(createElement(SpawnMarker, { pubkey: PUBKEY, axes }))
    await root.frame()
    const marker = root.state().scene.getObjectByName('spawn-marker')
    expect(marker).toBeTruthy()
    expect(marker!.quaternion.angleTo(new Quaternion())).toBeCloseTo(0, 9)

    beginViewTurn(new Quaternion(), QUARTER, performance.now())
    await root.frame()
    const left = viewTurnLeft(performance.now(), new Quaternion())!
    expect(marker!.quaternion.angleTo(left)).toBeCloseTo(0, 6)
    // Nearly the whole quarter turn is still to come on the first frame.
    expect(marker!.quaternion.angleTo(new Quaternion())).toBeGreaterThan(1.4)
    for (let i = 0; i < 34; i++) await root.frame()
    expect(marker!.quaternion.angleTo(new Quaternion())).toBeCloseTo(0, 9)
  })
})

describe("the Black Sun's words", () => {
  /** The ring's outer radius, read off the sun's own ring. */
  function ringOuter(scene: Object3D): number {
    let outer = 0
    scene.traverse((o) => { const g = (o as Mesh).geometry as RingGeometry | undefined; if ((o as Mesh).isMesh && g?.type === 'RingGeometry') outer = Math.max(outer, g.parameters.outerRadius) })
    return outer
  }

  it('are a label at the middle of the sun, dropped to under its ring: the drop is what comes round with the view', async () => {
    const axes = useCyberspace.getState().axes()
    root = await r3fRoot({ width: 800, height: 800 })
    await root.render(createElement(BlackSun, { axes }))
    const words = seen.labels.at(-1)
    expect(words).toBeTruthy()
    const outer = ringOuter(root.state().scene)
    expect(outer).toBeGreaterThan(100)
    expect(words!.at).toEqual([0, 0, 0])
    expect(words!.offset![0]).toBe(0)
    expect(words!.offset![2]).toBe(0)
    // Under the ring, by a little: the whole way from the middle is in the drop.
    expect(words!.offset![1]).toBeLessThan(-outer)
    expect(words!.offset![1]).toBeGreaterThan(-outer - 1)
  })
})
