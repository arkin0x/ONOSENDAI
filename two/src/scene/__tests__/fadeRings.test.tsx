/**
 * fadeRings.test.tsx: hidden audio's rings while it is placed
 * (scene/AudioSphereGhost.tsx; owner, 2026-12-10, item 47): "the fade start
 * and fade end both have an extra ring that appears to just face the camera
 * and it's not the same size as the other rings". Each sphere is three rings
 * on the axes and nothing more, nothing in it turns with the camera, FADE
 * START's are blue and FADE END's red (the red a touch fainter), and zoomed
 * far out, rings under MIN_RING_PX across stand down. Each ring's radius,
 * measured off the drawn geometry, against the number the deploy bar's card
 * renders: hud/__tests__/audioFadeEnd.test.tsx.
 *
 * AudioSphereGhost runs in a real R3F root (test/r3fRoot.ts).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { Color, Quaternion, Vector3, type Group, type Object3D } from 'three'
import type { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import type { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import type { AudioItem } from '../../lib/audioItem'
import { FADE_END, FADE_START } from '../../lib/palette'
import type { Position } from '../../lib/space'
import { useCyberspace } from '../../store/useCyberspace'
import { useShards } from '../../store/useShards'
import { AudioSphereGhost, GHOST_OPACITY, MIN_RING_PX, RING_SEGMENTS, ringSegments, ringsAcrossPx } from '../AudioSphereGhost'

// An exact gibson, 2, 2 and 3 gibsons from its height-4 region's low corner (as audioFadeEnd.test.tsx).
const CURSOR: Position = { x: (1n << 70n) + 0x1d3c5a7f2n, y: (1n << 60n) + 0x2b2n, z: (1n << 72n) + 0x7e3n }
const HEIGHT = 4
const LANDING: [number, number, number] = [3, -2, 5]

const audio: AudioItem = {
  title: 'Drip', about: '', url: 'https://blossom.test/' + 'ab'.repeat(32), mime: 'audio/mpeg', hash: 'ab'.repeat(32),
  originalHash: 'cd'.repeat(32), size: 2048, keyHex: 'ef'.repeat(32), nonceHex: '01'.repeat(12), autoplay: true, loop: true, retrigger: 'once', walkOnly: false,
}

let r: R3fRoot | null = null
beforeEach(() => {
  useCyberspace.setState({ position: CURSOR, anchor: CURSOR, cursor: CURSOR, placeAim: null, buildStep: 0, scaleExp: 0 })
})
afterEach(async () => {
  await r?.unmount()
  r = null
  useShards.getState().cancelDeploy()
})

/** Audio being placed at HEIGHT with these FADE START and FADE END, its ghost drawn and two frames run. */
async function placing(a: Partial<AudioItem>): Promise<R3fRoot> {
  useShards.getState().startDeployAudio({ ...audio, ...a })
  useShards.setState({ deployHeightAuto: false })
  useShards.getState().setDeployHeight(HEIGHT)
  r = await r3fRoot()
  await r.render(createElement(AudioSphereGhost, { landingAt: () => LANDING }))
  await r.frame()
  await r.frame()
  return r
}

/** Every line object drawn under `root`. */
function lineObjects(root: Object3D): Object3D[] {
  const out: Object3D[] = []
  root.traverse((o) => { if ((o as { isLine?: boolean }).isLine || (o as { isLineSegments2?: boolean }).isLineSegments2 || o.type === 'LineLoop' || o.type === 'Line') out.push(o) })
  return out
}

/** One sphere's rings: its group and its one line object. */
function sphere(root: Object3D, which: 'start' | 'end'): { group: Group; lines: LineSegments2 } {
  const group = root.getObjectByName(`fade-${which}-rings`) as Group | undefined
  if (!group) throw new Error(`no fade-${which}-rings`)
  const lines = lineObjects(group)
  expect(lines).toHaveLength(1)
  return { group, lines: lines[0] as LineSegments2 }
}

describe('the rings on audio being placed (owner, 2026-12-10)', () => {
  it('are three rings to a sphere, on the axes, and none faces the camera', async () => {
    const root = await placing({ fade: 3, fadeEnd: 7 })
    const scene = root.state().scene
    // Two spheres, one line object each: no fourth, camera-facing ring anywhere.
    expect(lineObjects(scene)).toHaveLength(2)
    expect(ringSegments().length).toBe(3 * RING_SEGMENTS * 6)
    for (const which of ['start', 'end'] as const) {
      const { lines } = sphere(scene, which)
      const data = (lines.geometry.getAttribute('instanceStart') as unknown as { data: { array: Float32Array } }).data.array
      // Three rings of RING_SEGMENTS segments, each segment two points of three numbers.
      expect(data.length).toBe(3 * RING_SEGMENTS * 6)
      // Ring by ring, every point lies in one axis plane: z = 0, then y = 0, then x = 0.
      for (const [ring, flat] of [[0, 2], [1, 1], [2, 0]] as const) {
        const from = ring * RING_SEGMENTS * 6
        for (let i = from; i < from + RING_SEGMENTS * 6; i += 3) expect(Math.abs(data[i + flat])).toBeLessThan(1e-6)
      }
    }
    // The camera turned and moved: nothing in either sphere turns with it.
    const before = lineObjects(scene).map((o) => { o.updateWorldMatrix(true, false); return o.matrixWorld.clone() })
    const cam = root.state().camera
    cam.position.set(-12, 9, 4)
    cam.quaternion.copy(new Quaternion().setFromAxisAngle(new Vector3(1, 1, 0).normalize(), 1.1))
    await root.frame()
    await root.frame()
    const after = lineObjects(scene).map((o) => { o.updateWorldMatrix(true, false); return o.matrixWorld })
    after.forEach((m, i) => expect(m.equals(before[i])).toBe(true))
  })

  it('draws FADE START blue and FADE END red, the house colours, the red a touch fainter', async () => {
    const root = await placing({ fade: 3, fadeEnd: 4 })
    const scene = root.state().scene
    const material = (which: 'start' | 'end'): LineMaterial => sphere(scene, which).lines.material as LineMaterial
    expect(`#${material('start').color.getHexString()}`).toBe(`#${new Color(FADE_START).getHexString()}`)
    expect(`#${material('end').color.getHexString()}`).toBe(`#${new Color(FADE_END).getHexString()}`)
    // One gibson apart, still two colours; the red a line over bright blocks and not a glow.
    expect(material('start').color.equals(material('end').color)).toBe(false)
    expect(material('start').opacity).toBe(GHOST_OPACITY.start)
    expect(material('end').opacity).toBe(GHOST_OPACITY.end)
    expect(material('end').opacity).toBeLessThan(material('start').opacity)
  })

  it('stand down zoomed so far out that they would be under two pixels across, and come back nearer', async () => {
    const root = await placing({ fade: 3, fadeEnd: 7 })
    const scene = root.state().scene
    const cam = root.state().camera
    const s = sphere(scene, 'start').group, e = sphere(scene, 'end').group
    expect([s.visible, e.visible]).toEqual([true, true])
    expect(ringsAcrossPx(e, cam, 800)).toBeGreaterThan(MIN_RING_PX)
    // A hundred thousand units off, a 7-unit sphere is a fraction of a pixel on the 800-pixel canvas.
    cam.position.set(LANDING[0], LANDING[1], LANDING[2] + 100_000)
    await root.frame()
    expect(ringsAcrossPx(e, cam, 800)).toBeLessThan(MIN_RING_PX)
    expect([s.visible, e.visible]).toEqual([false, false])
    // Between: FADE END (7) still over the line while FADE START (3) is under it.
    cam.position.set(LANDING[0], LANDING[1], LANDING[2] + 3000)
    await root.frame()
    expect(ringsAcrossPx(e, cam, 800)).toBeGreaterThan(MIN_RING_PX)
    expect([s.visible, e.visible]).toEqual([false, true])
    cam.position.set(0, 0, 10)
    await root.frame()
    expect([s.visible, e.visible]).toEqual([true, true])
  })
})
