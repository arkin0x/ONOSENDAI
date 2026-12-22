/**
 * wellInside.test.tsx - the dark swirl over the picture says that you are inside a gravity well's core (GravityWells.tsx;
 * owner, 2026-12-18), in every view, and never that VIEW's camera is: looking up on a core takes it under the surface.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() },
  }
}

import { createElement } from 'react'
import type { Mesh, ShaderMaterial } from 'three'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { placementKey, type Well } from '../../lib/gravityWell/wellRules'
import { useCyberspace } from '../../store/useCyberspace'
import { useGravityWells } from '../../store/useGravityWells'
import { wellField } from '../../store/wellHold'
import { walkEyeMix } from '../camera'
import { followCam } from '../followCam'
import { GravityWells, wellDepth, type WellDepth } from '../GravityWells'
import { coreMesh } from '../wellCore'
import { wellMirrorSwitch } from '../wellMirror'

const at = { x: 1000n, y: 1000n, z: 1000n }
const over = (y: bigint) => ({ ...at, y: at.y + y })
const unknown = (): WellDepth => ({ stand: null, from: Infinity })

describe('how far in a core you are', () => {
  it('goes by your eye: none standing on it, on the largest too, and a fade as you go under', () => {
    expect(wellDepth(unknown(), over(4n), 4.875, at, 4)).toBe(0)
    expect(wellDepth(unknown(), over(32n), 32.875, at, 32)).toBe(0)
    const near = wellDepth(unknown(), over(4n), 3.9, at, 4), deeper = wellDepth(unknown(), over(4n), 3.8, at, 4)
    expect(near).toBeGreaterThan(0)
    expect(deeper).toBeGreaterThan(near)
    expect(deeper).toBeLessThan(1)
    expect(wellDepth(unknown(), over(3n), 3, at, 4)).toBe(1)
  })
  it('with no camera at your eye you are where you were last seen in that gibson', () => {
    const you = unknown()
    const last = wellDepth(you, over(4n), 3.8, at, 4)
    expect(wellDepth(you, over(4n), null, at, 4)).toBe(last)
  })
  it('in a gibson you were not seen in: inside at its middle, not at its edge, where one left standing may be', () => {
    expect(wellDepth(unknown(), at, null, at, 4)).toBe(1)
    expect(wellDepth(unknown(), { x: at.x + 2n, y: at.y + 2n, z: at.z + 2n }, null, at, 4)).toBe(0)
    expect(wellDepth(unknown(), over(4n), null, at, 4)).toBe(0)
  })
  it('none in another plane', () => { expect(wellDepth(unknown(), null, null, at, 4)).toBe(0) })
})

describe('the picture', () => {
  const before = useCyberspace.getState()
  const well = { owner: 'f'.repeat(64), id: 'e'.repeat(64), at, plane: before.anchorPlane, cores: 4, strength: '1', placed: 1, createdAt: 1, out: false } as Well
  const key = `${placementKey(well)}|1`
  let r: R3fRoot
  /** The swirl's strength as drawn, 0 when it is not. */
  const swirl = (): number => {
    let found = 0
    r.state().scene.traverse((o) => { const u = ((o as Mesh).material as ShaderMaterial | undefined)?.uniforms?.uInside; if (u && o.visible && o.parent!.visible) found = u.value as number })
    return found
  }
  /** You `y` over the core's centre, VIEW's camera behind you `cam` over it. The scene's middle is your gibson's. */
  const stand = (cell: bigint, y: number, cam: number): void => {
    const p = over(cell)
    useCyberspace.setState({ walking: true, cursor: p, position: p, anchor: p, headPlane: well.plane, scaleExp: 0 })
    walkEyeMix.value = 1
    followCam.applied = true
    followCam.eye.set(0, y - Number(cell), 0)
    r.state().camera.position.set(0, cam - Number(cell), 0)
  }
  /** A drag on the scene: the free VIEW, its camera where the one behind you stood. */
  const drag = (): void => { useCyberspace.setState({ walking: false }); followCam.applied = false }

  beforeEach(async () => {
    wellMirrorSwitch.on = false
    wellField.set([{ key, at, plane: well.plane, cores: 4, strength: 1, instant: true }], performance.now())
    useGravityWells.setState({ owners: [{ owner: well.owner, wells: [well] }] as never })
    r = await r3fRoot()
    await r.render(createElement(GravityWells, { axes: before.axes() }))
  })
  afterEach(async () => {
    await r.unmount()
    wellMirrorSwitch.on = true
    walkEyeMix.value = 0
    followCam.applied = false
    wellField.set([], performance.now())
    useGravityWells.setState({ owners: [] })
    useCyberspace.setState({ walking: before.walking, cursor: before.cursor, position: before.position, anchor: before.anchor, headPlane: before.headPlane, scaleExp: before.scaleExp })
  })

  it('on a core, looking up: no swirl behind you, none as a drag lets the camera go, none on the way back', async () => {
    stand(4n, 4.875, 3)
    await r.frame()
    expect(swirl()).toBe(0)
    drag()
    await r.frame()
    expect(swirl()).toBe(0)
    walkEyeMix.value = 0.4
    useCyberspace.setState({ walking: true })
    await r.frame()
    expect(swirl()).toBe(0)
  })
  it('the core is drawn with a coarser mesh far off, and its own again near', async () => {
    const core = (): unknown => { let g: unknown; r.state().scene.traverse((o) => { if (((o as Mesh).material as ShaderMaterial | undefined)?.uniforms?.uReflOn) g = (o as Mesh).geometry }); return g }
    ;(r.state().gl.domElement as { height: number }).height = 1200
    stand(4n, 4.875, 8)
    drag()
    r.state().camera.position.set(0, 20, 0)
    await r.frame()
    expect(core()).toBe(coreMesh(24))
    r.state().camera.position.set(0, 246, 0)
    await r.frame()
    expect(core()).toBe(coreMesh(12))
    r.state().camera.position.set(0, 20, 0)
    await r.frame()
    expect(core()).toBe(coreMesh(24))
  })
  it('in a core: the same swirl behind you and in a free VIEW, wherever the camera is', async () => {
    stand(3n, 3.8, 8)
    await r.frame()
    const behind = swirl()
    expect(behind).toBeGreaterThan(0)
    expect(behind).toBeLessThan(1)
    drag()
    await r.frame()
    expect(swirl()).toBe(behind)
    r.state().camera.position.set(0, -3, 0)
    await r.frame()
    expect(swirl()).toBe(behind)
  })
})
