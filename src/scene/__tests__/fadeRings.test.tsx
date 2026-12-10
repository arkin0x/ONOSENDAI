/**
 * fadeRings.test.tsx: hidden audio's rings while it is placed
 * (scene/AudioSphereGhost.tsx; owner, 2026-12-10, item 47): "the fade start
 * and fade end both have an extra ring that appears to just face the camera
 * and it's not the same size as the other rings". Each sphere is three rings
 * on the axes and nothing more, nothing in it turns with the camera, FADE
 * START's are blue and FADE END's red, and each ring's radius, measured off
 * the drawn geometry in the scene and turned back into gibsons (one scene
 * unit is 2^scaleExp gibsons), is the number on its card.
 *
 * AudioSphereGhost runs in a real R3F root (test/r3fRoot.ts); the cards'
 * numbers come from the deploy bar's own steppers in audioFadeEnd.test.tsx,
 * and here from what those cards read (DeployBar fadeCards: placingSpheres
 * where the item would land, rounded to whole gibsons).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { Color, Quaternion, Vector3, type Group, type Object3D } from 'three'
import type { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import type { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import type { AudioItem } from '../../lib/audioItem'
import { placingSpheres } from '../../lib/audioItem'
import { FADE_END, FADE_START } from '../../lib/palette'
import { deployPoint, type Position } from '../../lib/space'
import { buildStepOf } from '../../lib/buildCursor'
import { useCyberspace } from '../../store/useCyberspace'
import { useShards } from '../../store/useShards'
import { AudioSphereGhost, RING_SEGMENTS, ringSegments } from '../AudioSphereGhost'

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
  useCyberspace.setState({ scaleExp: 0 })
})

/** Audio being placed at HEIGHT with these FADE START and FADE END, its ghost drawn and one frame run. */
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

/** The numbers the FADE START and FADE END cards show: placingSpheres where the item lands, in whole gibsons (DeployBar fadeCards). */
function cardValues(): { start: number; end: number } {
  const p = useShards.getState().pending
  if (p?.type !== 'audio') throw new Error('no audio')
  const cs = useCyberspace.getState()
  const step = buildStepOf(cs)
  const height = useShards.getState().deployHeight
  const { inner, outer } = placingSpheres(p.audio, deployPoint(cs.cursor, step, height), height, step)
  return { start: inner < 1 ? 0 : Math.round(inner), end: Math.round(outer) }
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

/** The segments' end points, in the scene, as drawn (each segment's start and end). */
function worldPoints(lines: LineSegments2): Vector3[] {
  lines.updateWorldMatrix(true, false)
  const data = (lines.geometry.getAttribute('instanceStart') as unknown as { data: { array: Float32Array } }).data.array
  const out: Vector3[] = []
  for (let i = 0; i < data.length; i += 3) out.push(new Vector3(data[i], data[i + 1], data[i + 2]).applyMatrix4(lines.matrixWorld))
  return out
}

/**
 * The radius of a sphere's rings in gibsons, measured: every drawn point's
 * distance from the rings' centre in the scene (all of them the same), times
 * 2^scaleExp gibsons a scene unit.
 */
function measuredGibsons(lines: LineSegments2, group: Group): number {
  const centre = group.getWorldPosition(new Vector3())
  const d = worldPoints(lines).map((p) => p.distanceTo(centre))
  const radius = d[0]
  for (const x of d) expect(x).toBeCloseTo(radius, 6)
  return radius * 2 ** useCyberspace.getState().scaleExp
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

  it('draws FADE START blue and FADE END red, the house colours', async () => {
    const root = await placing({ fade: 3, fadeEnd: 4 })
    const scene = root.state().scene
    const colour = (which: 'start' | 'end'): string => `#${(sphere(scene, which).lines.material as LineMaterial).color.getHexString()}`
    expect(colour('start')).toBe(`#${new Color(FADE_START).getHexString()}`)
    expect(colour('end')).toBe(`#${new Color(FADE_END).getHexString()}`)
    // One gibson apart, still two colours.
    expect(colour('start')).not.toBe(colour('end'))
  })

  it('each ring’s radius, measured in the scene, is its card’s number in gibsons, at every zoom', async () => {
    for (const [fade, fadeEnd] of [[3, 7], [5, 6], [1, 14], [8, 9]] as const) {
      const root = await placing({ fade, fadeEnd })
      const scene = root.state().scene
      for (const scaleExp of [0, 1, 3]) {
        useCyberspace.setState({ scaleExp })
        await root.frame()
        const shown = cardValues()
        // The cards show what was set (each inside its range at height 4: caps 13 and 14).
        expect(shown).toEqual({ start: fade, end: fadeEnd })
        const s = sphere(scene, 'start'), e = sphere(scene, 'end')
        expect(measuredGibsons(s.lines, s.group)).toBeCloseTo(shown.start, 6)
        expect(measuredGibsons(e.lines, e.group)).toBeCloseTo(shown.end, 6)
        // Centred where the sound lands.
        expect(s.group.getWorldPosition(new Vector3()).toArray()).toEqual(LANDING)
      }
      await r!.unmount()
      r = null
      useShards.getState().cancelDeploy()
      useCyberspace.setState({ scaleExp: 0 })
    }
  })

  it('an AUTO FADE START, half the way to the nearest wall, is drawn exactly and shown to the nearest whole gibson', async () => {
    const root = await placing({ fadeEnd: 9 })
    const s = sphere(root.state().scene, 'start')
    const p = useShards.getState().pending
    if (p?.type !== 'audio') throw new Error('no audio')
    const cs = useCyberspace.getState()
    const exact = placingSpheres(p.audio, deployPoint(cs.cursor, buildStepOf(cs), HEIGHT), HEIGHT, buildStepOf(cs)).inner
    // The ring is the sphere the ears use; the card rounds it to a whole gibson.
    expect(measuredGibsons(s.lines, s.group)).toBeCloseTo(exact, 6)
    expect(Math.abs(measuredGibsons(s.lines, s.group) - cardValues().start)).toBeLessThanOrEqual(0.5)
  })
})
