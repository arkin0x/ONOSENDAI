/**
 * earthGlobeTap.test.tsx - a tap on the globe in VIEW with a finger is the globe's, never the plane's (owner,
 * 2026-12-13: "it assumes that everywhere I tap I want to tap on the implied plane; this should basically be turned
 * off when Earth's WGS84 is part of the hit ray. Tap and hold can allow me to drag the cursor on the place, but not
 * for taps."), and Earth is opaque ("I dont know why I can see inside of the earth. it should be opaque"; "i shouldnt
 * be able to see blocks that are occluded by the wgs84").
 *
 * The real Earth (and StopCubes) at Earth's zoom (2^52), framed by the compass's EARTH (viewEarth), in an R3F root with
 * no WebGL (test/r3fRoot.ts) at 390 by 844. A tap's lift goes through VIEW's own (ViewTapLayer liftTap), its click
 * through R3F's, and an unclaimed click through the page's (useViewTouch placeViewTap, App.tsx onSceneTap).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const g = globalThis as unknown as Record<string, unknown>
  g.window ??= globalThis
  g.addEventListener ??= () => {}
  g.removeEventListener ??= () => {}
  if (typeof g.localStorage === 'undefined') {
    const mem = new Map<string, string>()
    g.localStorage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, String(v)) },
      removeItem: (k: string) => { mem.delete(k) },
      clear: () => { mem.clear() },
    }
  }
})
// Labels as WorldLabel builds them, each line a plain mesh with a material of its own in its place (no font is fetched).
vi.mock('@react-three/drei', async () => {
  const { createElement: h, forwardRef } = await import('react')
  return { Text: forwardRef((props: { position?: unknown; children?: unknown }, ref) => h('mesh', { name: `text:${String(props.children)}`, ref, position: props.position }, h('meshBasicMaterial'))) }
})
vi.mock('../../hooks/useCoastline', () => ({ useCoastline: () => null }))

import { createElement, Fragment } from 'react'
import { FrontSide, Mesh, Vector3, type MeshBasicMaterial, type Object3D, type PerspectiveCamera } from 'three'
import { coordToXyz } from 'cyberspace-core'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { FOV, verticalFov } from '../camera'
import { alignedOrigin, useCyberspace } from '../../store/useCyberspace'
import { getStopByHeight, getStopIndex, useHyperspace } from '../../store/useHyperspace'
import { appendStops, mergeAll } from '../../lib/hyperspace/compactIndex'
import { landfallCoordApprox } from '../../lib/hyperspace/landfall'
import { EARTH_SCALE_EXP, onEarthSurface } from '../../lib/hyperspace/interest'
import { stopPosition, viewEarth } from '../../hud/HyperspacePanel'
import { setFingerInput } from '../../hooks/useFingerInput'
import { placeViewTap, viewTouchNow } from '../../hooks/useViewTouch'
import { viewTap } from '../../lib/viewTap'
import { rayEntersEarth } from '../../lib/earthBody'
import { markerCentre, type ViewAxes } from '../../lib/space'
import { EARTH_BODY_ORDER, EARTH_BODY_SHARE, Earth, drawnEarth, earthInRender } from '../Earth'
import { BG } from '../../lib/palette'
import { aimViewTap, liftTap } from '../ViewTapLayer'
import { StopCubes } from '../StopCubes'

const W = 390
const H = 844
const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: W, height: H }) } as unknown as HTMLElement
const S = () => useCyberspace.getState()

let r: R3fRoot
let axes: ViewAxes

beforeEach(async () => {
  setFingerInput(true)
  viewTap.pending = null
  viewTap.earth = null
  useHyperspace.setState({ scrubHeight: null, viewOwned: false, viewedStop: null, destination: null })
  useCyberspace.setState({ walking: false })
  S().setPlane(0)
  r = await r3fRoot({ width: W, height: H })
  await r.render(createElement('group'))
  viewEarth()
  axes = S().axes()
})
afterEach(async () => { await r?.unmount(); setFingerInput(false) })

/** The globe as Earth draws it now. */
const globe = () => earthInRender(S().anchor, S().scaleExp, 0, axes)!

/** The camera `distance` cells from the planet's centre along `dir`, looking at the centre. */
function frame(dir: [number, number, number], distance = 26): PerspectiveCamera {
  const g = globe()
  const n = Math.hypot(...dir)
  const cam = r.state().camera as PerspectiveCamera
  // A phone's wide lens, as the app's (scene/camera.ts), so the globe is a disc with open space round it.
  cam.fov = verticalFov(FOV, W / H)
  cam.updateProjectionMatrix()
  cam.position.set(g.centre[0] + (dir[0] / n) * distance, g.centre[1] + (dir[1] / n) * distance, g.centre[2] + (dir[2] / n) * distance)
  cam.lookAt(new Vector3(...g.centre))
  cam.updateMatrixWorld()
  return cam
}

/** Where a render point is on screen, CSS pixels. */
function project(cam: PerspectiveCamera, p: Vector3): [number, number] {
  const v = p.clone().project(cam)
  return [((v.x + 1) / 2) * W, ((1 - v.y) / 2) * H]
}

/** A point on the globe's near face, `side` of its radius off its middle on screen. */
function onGlobe(cam: PerspectiveCamera, side: [number, number]): [number, number] {
  const g = globe()
  const toCam = cam.position.clone().sub(new Vector3(...g.centre)).normalize()
  const right = new Vector3(1, 0, 0).applyQuaternion(cam.quaternion)
  const up = new Vector3(0, 1, 0).applyQuaternion(cam.quaternion)
  const z = Math.sqrt(1 - side[0] ** 2 - side[1] ** 2)
  const p = new Vector3(...g.centre).addScaledVector(right, side[0] * g.radius).addScaledVector(up, side[1] * g.radius).addScaledVector(toCam, z * g.radius)
  return project(cam, p)
}

describe('a tap on the globe is never the plane\'s', () => {
  it('compass EARTH, then a tap on the globe: the place on Earth under the finger, not a cell of the plane', async () => {
    expect(S().scaleExp).toBe(EARTH_SCALE_EXP)
    expect(viewTouchNow()).toBe(true)
    await r.render(createElement(Earth, { axes }))
    const cam = frame([0.3, 0.4, 1])
    await r.frame()
    const [x, y] = onGlobe(cam, [0.35, -0.2])
    // What the plane would have made of it: a cell on the plane through the cursor at the planet's core.
    const plane = aimViewTap(cam, canvas, x, y)!
    expect(plane.plane).not.toBeNull()

    liftTap(cam, canvas, x, y)
    expect(viewTap.pending).toBeNull()
    expect(viewTap.earth?.label).toMatch(/^EARTH · /)
    // Nothing in the scene claimed the click (the owner's phone): the page's tap picks the place all the same.
    placeViewTap()
    expect(S().focus?.label).toMatch(/^EARTH · /)
    expect(onEarthSurface(S().cursor)).toBe(true)
    expect(S().cursor).not.toEqual(plane.position)
  })

  it('the globe\'s own click picks the same place, where the ray first meets the WGS84 ground', async () => {
    await r.render(createElement(Earth, { axes }))
    const cam = frame([-0.5, 0.2, 1])
    await r.frame()
    const [x, y] = onGlobe(cam, [-0.2, 0.3])
    liftTap(cam, canvas, x, y)
    const lifted = viewTap.earth!
    expect(lifted.label).toMatch(/^EARTH · /)
    await r.tap(x, y)
    expect(S().focus?.label).toBe(lifted.label)
    expect(S().cursor).toEqual(lifted.position)
  })

  it('off the globe a tap is the plane\'s, as before; held on the globe a finger still aims on the plane', async () => {
    await r.render(createElement(Earth, { axes }))
    const cam = frame([0, 0, 1])
    await r.frame()
    // Well off the disc: the plane.
    const g = globe()
    const [gx, gy] = project(cam, new Vector3(...g.centre))
    const rPx = (g.radius / Math.sqrt(26 ** 2 - g.radius ** 2)) / Math.tan((cam.fov * Math.PI) / 360) * (H / 2)
    // Well clear of the disc, on screen.
    const off: [number, number] = [gx, gy + rPx + 60]
    expect(off[1]).toBeLessThan(H - 10)
    liftTap(cam, canvas, off[0], off[1])
    expect(viewTap.earth).toBeNull()
    expect(viewTap.pending).not.toBeNull()
    // A held aim on the globe (the lift of an aim asks aimViewTap itself): a cell of the plane.
    const [x, y] = onGlobe(cam, [0.1, 0.1])
    expect(aimViewTap(cam, canvas, x, y)!.plane).not.toBeNull()
  })

  it('the tap asks the globe Earth has on screen, and nothing where Earth draws none', async () => {
    await r.render(createElement(Earth, { axes }))
    const cam = frame([0.2, -0.3, 1])
    await r.frame()
    // The very globe Earth drew (one object, worked out once by its render, read by every frame a finger is down).
    expect(drawnEarth.current).not.toBeNull()
    expect(drawnEarth.current!.centre).toEqual(globe().centre)
    const [x, y] = onGlobe(cam, [0.25, 0.25])
    liftTap(cam, canvas, x, y)
    expect(viewTap.earth).not.toBeNull()
    // Earth gone from the scene: the same finger, the same camera, is a tap on the plane.
    viewTap.earth = null
    await r.render(createElement('group'))
    expect(drawnEarth.current).toBeNull()
    liftTap(cam, canvas, x, y)
    expect(viewTap.earth).toBeNull()
    expect(viewTap.pending).not.toBeNull()
  })
})

describe('Earth is opaque', () => {
  /** Two landfalls among real block hashes: one facing `dir` from the planet's centre, one on the far side. */
  function nearAndFar(dir: Vector3): [string, string] {
    const C = 1n << 84n
    let near: [number, string] = [-2, '']
    let far: [number, string] = [2, '']
    for (let i = 0; i < 2000; i++) {
      const h = (0x6a000000 + i).toString(16).padStart(8, '0').repeat(8)
      const { x, y, z } = coordToXyz(landfallCoordApprox(h))
      const v = new Vector3(Number(x - C), Number(y - C), Number(z - C)).normalize()
      const d = v.dot(dir)
      if (d > near[0]) near = [d, h]
      if (d < far[0]) far = [d, h]
    }
    return [near[1], far[1]]
  }

  it('its body is the WGS84 ground drawn first, front faces, writing depth; a block behind it is hidden, one in front shown', async () => {
    // The camera's side, in cyberspace axes: render +z is cyberspace z times axes.out.dir.
    const dirRender: [number, number, number] = [0.2, 0.3, 1]
    const cs = new Vector3()
    const ax = [axes.right, axes.up, axes.out]
    ax.forEach((a, i) => { cs[a.axis] += dirRender[i] * a.dir })
    const [nearHash, farHash] = nearAndFar(cs.normalize())
    const land = (height: number, hash: string) => ({ height, kind: 'landfall' as const, merkleRoot: '0'.repeat(64), blockHash: hash, coordExact: null, coordApprox: landfallCoordApprox(hash) })
    appendStops(getStopIndex(), [land(760001, nearHash), land(760002, farHash)])
    mergeAll(getStopIndex())
    useHyperspace.setState((s) => ({ indexVersion: s.indexVersion + 1 }))

    // The near one the destination, the far one the scrubbed block: both drawn as the yellow cube.
    useHyperspace.setState({ destination: 760001, scrubHeight: 760002 })
    await r.render(createElement(Fragment, null, createElement(Earth, { axes }), createElement(StopCubes, { axes })))
    const cam = frame(dirRender)
    for (let i = 0; i < 3; i++) await r.frame()

    // The body: front faces only, depth written, painted the page's background (so a cloud drawn behind the scene with
    // no depth test is covered too), drawn before anything else, a hair under the ground.
    let body: Mesh | null = null
    r.state().scene.traverse((o: Object3D) => { if ((o as Mesh).isMesh && o.renderOrder === EARTH_BODY_ORDER) body = o as Mesh })
    expect(body).not.toBeNull()
    const m = body!.material as MeshBasicMaterial
    expect(m.side).toBe(FrontSide)
    expect(m.depthWrite).toBe(true)
    expect(m.depthTest).toBe(true)
    expect(m.colorWrite).toBe(true)
    expect(`#${m.color.getHexString()}`).toBe(BG)
    expect(m.transparent).toBe(false)
    expect(m.fog).toBe(false)
    expect(m.toneMapped).toBe(false)
    r.state().scene.traverse((o: Object3D) => { if (o !== body && ((o as Mesh).isMesh || (o as { isPoints?: boolean }).isPoints || (o as { isLineSegments?: boolean }).isLineSegments)) expect(o.renderOrder).toBeGreaterThan(EARTH_BODY_ORDER) })
    const g = globe()
    expect(body!.scale.toArray()).toEqual(g.semi.map((v) => v * EARTH_BODY_SHARE))

    const cubeOf = (height: number): Mesh => {
      let c: Mesh | null = null
      r.state().scene.traverse((o: Object3D) => { if ((o as Mesh).isMesh && o.userData.height === height) c = o as Mesh })
      expect(c).not.toBeNull()
      return c!
    }
    const nearCube = cubeOf(760001)
    const farCube = cubeOf(760002)
    // Where the app puts them: on the ground, one facing the camera, one behind the planet.
    const s = S()
    const at = (h: number) => new Vector3(...markerCentre(stopPosition(getStopByHeight(h)!), alignedOrigin(s.anchor, s.scaleExp), s.scaleExp, axes))
    expect(nearCube.getWorldPosition(new Vector3()).distanceTo(at(760001))).toBeLessThan(1e-6)
    expect(farCube.getWorldPosition(new Vector3()).distanceTo(at(760002))).toBeLessThan(1e-6)
    // The body stands between the eye and the far block, and not between the eye and the near one.
    const toFar = farCube.getWorldPosition(new Vector3()).sub(cam.position)
    const tFar = rayEntersEarth(g, cam.position.x, cam.position.y, cam.position.z, toFar.x, toFar.y, toFar.z, EARTH_BODY_SHARE)
    expect(tFar).not.toBeNull()
    expect(tFar!).toBeLessThan(1)
    const toNear = nearCube.getWorldPosition(new Vector3()).sub(cam.position)
    const tNear = rayEntersEarth(g, cam.position.x, cam.position.y, cam.position.z, toNear.x, toNear.y, toNear.z, EARTH_BODY_SHARE)
    expect(tNear === null || tNear > 1).toBe(true)
    // And the far block shows nothing at all, the near one is drawn.
    expect(farCube.visible).toBe(false)
    expect(nearCube.visible).toBe(true)

    // The destination's name over it: shown while it faces the camera.
    const label = (): Object3D => {
      let t: Object3D | null = null
      r.state().scene.traverse((o: Object3D) => { if (o.name === 'text:BLOCK 760001') t = o })
      expect(t).not.toBeNull()
      // WorldLabel's own group: the line inside its facing and lifted groups.
      return t!.parent!.parent!.parent!
    }
    expect(label().visible).toBe(true)
    // Drawn whole over the body, never cut by it: the labels the horizon hides take no depth test, nor does the
    // selected cube; the horizon test alone hides them.
    const textOf = (name: string): Mesh => {
      let t: Mesh | null = null
      r.state().scene.traverse((o: Object3D) => { if (o.name === `text:${name}`) t = o as Mesh })
      expect(t).not.toBeNull()
      return t!
    }
    for (const name of ['BLOCK 760001', 'EQUATOR', 'PRIME MERIDIAN', 'EARTH\nr 6371 km']) {
      expect((textOf(name).material as MeshBasicMaterial).depthTest, name).toBe(false)
    }
    expect((nearCube.material as MeshBasicMaterial).depthTest).toBe(false)
    expect(nearCube.renderOrder).toBeGreaterThan(0)

    // Orbit round to the far block: now it shows, and the other is hidden, its name with it.
    frame([-dirRender[0], -dirRender[1], -dirRender[2]])
    await r.frame()
    expect(farCube.visible).toBe(true)
    expect(nearCube.visible).toBe(false)
    expect(label().visible).toBe(false)
    // The planet's own name, over its pole, is never hidden by the horizon: it names the planet, from either side.
    expect(textOf('EARTH\nr 6371 km').parent!.parent!.parent!.visible).toBe(true)
  })
})
