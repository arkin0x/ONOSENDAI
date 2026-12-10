/**
 * farLod.test.ts: the size cull's ladder (scene/farCull.ts). Each world shard
 * takes its form by its radius on screen: FULL, LITE (no vertex dots), BOX (one
 * instance of one instanced draw) and the dot, each line with a gap between
 * going down and coming back (owner, 2026-11-30: "at any zoom below that to
 * 2^7 has a noticeable slowdown when the block 101 city is in the viewport").
 */
import { afterEach, describe, expect, it } from 'vitest'
import { BoxGeometry, type BufferAttribute, type BufferGeometry, Group, Mesh, type Object3D, Points, Scene, type Material } from 'three'
import { newShard, type ShardModel } from 'sno-core/shards'
import { withGlow } from 'sno-core/glow'
import { projScaleOf } from '../../lib/markerSize'
import { setGuideBags } from '../../tutorial/guideBags'
import { FOV } from '../camera'
import {
  BOX_BELOW_PX, BOX_FADE_MS, BOX_FADE_STEPS, BOX_SHOW_PX, FarCull, HIDE_BELOW_PX, LITE_BELOW_PX, LITE_SHOW_PX, SHOW_ABOVE_PX,
  TIER_BOX, TIER_DOT, TIER_FULL, TIER_LITE, boxableShard, farCullEntry, lodSleeps, nextTier, setForm, setShard, shardFaceColour, type FarCullEntry, type Tier,
} from '../farCull'
import { BOX_FADE_LINE, boxBuffers, boxMaterial, writeBoxes } from '../FarShardDots'
import { farCullUnits } from '../WorldShards'

const PROJ = projScaleOf(1000, FOV)
const T0 = 100_000

/** A solid box `extent` units each way, in one colour. */
function cube(name: string, extent = 4, c: [number, number, number] = [1, 0.5, 0], over: Partial<ShardModel> = {}): ShardModel {
  const vertices: ShardModel['vertices'] = []
  for (const x of [-extent, extent]) for (const y of [-extent, extent]) for (const z of [-extent, extent]) vertices.push({ p: [x, y, z], c })
  const faces: [number, number, number][] = [[0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3], [0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6]]
  return { ...newShard(name), unit: 0, extent, mode: 'solid', vertices, faces, ...over }
}

/** A shard drawn as ShardMesh draws one: its faces, and its vertex dots tagged as detail, under its positioned group and the group the cull hides. */
function placed(cull: FarCull, scene: Scene, shard: ShardModel, centre: [number, number, number] = [0, 0, 0], scale = 1): FarCullEntry & { dots: Points } {
  const e = farCullEntry(shard.id)
  e.scale = scale
  setShard(e, shard, farCullUnits(shard))
  setForm(e, 'pose', 'clip')
  const at = new Group()
  at.position.set(...centre)
  const group = new Group()
  const drawn = new Group()
  const inner = new Group()
  inner.scale.setScalar(scale)
  const g = new BoxGeometry(2 * shard.extent, 2 * shard.extent, 2 * shard.extent)
  const dots = new Points(g)
  dots.userData.lodDetail = true
  inner.add(new Mesh(g), dots)
  drawn.add(inner)
  group.add(drawn)
  at.add(group)
  scene.add(at)
  e.at = at
  e.group = group
  e.drawn = drawn
  cull.add(e)
  return Object.assign(e, { dots })
}

/** The camera on the z axis, `d` from the origin. */
const theEye = { x: 0, y: 0, z: 0 }
const eye = (d: number) => { theEye.z = d; return theEye }
/** The distance at which `e` spans `px` pixels of radius. */
const at = (e: FarCullEntry, px: number) => (Math.max(e.ownUnits, e.measuredUnits) * e.scale * PROJ) / px

/** Draw calls a renderer would issue for `root`. */
function drawCalls(root: Object3D): number {
  let n = 0
  root.traverseVisible((o) => {
    const drawable = (o as { isMesh?: boolean }).isMesh || (o as { isPoints?: boolean }).isPoints || (o as { isLine?: boolean }).isLine
    if (!drawable) return
    const mat = (o as { material?: Material }).material
    if (mat && mat.visible === false) return
    const geo = (o as { geometry?: BufferGeometry }).geometry
    if (geo && geo.drawRange.count === 0) return
    const inst = o as unknown as { isInstancedMesh?: boolean; count?: number }
    if (inst.isInstancedMesh && inst.count === 0) return
    n++
  })
  return n
}

afterEach(() => setGuideBags(null))

describe('the ladder, by radius on screen', () => {
  it('the lines go down in order, each with a gap to come back across', () => {
    expect(HIDE_BELOW_PX).toBeLessThan(SHOW_ABOVE_PX)
    expect(SHOW_ABOVE_PX).toBeLessThan(BOX_BELOW_PX)
    expect(BOX_BELOW_PX).toBeLessThan(BOX_SHOW_PX)
    expect(BOX_SHOW_PX).toBeLessThan(LITE_BELOW_PX)
    expect(LITE_BELOW_PX).toBeLessThan(LITE_SHOW_PX)
  })

  it('full when large, lite when medium, a box when small, a dot when tiny', () => {
    expect(nextTier(TIER_FULL, 200, true)).toBe(TIER_FULL)
    expect(nextTier(TIER_FULL, 20, true)).toBe(TIER_LITE)
    expect(nextTier(TIER_FULL, 5, true)).toBe(TIER_BOX)
    expect(nextTier(TIER_FULL, 0.5, true)).toBe(TIER_DOT)
  })

  it('a shard that cannot be a box goes from lite to the dot', () => {
    expect(nextTier(TIER_FULL, 5, false)).toBe(TIER_LITE)
    expect(nextTier(TIER_LITE, 1.5, false)).toBe(TIER_LITE)
    expect(nextTier(TIER_LITE, 0.5, false)).toBe(TIER_DOT)
    expect(nextTier(TIER_DOT, 3, false)).toBe(TIER_LITE)
  })

  it('every line has hysteresis: inside a gap, a shard keeps the form it had', () => {
    const gaps: Array<[Tier, Tier, number]> = [
      [TIER_FULL, TIER_LITE, (LITE_BELOW_PX + LITE_SHOW_PX) / 2],
      [TIER_LITE, TIER_BOX, (BOX_BELOW_PX + BOX_SHOW_PX) / 2],
      [TIER_BOX, TIER_DOT, (HIDE_BELOW_PX + SHOW_ABOVE_PX) / 2],
    ]
    for (const [near, far, px] of gaps) {
      expect(nextTier(near, px, true)).toBe(near)
      expect(nextTier(far, px, true)).toBe(far)
    }
  })

  it('a camera easing back and forth across each line never flickers', () => {
    const cull = new FarCull()
    const e = placed(cull, new Scene(), cube('a'))
    const seen: Tier[] = []
    let now = T0
    const step = (px: number) => { now += 16; cull.frame(eye(at(e, px)), PROJ, now); seen.push(e.tier) }
    // Down, wobbling inside each gap, then up the same way.
    for (const px of [40, 30, 23, 26, 30, 23, 12, 10, 7, 9, 10.5, 7, 3, 1.5, 0.9, 1.5, 1.9, 0.9]) step(px)
    expect(seen).toEqual([0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3])
    seen.length = 0
    for (const px of [1.9, 2.1, 1.5, 9, 10.9, 11.1, 9, 24, 31, 32.1, 25]) step(px)
    expect(seen).toEqual([3, 2, 2, 2, 2, 1, 1, 1, 1, 0, 0])
  })

  it('the eye inside a shard keeps it full, whatever its size on screen', () => {
    const cull = new FarCull()
    const e = placed(cull, new Scene(), cube('room', 64), [0, 0, 0], 1 / 1024)
    cull.frame(eye(0.05), 0.001, T0)
    expect(e.tier).toBe(TIER_FULL)
  })
})

describe('what each form draws', () => {
  it('lite: the faces stay, the vertex dots go; full again, they come back', () => {
    const cull = new FarCull()
    const scene = new Scene()
    const e = placed(cull, scene, cube('a'))
    cull.frame(eye(at(e, 100)), PROJ, T0)
    expect(drawCalls(scene)).toBe(2)
    cull.frame(eye(at(e, 20)), PROJ, T0 + 16)
    expect(e.tier).toBe(TIER_LITE)
    expect(e.dots.visible).toBe(false)
    expect(e.group!.visible).toBe(true)
    expect(drawCalls(scene)).toBe(1)
    cull.frame(eye(at(e, 40)), PROJ, T0 + 32)
    expect(e.dots.visible).toBe(true)
    expect(drawCalls(scene)).toBe(2)
  })

  it('box: drawn as its drawn box, about its centre, in its faces\' colour', () => {
    const cull = new FarCull()
    const scene = new Scene()
    // A slab off its centre: 8 wide, 2 tall, 4 deep, at +3 on x, at a scale of 1/2.
    const slab = cube('slab', 4, [0.2, 0.4, 0.6])
    const e = placed(cull, scene, slab, [10, 0, 0], 0.5)
    const inner = e.drawn!.children[0]
    inner.children.forEach((c) => { c.scale.set(1, 0.25, 0.5); c.position.set(6, 0, 0) })
    cull.frame(eye(1e6), PROJ, T0)
    expect(e.boxMeasured).toBe(true)
    // In model units about its centre: x 2..10, y -1..1, z -2..2.
    expect([e.bx0, e.bx1, e.by0, e.by1, e.bz0, e.bz1].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([2, 10, -1, 1, -2, 2])
    expect([e.fr, e.fg, e.fb].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0.2, 0.4, 0.6])
    for (let f = 0; f < 4; f++) cull.frame(eye(at(e, 5)), PROJ, T0 + 100 * (f + 1))
    expect(e.tier).toBe(TIER_BOX)
    const buf = writeBoxes(cull, boxBuffers(4, boxMaterial()), true)
    expect(buf.mesh.count).toBe(1)
    // Scale (8, 2, 4) × 1/2, at the centre 10 + 6 × 1/2.
    const m = Array.from(buf.matrices.slice(0, 16))
    expect([m[0], m[5], m[10], m[12], m[13], m[14], m[15]]).toEqual([4, 1, 2, 13, 0, 0, 1])
    expect(Array.from(buf.colors.slice(0, 3)).map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0.2, 0.4, 0.6])
  })

  it('the box\'s colour is its faces\' weighted by their area, not the mean of its corners', () => {
    // Two triangles: a large red one and a tiny blue one, with face colours.
    const s: ShardModel = {
      ...newShard('two'), unit: 0, extent: 10, mode: 'solid',
      vertices: [{ p: [0, 0, 0], c: [0, 0, 0] }, { p: [10, 0, 0], c: [0, 0, 0] }, { p: [0, 10, 0], c: [0, 0, 0] }, { p: [0, 0, 1], c: [0, 0, 0] }, { p: [1, 0, 1], c: [0, 0, 0] }, { p: [0, 1, 1], c: [0, 0, 0] }],
      faces: [[0, 1, 2], [3, 4, 5]],
      facecolors: [[1, 0, 0], [0, 0, 1]],
    }
    const [r, , b] = shardFaceColour(s)
    expect(r).toBeCloseTo(100 / 101, 6)
    expect(b).toBeCloseTo(1 / 101, 6)
  })

  it('only a solid, opaque, still shard with no placed objects and no glow can be a box', () => {
    expect(boxableShard(cube('solid'))).toBe(true)
    expect(boxableShard(cube('points', 4, [1, 1, 1], { mode: 'points' }))).toBe(false)
    expect(boxableShard(cube('lines', 4, [1, 1, 1], { mode: 'lines' }))).toBe(false)
    expect(boxableShard(cube('water', 4, [1, 1, 1], { opacity: 30 }))).toBe(false)
    // A glow is drawn only on POINTS (DECK-0003 §1.16), which is never a box.
    expect(boxableShard(withGlow(cube('glow', 4, [1, 1, 1], { mode: 'points' }), { style: 'light', radius: 120, strength: 50 }))).toBe(false)
    expect(boxableShard({ ...cube('arch'), parts: [{ ref: 0, at: [0, 0, 0] }] } as unknown as ShardModel)).toBe(false)
    // A portal surface draws the far end through its faces (DECK-0003 §1.19): never a box, flagged at the top or in `extra`.
    expect(boxableShard(cube('window', 4, [1, 1, 1], { extra: { portal: true } } as Partial<ShardModel>))).toBe(false)
    expect(boxableShard({ ...cube('window2'), portal: true } as unknown as ShardModel)).toBe(false)
    expect(boxableShard(cube('notportal', 4, [1, 1, 1], { extra: { portal: 'yes' } } as Partial<ShardModel>))).toBe(true)
    expect(boxableShard(cube('spin', 4, [1, 1, 1], { extra: { anim: [['turn', 'y', 1, 20, 0]] } } as Partial<ShardModel>))).toBe(false)
  })

  it('a shard that cannot be a box stays lite down to the dot', () => {
    const cull = new FarCull()
    const scene = new Scene()
    const e = placed(cull, scene, cube('p', 4, [1, 1, 1], { mode: 'points' }))
    cull.frame(eye(at(e, 5)), PROJ, T0)
    expect(e.tier).toBe(TIER_LITE)
    expect(e.boxed).toBe(false)
    expect(cull.boxCount).toBe(0)
  })

  it('a boxable shard not yet measured for its box waits as lite, and is boxed once measured', () => {
    const cull = new FarCull()
    const scene = new Scene()
    const e = placed(cull, scene, cube('a'))
    const drawn = e.drawn
    e.drawn = null
    cull.frame(eye(at(e, 5)), PROJ, T0)
    expect(e.tier).toBe(TIER_LITE)
    e.drawn = drawn
    cull.frame(eye(at(e, 5)), PROJ, T0 + 16)
    expect(e.tier).toBe(TIER_BOX)
  })

  it('a new pose measures its box again, keeping the box it has meanwhile', () => {
    const cull = new FarCull()
    const scene = new Scene()
    const e = placed(cull, scene, cube('a'))
    for (let f = 0; f < 4; f++) cull.frame(eye(at(e, 5)), PROJ, T0 + 100 * f)
    expect(e.tier).toBe(TIER_BOX)
    const drawn = e.drawn
    e.drawn = null
    setForm(e, 'turned', 'clip')
    expect(e.boxMeasured).toBe(false)
    cull.frame(eye(at(e, 5)), PROJ, T0 + 500)
    expect(e.tier).toBe(TIER_BOX)
    e.drawn = drawn
    cull.frame(eye(at(e, 5)), PROJ, T0 + 516)
    expect(e.boxMeasured).toBe(true)
  })
})

describe('the cross-fade', () => {
  const steps = (ms: number) => Math.round((ms * BOX_FADE_STEPS) / BOX_FADE_MS)

  it('lite to box: the box fades in over the shard, and the shard goes when the box is whole', () => {
    const cull = new FarCull()
    const scene = new Scene()
    const e = placed(cull, scene, cube('a'))
    cull.frame(eye(at(e, 20)), PROJ, T0)
    expect(e.tier).toBe(TIER_LITE)
    cull.frame(eye(at(e, 5)), PROJ, T0 + 16)
    expect(e.tier).toBe(TIER_BOX)
    expect(e.boxed).toBe(true)
    expect(e.fade).toBe(steps(16))
    expect(e.group!.visible).toBe(true)
    cull.frame(eye(at(e, 5)), PROJ, T0 + 16 + BOX_FADE_MS)
    expect(e.fade).toBe(BOX_FADE_STEPS)
    expect(e.hidden).toBe(true)
    expect(e.group!.visible).toBe(false)
  })

  it('box to lite: the shard is back at once, and the box fades away round it', () => {
    const cull = new FarCull()
    const scene = new Scene()
    const e = placed(cull, scene, cube('a'))
    for (let f = 0; f < 4; f++) cull.frame(eye(at(e, 5)), PROJ, T0 + 100 * f)
    expect(e.hidden).toBe(true)
    cull.frame(eye(at(e, 20)), PROJ, T0 + 400)
    expect(e.tier).toBe(TIER_LITE)
    expect(e.group!.visible).toBe(true)
    expect(e.boxed).toBe(true)
    expect(e.fade).toBe(BOX_FADE_STEPS - steps(100))
    cull.frame(eye(at(e, 20)), PROJ, T0 + 400 + BOX_FADE_MS)
    expect(e.fade).toBe(0)
    expect(e.boxed).toBe(false)
    expect(cull.boxCount).toBe(0)
  })

  it('from the dot the box is whole at once, and to the dot it goes at once', () => {
    const cull = new FarCull()
    const scene = new Scene()
    const e = placed(cull, scene, cube('a'))
    cull.frame(eye(at(e, 0.5)), PROJ, T0)
    expect(e.tier).toBe(TIER_DOT)
    cull.frame(eye(at(e, 5)), PROJ, T0 + 16)
    expect(e.tier).toBe(TIER_BOX)
    expect(e.fade).toBe(BOX_FADE_STEPS)
    expect(e.group!.visible).toBe(false)
    cull.frame(eye(at(e, 0.5)), PROJ, T0 + 32)
    expect(e.tier).toBe(TIER_DOT)
    expect(e.boxed).toBe(false)
    expect(e.dotted).toBe(true)
  })

  it('the boxes\' shader dithers on each box\'s share, and the share is written to the buffer', () => {
    const m = boxMaterial()
    const shader = { vertexShader: '#include <common>\n#include <project_vertex>', fragmentShader: '#include <common>\n#include <clipping_planes_fragment>\n#include <opaque_fragment>', uniforms: {} }
    m.onBeforeCompile(shader as never, undefined as never)
    expect(shader.vertexShader).toContain('attribute float aFade;')
    expect(shader.fragmentShader).toContain(BOX_FADE_LINE)
    expect(shader.fragmentShader).toContain('headlamp')
    const cull = new FarCull()
    const e = placed(cull, new Scene(), cube('a'))
    cull.frame(eye(at(e, 20)), PROJ, T0)
    cull.frame(eye(at(e, 5)), PROJ, T0 + 80)
    const buf = writeBoxes(cull, boxBuffers(4, m), true)
    expect(buf.fades[0]).toBeCloseTo(steps(80) / BOX_FADE_STEPS, 6)
  })
})

describe('instancing', () => {
  /** A town of `n` boxable shards in a row at `px` pixels of radius each, settled. */
  function town(n: number, px: number): { cull: FarCull; scene: Scene; list: Array<FarCullEntry & { dots: Points }> } {
    const cull = new FarCull()
    const scene = new Scene()
    const list = Array.from({ length: n }, (_, i) => placed(cull, scene, cube(`t${i}`), [0, 0, 0]))
    // Enough frames for every box to be measured (BOX_MEASURE_PER_FRAME a frame) and faded in whole.
    for (let f = 0; f < Math.ceil(n / 16) + 3; f++) cull.frame(eye(at(list[0], px)), PROJ, T0 + 200 * f)
    return { cull, scene, list }
  }

  it('200 boxed shards: one instanced draw, whatever their number', () => {
    const { cull, scene } = town(200, 5)
    expect(cull.boxCount).toBe(200)
    const buf = writeBoxes(cull, boxBuffers(64, boxMaterial()), true)
    expect(buf.capacity).toBe(256)
    expect(buf.mesh.count).toBe(200)
    scene.add(buf.mesh)
    // Every shard's own draws gone: the one instanced mesh is all.
    expect(drawCalls(scene)).toBe(1)
  })

  it('200 lite shards: one draw each, half of full (the dots gone)', () => {
    const full = town(200, 100)
    expect(drawCalls(full.scene)).toBe(400)
    const lite = town(200, 20)
    expect(drawCalls(lite.scene)).toBe(200)
  })

  it('nothing is boxed past the reach (its positioned group not drawn)', () => {
    const { cull, list } = town(3, 5)
    list[1].at!.visible = false
    cull.frame(eye(at(list[0], 5)), PROJ, T0 + 1000)
    expect(cull.boxCount).toBe(2)
  })

  it('a shard taken down while boxed takes its box, and going away shows everything again', () => {
    const { cull, list } = town(3, 5)
    cull.remove(list[0])
    expect(list[0].group!.visible).toBe(true)
    expect(list[0].dots.visible).toBe(true)
    cull.frame(eye(at(list[1], 5)), PROJ, T0 + 1000)
    expect(cull.boxCount).toBe(2)
    cull.restore()
    expect(cull.boxCount).toBe(0)
    for (const e of list) { expect(e.group!.visible).toBe(true); expect(e.dots.visible).toBe(true); expect(e.tier).toBe(TIER_FULL) }
  })

  it('boxes are uploaded only when something in them changed', () => {
    const { cull } = town(10, 5)
    let buf = writeBoxes(cull, boxBuffers(16, boxMaterial()), true)
    const v = () => [buf.mesh.instanceMatrix.version, buf.mesh.instanceColor!.version, (buf.mesh.geometry.getAttribute('aFade') as BufferAttribute).version]
    const before = v()
    cull.frame(eye(at(cull.entries[0], 5)), PROJ, T0 + 1000)
    buf = writeBoxes(cull, buf, cull.boxesChanged)
    expect(v()).toEqual(before)
    cull.entries[3].at!.position.x += 1
    cull.frame(eye(at(cull.entries[0], 5)), PROJ, T0 + 1016)
    buf = writeBoxes(cull, buf, cull.boxesChanged)
    expect(v()).toEqual([before[0] + 1, before[1], before[2]])
  })
})

describe('per-frame work below full', () => {
  it('sleeps: the dots\' sizing at lite and below, and everything at the box and the dot', () => {
    const cull = new FarCull()
    const e = placed(cull, new Scene(), cube('a'))
    cull.frame(eye(at(e, 100)), PROJ, T0)
    expect(lodSleeps(e, true)).toBe(false)
    expect(lodSleeps(e, false)).toBe(false)
    cull.frame(eye(at(e, 20)), PROJ, T0 + 16)
    expect(lodSleeps(e, true)).toBe(true)
    expect(lodSleeps(e, false)).toBe(false)
    cull.frame(eye(at(e, 0.5)), PROJ, T0 + 32)
    expect(lodSleeps(e, false)).toBe(true)
    // Outside the world's shards there is no entry, and nothing sleeps.
    expect(lodSleeps(null, true)).toBe(false)
  })

  it('never for a shard the cull exempts: one being born keeps its full form', () => {
    const cull = new FarCull()
    const e = placed(cull, new Scene(), cube('a'))
    e.birth = T0 - 10
    cull.frame(eye(at(e, 5)), PROJ, T0)
    expect(e.tier).toBe(TIER_FULL)
    expect(lodSleeps(e, true)).toBe(false)
  })
})
