/**
 * blackSunMirror.test.tsx - one black sun in a gravity well's silver (owner, 2026-12-25, standing near a large core: "i
 * see 2 black sun reflections"). The silver draws the sun itself, crisp, where a mirror would show it (scene/silverEnv.ts).
 * The live reflection (scene/wellMirror.ts) drew the sun's ring a second time, in low resolution and, near the ball,
 * in another place: it looks its view up as if everything stood as far off as you do, and the sun is at no distance.
 * So the sun is left out of the live reflection's views, and stays in the sky.
 *
 * The real sun in an R3F root with no WebGL, and the real mirror with a renderer that only notes what it is asked to draw.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'

// The sun's name under it is drei text, which needs a browser; only the ring is looked at.
vi.mock('../WorldLabel', async (real) => ({ ...(await real<object>()), WorldLabel: () => null }))

import { createElement } from 'react'
import { PerspectiveCamera, Scene, Vector3, type Mesh, type Object3D, type WebGLRenderer } from 'three'
import { BlackSun } from '../BlackSun'
import { makeMirrorKit, mirrorFrame, registerMirrorWell, type MirrorWell } from '../wellMirror'
import { useCyberspace } from '../../store/useCyberspace'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'

let root: R3fRoot | null = null
const off: Array<() => void> = []
afterEach(async () => { while (off.length) off.pop()!(); await root?.unmount(); root = null })

/** The sun's group: the parent of the face that holds its ring (BlackSun.tsx). */
function sunOf(scene: Object3D): Object3D | null {
  let found: Object3D | null = null
  scene.traverse((o) => { if (!found && (o as Mesh).isMesh && (o as Mesh).geometry?.type === 'RingGeometry' && o.parent?.parent) found = o.parent.parent })
  return found
}

/** One view of the live reflection drawn for a well in front of the camera; what `seen` answers while it is drawn. */
function mirrorView<T>(seen: () => T): T[] {
  const well = { group: null, centre: new Vector3(0, 0, -16), rc: 4, shown: true, mat: { uniforms: { uReflOn: { value: 0 }, uRefl: { value: null }, uReflD: { value: 1 } } } } as unknown as MirrorWell
  const done = registerMirrorWell(well)
  const cam = new PerspectiveCamera(70, 1, 0.1, 1000)
  cam.lookAt(0, 0, -1)
  cam.updateMatrixWorld()
  const during: T[] = []
  let rt: unknown = null
  const gl = { getRenderTarget: () => rt, setRenderTarget: (t: unknown) => { rt = t }, clear: () => {}, render: () => { during.push(seen()) } } as unknown as WebGLRenderer
  try { mirrorFrame(makeMirrorKit(false), gl, new Scene(), cam, 900) } finally { done() }
  return during
}

describe('the black sun and a well\'s live reflection', () => {
  it('the sun is in the sky and never in a view the reflection draws; it is back in the sky after each', async () => {
    root = await r3fRoot({ width: 412, height: 915 })
    await root.render(createElement(BlackSun, { axes: useCyberspace.getState().axes() }))
    await root.frame()
    const sun = sunOf(root.state().scene)!
    expect(sun).not.toBeNull()
    expect(sun.visible).toBe(true)
    expect(mirrorView(() => sun.visible)).toEqual([false])
    expect(sun.visible).toBe(true)
  })

  it('a sun that is gone is let go of: a later view does not touch it', async () => {
    root = await r3fRoot({ width: 412, height: 915 })
    await root.render(createElement(BlackSun, { axes: useCyberspace.getState().axes() }))
    await root.frame()
    const sun = sunOf(root.state().scene)!
    await root.render(createElement('group'))
    expect(sunOf(root.state().scene)).toBeNull()
    expect(mirrorView(() => sun.visible)).toEqual([true])
  })
})
