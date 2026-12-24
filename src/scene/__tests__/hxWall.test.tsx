/**
 * hxWall.test.tsx - the hX boundaries in first person (lib/hxWall.ts the
 * numbers, scene/HxWall.tsx the drawing; owner, 2026-12-06: "show an hX wall
 * whenever it's above h12 in first person ... the color should reflect what
 * it's hX box color would be, and the wall should be clearly labeled with its
 * height value ... under a new setting, "hX boundaries", on by default"):
 * on by default and off hides it; only for a 2^X line with X above 12, and
 * only in first person or your own VIEW, where you stand; the hX box's colour; its height on it; one mesh made
 * once, one draw, a frame writing uniforms only.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
// A storage of its own (node has none), so the stored setting is read as a device's would be.
const stored = new Map<string, string>()
;(globalThis as { localStorage?: unknown }).localStorage ??= { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => { stored.set(k, String(v)) }, removeItem: (k: string) => { stored.delete(k) } }
;(globalThis as { matchMedia?: unknown }).matchMedia ??= (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} })

import { Profiler, createElement } from 'react'
import { Quaternion, Vector3 as V3c } from 'three'
import type { BufferGeometry, Color, Mesh, ShaderMaterial, Vector3 } from 'three'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { HxWall } from '../HxWall'
import { HX_FAR, HX_MIN, HX_NEAR, LABEL_CLEAR_ANGLE, LABEL_FADE_TO, aimOnPlane, labelAngle, labelFade, hxColour, hxLabel, hxStrength, labelOffReticle, lineHeight, makeHxFaces, nearHxFaces } from '../../lib/hxWall'
import { LABEL_BOX } from '../HxWall'
import { boundaryColor, latticeShade } from '../../lib/palette'
import { DEFAULT_LAYERS, loadLayers, useLayers } from '../../store/useLayers'
import { useCyberspace } from '../../store/useCyberspace'
import { viewAxes, type Position } from '../../lib/space'

const B = 1n << 40n
const at = (x: bigint, y: bigint, z: bigint): Position => ({ x, y, z })
/** A gibson on no line above h12 on any axis: 2^40 plus half of 2^13 on each. */
const MIDDLE = at(B + 4096n, B + 4096n, B + 4096n)

describe('the hX wall\'s numbers', () => {
  it('a line\'s height is how many times 2 divides it; none at the edge of cyberspace', () => {
    expect(lineHeight(1n << 17n)).toBe(17)
    expect(lineHeight(3n << 17n)).toBe(17)
    expect(lineHeight(5n << 13n)).toBe(13)
    expect(lineHeight(0n)).toBe(0)
    expect(lineHeight(1n << 85n)).toBe(0)
    expect(lineHeight(1n << 84n)).toBe(84)
  })

  it('nothing at HX_FAR steps or more, clear at HX_NEAR, rising smoothly between', () => {
    expect(hxStrength(HX_FAR)).toBe(0)
    expect(hxStrength(HX_FAR + 5)).toBe(0)
    expect(hxStrength(HX_NEAR)).toBe(1)
    expect(hxStrength(1)).toBe(1)
    const a = hxStrength(5), b = hxStrength(9)
    expect(a).toBeGreaterThan(b)
    expect(b).toBeGreaterThan(0)
  })

  it('only above h12: an h12 line or lower shows nothing, an h13 line does', () => {
    const f = makeHxFaces()
    // One step below an odd multiple of 2^12 on x: an h12 line, the h13 lines are 4096 away.
    expect(nearHxFaces(at((3n << 12n) - 1n, B + 4096n, B + 4096n), f)).toBe(0)
    expect(nearHxFaces(at((5n << 11n), B + 4096n, B + 4096n), f)).toBe(0)
    // One step below an odd multiple of 2^13: h13.
    expect(nearHxFaces(at((3n << 13n) - 1n, B + 4096n, B + 4096n), f)).toBe(1)
    expect(f[0]).toMatchObject({ axis: 0, side: 1, line: 3n << 13n, height: HX_MIN, steps: 1, strength: 1 })
  })

  it('on the far side of a line too, and on each axis: up to three where lines meet', () => {
    const f = makeHxFaces()
    // Standing on the first gibson past the 2^17 line on y: the line is below you, one step away.
    expect(nearHxFaces(at(B + 4096n, 1n << 17n, B + 4096n), f)).toBe(1)
    expect(f[1]).toMatchObject({ side: -1, line: 1n << 17n, height: 17, steps: 1 })
    expect(nearHxFaces(at((1n << 20n) - 1n, 1n << 17n, (7n << 15n) + 2n), f)).toBe(3)
    expect(f.map((x) => x.height)).toEqual([20, 17, 15])
    expect(f[2].steps).toBe(3)
  })

  it('the hX box\'s colour: the Legend\'s swatch and the outermost box of the hX boxes', () => {
    for (const h of [13, 17, 24, 40, 84]) {
      expect(hxColour(h)).toBe(`#${boundaryColor(h).getHexString()}`)
      expect(hxColour(h)).toBe(latticeShade(h, 2))
    }
    expect(hxColour(13)).not.toBe(hxColour(17))
  })

  it('the label is the height', () => {
    expect(hxLabel(17)).toBe('h17')
    expect(hxLabel(13)).toBe('h13')
  })
})

describe('no label near the reticle', () => {
  // The wall x = 6 in its frame, seen from the origin; along it z (u) and y (v), as FACE_AXES has a wall across x.
  const eye = [0, 0, 0] as const
  const box = LABEL_BOX
  const shown = (look: readonly [number, number, number], centre: [number, number]): boolean => {
    const aim = aimOnPlane(eye, look, 0, 6, 2, 1, [0, 0])
    return labelOffReticle(eye, look, 0, 6, 2, 1, centre, box, aim)
  }

  it('the aim point is where the line of sight meets the wall, or the wall\'s part nearest it when looking away', () => {
    expect(aimOnPlane(eye, [1, 0, 0], 0, 6, 2, 1, [0, 0])).toEqual([0, 0])
    const s = aimOnPlane(eye, [1, 0, 0.8], 0, 6, 2, 1, [0, 0])
    expect(s[0]).toBeCloseTo(4.8)
    expect(s[1]).toBeCloseTo(0)
    // Looking away, the part of the wall straight on along the look: far along +z.
    expect(aimOnPlane(eye, [-1, 0, 0.5], 0, 6, 2, 1, [0, 0])[0]).toBeGreaterThan(100)
  })

  it('straight on: a label over the reticle is hidden, its edge near it too; one well clear shows', () => {
    expect(shown([1, 0, 0], [0, 0])).toBe(false)
    // Its near end a gibson right of where you look: within the clear angle at 6 steps.
    expect(shown([1, 0, 0], [1 + box[0] / 2, 0])).toBe(false)
    // A row up and well along: clear.
    expect(shown([1, 0, 0], [box[0] / 2 + 2, 2.6])).toBe(true)
  })

  it('at a slant: the label where the line of sight meets the wall is hidden, though far from the wall\'s nearest point', () => {
    const look = [1, -0.1, 0.8] as const
    const aim = aimOnPlane(eye, look, 0, 6, 2, 1, [0, 0])
    expect(shown(look, [aim[0], aim[1]])).toBe(false)
    expect(shown(look, [aim[0] + box[0] / 2 + 0.4, aim[1]])).toBe(false)
    // Every label whose box comes within the clear angle is hidden; one far along the wall is shown.
    expect(shown(look, [aim[0] + box[0] / 2 + 8, aim[1]])).toBe(true)
    expect(LABEL_CLEAR_ANGLE).toBeGreaterThan(0.17)
  })

  it('a label at the edge eases in and out as a whole: nothing inside the clear angle, all past the fade, smooth between', () => {
    expect(labelFade(0)).toBe(0)
    expect(labelFade(LABEL_CLEAR_ANGLE)).toBe(0)
    expect(labelFade(LABEL_FADE_TO)).toBe(1)
    const mid = labelFade((LABEL_CLEAR_ANGLE + LABEL_FADE_TO) / 2)
    expect(mid).toBeGreaterThan(0.3)
    expect(mid).toBeLessThan(0.7)
    // A tiny wobble of the look at the edge moves the label's alpha a tiny amount, never from 0 to 1.
    const a = labelFade(0.23), b = labelFade(0.2305)
    expect(Math.abs(a - b)).toBeLessThan(0.05)
  })

  it('nearly edge on and close to the wall, no part of a label comes near the reticle', () => {
    // The eye 1.5 gibsons from the wall, looking along it at 8 degrees.
    const near = [4.5, 0, 0] as const
    const look = [Math.sin(0.14), 0, Math.cos(0.14)] as const
    const aim = aimOnPlane(near, look, 0, 6, 2, 1, [0, 0])
    for (let cu = -20; cu <= 40; cu += 0.5) {
      for (const cv of [-2.6, 0, 2.6]) {
        const ang = labelAngle(near, look, 0, 6, 2, 1, [cu, cv], box, aim)
        if (labelFade(ang) > 0) {
          // Every sampled point of a shown label is clear of the line of sight.
          for (let k = -10; k <= 10; k++) {
            const pu = cu + (k / 20) * box[0]
            const d = [6 - near[0], cv - near[1], pu - near[2]]
            const cos = (d[0] * look[0] + d[1] * look[1] + d[2] * look[2]) / Math.hypot(d[0], d[1], d[2])
            expect(Math.acos(Math.min(1, cos))).toBeGreaterThan(LABEL_CLEAR_ANGLE - 0.02)
          }
        }
      }
    }
  })
})

describe('the hX boundaries setting', () => {
  it('on by default, and on with nothing stored or an older blob without it', () => {
    expect(DEFAULT_LAYERS.hxWalls).toBe(true)
    localStorage.removeItem('onosendai:layers')
    expect(loadLayers().hxWalls).toBe(true)
    localStorage.setItem('onosendai:layers', JSON.stringify({ dots: true, boxes: true }))
    expect(loadLayers().hxWalls).toBe(true)
    localStorage.setItem('onosendai:layers', JSON.stringify({ hxWalls: false }))
    expect(loadLayers().hxWalls).toBe(false)
    localStorage.removeItem('onosendai:layers')
  })
})

describe('the hX wall in the scene', () => {
  const axes = viewAxes(new Quaternion())
  let root: R3fRoot
  const wall = (): Mesh => root.state().scene.getObjectByName('hx-boundary-wall') as Mesh
  const u = (): ShaderMaterial['uniforms'] => (wall().material as ShaderMaterial).uniforms
  const strengths = (): number[] => [...(u().uStrength.value as number[])]
  const stand = async (p: Position, walking = true): Promise<void> => { useCyberspace.setState({ walking, position: p, cursor: p }); await root.frame() }

  beforeEach(async () => {
    useLayers.setState({ hxWalls: true })
    useCyberspace.setState({ walking: true, position: MIDDLE, cursor: MIDDLE, anchor: MIDDLE })
    root = await r3fRoot()
    await root.render(createElement(HxWall, { axes }))
  })
  afterEach(async () => {
    await root?.unmount()
    useLayers.setState({ hxWalls: true })
    useCyberspace.setState({ walking: false, focus: null, spectate: null })
  })

  it('hidden far from any line above h12; one step from the 2^17 line it shows that line, clear, on its plane', async () => {
    await root.frame()
    expect(wall().visible).toBe(false)
    const p = at((1n << 17n) - 1n, B + 4096n, B + 4096n)
    await stand(p)
    expect(wall().visible).toBe(true)
    expect(strengths()).toEqual([1, 0, 0])
    // A jump that far moves the frame's origin to you: the line is one gibson past your gibson, the patch round its middle.
    const c = (u().uCentre.value as Vector3[])[0]
    expect(c.toArray()).toEqual([1, 0.5, 0.5])
  })

  it('in the colour of the h17 box, with 17 to write on it', async () => {
    await stand(at((1n << 17n) - 1n, B + 4096n, B + 4096n))
    expect((u().uHeights.value as number[])[0]).toBe(17)
    expect(`#${(u().uColours.value as Color[])[0].getHexString()}`).toBe(hxColour(17))
    await stand(at((3n << 13n) - 2n, B + 4096n, B + 4096n))
    expect((u().uHeights.value as number[])[0]).toBe(13)
    expect(`#${(u().uColours.value as Color[])[0].getHexString()}`).toBe(hxColour(13))
  })

  it('never by an h12 line or lower', async () => {
    await stand(at((3n << 12n) - 1n, B + 4096n, B + 4096n))
    expect(wall().visible).toBe(false)
    await stand(at((7n << 9n), (5n << 10n) - 1n, B + 4096n))
    expect(wall().visible).toBe(false)
  })

  it('not out of first person with no VIEW of your own', async () => {
    const p = at((1n << 17n) - 1n, B + 4096n, B + 4096n)
    await stand(p, false)
    expect(wall().visible).toBe(false)
    await stand(p, true)
    expect(wall().visible).toBe(true)
  })

  // Owner, 2026-12-24, in a Sailfin: "When I go into View mode and I drag the screen to get the cursor, the H18 boundary
  // in front of me disappears, I think it should stay there." VIEW free of you is no longer first person, and the wall
  // went with it; it stays where you stand, as MAIN drew it, wherever VIEW's cursor and centre go.
  it('stays in your own VIEW where you stand, as MAIN drew it, wherever the view\'s cursor goes', async () => {
    const p = at((1n << 18n) - 2n, B + 4096n, B + 4096n)
    await stand(p)
    expect(wall().visible).toBe(true)
    const shown = { strength: strengths(), centre: (u().uCentre.value as Vector3[])[0].toArray(), height: (u().uHeights.value as number[])[0] }
    const s = useCyberspace.getState()
    const far = at(p.x - 40n, p.y + 25n, p.z + 30n)
    // A drag lets go of you: free VIEW, the walk stopped, the cursor and the view's centre off with the camera.
    useCyberspace.setState({ walking: false, position: p, standing: null, cursor: far, anchor: far, anchorPlane: s.headPlane, exploreIndex: null, spectate: null, focus: { position: far, plane: s.headPlane, label: 'VIEW', drive: true, view: true } })
    for (let i = 0; i < 3; i++) await root.frame()
    expect(wall().visible).toBe(true)
    expect(strengths()).toEqual(shown.strength)
    expect((u().uHeights.value as number[])[0]).toBe(shown.height)
    expect((u().uCentre.value as Vector3[])[0].toArray()).toEqual(shown.centre)
  })

  it('not in a VIEW of somebody else\'s, nor of the other plane', async () => {
    const p = at((1n << 18n) - 2n, B + 4096n, B + 4096n)
    await stand(p)
    const s = useCyberspace.getState()
    const view = { position: p, plane: s.headPlane, label: 'VIEW', drive: true, view: true }
    useCyberspace.setState({ walking: false, position: p, standing: null, cursor: p, anchor: p, anchorPlane: s.headPlane, exploreIndex: null, focus: view, spectate: { pubkey: 'c'.repeat(64) } as never })
    await root.frame()
    expect(wall().visible).toBe(false)
    const other = s.headPlane === 0 ? 1 : 0
    useCyberspace.setState({ spectate: null, anchorPlane: other, focus: { ...view, plane: other } })
    await root.frame()
    expect(wall().visible).toBe(false)
    useCyberspace.setState({ anchorPlane: s.headPlane, focus: view })
    await root.frame()
    expect(wall().visible).toBe(true)
    useCyberspace.setState({ focus: null })
  })

  it('Settings > hX boundaries off hides it, on brings it back', async () => {
    const p = at((1n << 17n) - 1n, B + 4096n, B + 4096n)
    await stand(p)
    expect(wall().visible).toBe(true)
    useLayers.setState({ hxWalls: false })
    await root.frame()
    expect(wall().visible).toBe(false)
    useLayers.setState({ hxWalls: true })
    await root.frame()
    expect(wall().visible).toBe(true)
  })

  it('writes where the line of sight meets the wall, at a slant too', async () => {
    await stand(at((1n << 17n) - 6n, B + 4096n, B + 4096n))
    const m = wall()
    m.updateWorldMatrix(true, false)
    // A point on the wall in its frame (the line is at x 6 from your gibson's low corner), off to the side and up.
    const target = new V3c(6, 2.5, 4.5).applyMatrix4(m.matrixWorld)
    const eyeW = new V3c(0.5, 0.5, 0.5).applyMatrix4(m.matrixWorld)
    const cam = root.state().camera
    cam.position.copy(eyeW)
    cam.lookAt(target)
    cam.updateMatrixWorld()
    await root.frame()
    const aim = (u().uAim.value as Array<{ x: number; y: number }>)[0]
    expect(aim.x).toBeCloseTo(4.5, 3)
    expect(aim.y).toBeCloseTo(2.5, 3)
  })

  it('a landing never re-renders it: it reads where you are in its frame loop, not by subscribing', async () => {
    await root.unmount()
    let commits = 0
    root = await r3fRoot()
    await root.render(createElement(Profiler, { id: 'hx', onRender: () => { commits++ } }, createElement(HxWall, { axes })))
    await root.frame()
    const before = commits
    for (let i = 1n; i <= 5n; i++) await stand(at((1n << 17n) - 6n + i, B + 4096n, B + 4096n))
    expect(wall().visible).toBe(true)
    expect(commits).toBe(before)
  })

  it('one mesh, made once, one draw: the same geometry, material and uniforms every frame', async () => {
    await stand(at((1n << 17n) - 1n, B + 4096n, B + 4096n))
    const m = wall()
    const g = m.geometry as BufferGeometry, mat = m.material as ShaderMaterial, centre = u().uCentre.value, colours = u().uColours.value
    for (const p of [at((1n << 20n) - 1n, 1n << 17n, (7n << 15n) + 2n), MIDDLE, at(B + 1n, B + 4096n, B + 4096n)]) await stand(p)
    expect(wall()).toBe(m)
    expect(wall().geometry).toBe(g)
    expect(wall().material).toBe(mat)
    expect(u().uCentre.value).toBe(centre)
    expect(u().uColours.value).toBe(colours)
    // Three quads in one geometry, drawn in one pass: one draw call.
    expect(g.index!.count).toBe(18)
    expect(mat.forceSinglePass).toBe(true)
    expect(root.state().scene.children.filter((o) => (o as Mesh).isMesh)).toHaveLength(1)
  })
})
