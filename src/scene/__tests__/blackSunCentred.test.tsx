/**
 * blackSunCentred.test.tsx - at load, MAIN looks straight at the black sun: its centre stands on the reticle's own
 * centre (owner, 2026-12-11: "the reticle is centered within the survey ring but not within the black sun when I load
 * the app").
 *
 * The rig (Scene.tsx Rig) frames the boot straight on, facing +Z, the sun's bearing. On its first frame the target
 * moved without the camera: walking, the walker's point is drawn on its gibson's floor, half a cell under the cursor's
 * middle (store/walkFluid.ts groundFluid, the step WALK's drop), so the orbit tipped atan(0.5 / 26), about 1.1 degrees,
 * down, and MAIN's eye, which keeps the look it glides in along, kept it: the sun sat 5.6 px over the reticle on a
 * 412x915 phone and 16.6 px over it at 1440x900 (scripts/black-sun-probe.mjs). The first frame now carries the camera
 * with the target, as a zoom does (lib/zoomOrbit.ts carryOrbit).
 *
 * The real rig, the real sun and the real lens (PortraitFovLens: 120 degrees tall on a phone held upright) in an R3F
 * root with no WebGL, at the owner's phone, another phone and a desktop; the sun's centre projected through the
 * camera's turn and projection, as lib/bearing.ts draws it, against where styles.css puts the reticle's centre
 * (.terrain-crosshair: its box on a whole pixel at the middle less RETICLE_CENTRE, then RETICLE_CENTRE in).
 */

import { afterEach, describe, expect, it, vi } from 'vitest'

// The rig and the controls listen on the window and the canvas's document; the stores keep settings in localStorage.
// Hoisted, so they are there before the modules below load.
const quiet = vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>
  g.window ??= globalThis
  for (const k of ['addEventListener', 'removeEventListener']) g[k] ??= () => {}
  if (typeof g.localStorage === 'undefined') {
    const mem = new Map<string, string>()
    g.localStorage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, String(v)) },
      removeItem: (k: string) => { mem.delete(k) },
      clear: () => { mem.clear() },
    }
  }
  return { addEventListener: () => {}, removeEventListener: () => {} }
})
// The sun's name under it is drei text, which needs a browser; only the ring is measured.
vi.mock('../WorldLabel', async (real) => ({ ...(await real<object>()), WorldLabel: () => null }))

import { createElement, Fragment } from 'react'
import { Vector3, type Mesh, type Object3D, type PerspectiveCamera, type RingGeometry } from 'three'
import { Rig } from '../Scene'
import { BlackSun } from '../BlackSun'
import { PortraitFovLens } from '../PortraitFovLens'
import { CAMERA_FAR, CAMERA_NEAR, FOV } from '../camera'
import { RETICLE_CENTRE } from '../../hooks/virtualCursor'
import { useCyberspace } from '../../store/useCyberspace'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'

let root: R3fRoot | null = null
afterEach(async () => { await root?.unmount(); root = null; useCyberspace.setState({ walking: false }) })

/** The sun's group: the parent of the face that holds its ring (BlackSun.tsx). */
function sunOf(scene: Object3D): Object3D {
  let found: Object3D | null = null
  scene.traverse((o) => {
    const g = (o as Mesh).geometry as RingGeometry | undefined
    if (!found && (o as Mesh).isMesh && g?.type === 'RingGeometry' && o.parent?.parent) found = o.parent.parent
  })
  if (!found) throw new Error('no black sun in the scene')
  return found
}

/** Where the sun's centre and the reticle's centre stand on a screen of `width` by `height` after loading into MAIN, CSS pixels. */
async function atLoad(width: number, height: number): Promise<{ sun: { x: number; y: number }; reticle: { x: number; y: number } }> {
  root = await r3fRoot({ width, height })
  await root.render(createElement('group'))
  // The canvas's document, which the rig and the controls listen on.
  ;(root.state().gl.domElement as unknown as { ownerDocument: unknown }).ownerDocument = quiet
  // The app's camera as the Canvas makes it (Scene.tsx).
  const cam = root.state().camera as PerspectiveCamera
  cam.fov = FOV
  cam.near = CAMERA_NEAR
  cam.far = CAMERA_FAR
  cam.aspect = width / height
  cam.position.set(0, 0, 26)
  cam.updateProjectionMatrix()
  // MAIN walks (store/padMode.ts enterTerrainMode).
  useCyberspace.setState({ walking: true })
  const axes = useCyberspace.getState().axes()
  await root.render(createElement(Fragment, null, createElement(PortraitFovLens), createElement(Rig), createElement(BlackSun, { axes })))
  for (let i = 0; i < 30; i++) await root.frame()
  const sun = sunOf(root.state().scene)
  // As lib/bearing.ts draws it: the offset from the camera through the camera's turn, then its projection.
  const view = sun.position.clone().sub(cam.position).applyQuaternion(cam.quaternion.clone().invert())
  const ndc = new Vector3().copy(view).applyMatrix4(cam.projectionMatrix)
  return {
    sun: { x: ((ndc.x + 1) / 2) * width, y: ((1 - ndc.y) / 2) * height },
    // styles.css .terrain-crosshair: left/top round(nearest, 50% - RETICLE_CENTRE, 1px), its centre RETICLE_CENTRE in.
    reticle: { x: Math.round(width / 2 - RETICLE_CENTRE.x) + RETICLE_CENTRE.x, y: Math.round(height / 2 - RETICLE_CENTRE.y) + RETICLE_CENTRE.y },
  }
}

describe('at load, the black sun stands on the reticle', () => {
  for (const [width, height, name] of [[412, 915, "the owner's phone"], [390, 844, 'a phone'], [1440, 900, 'a desktop']] as const) {
    it(`${name}, ${width}x${height}: the sun's centre within a pixel of the reticle's`, async () => {
      const { sun, reticle } = await atLoad(width, height)
      expect(sun.x).toBeGreaterThan(0)
      expect(Math.abs(sun.x - reticle.x)).toBeLessThanOrEqual(1)
      expect(Math.abs(sun.y - reticle.y)).toBeLessThanOrEqual(1)
    })
  }
})
