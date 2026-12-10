/**
 * chunkFarDistance.test.ts - chunks seen further, and a dark grey box where
 * they end (owner, 2026-12-09: "id like to make chunks visible at a greater
 * distance. they disappear too soon. and when they disappear id like
 * something to remain to indicate they are there, maybe just a dark gray cube
 * that fades in?").
 *
 * The distance: the field holds and draws more chunks round you by device
 * (terrain/fieldRing.ts), and the band where blocks drop out moves out with
 * it. The boxes (terrain/farCubes.ts): each fades in across that same band,
 * point by point, so wherever a block's group is gone the box is all there,
 * and wherever every block is drawn none of the box is.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { Color, Vector3, Vector4, ZeroFactor } from 'three'
import { BASE_RING, EDGE_BAND, MOUSE_RING, TOUCH_RING, comesIn, edgeFarOf, edgeNearOf, fieldEdge, fieldRing, ringFor, setFieldRing } from '../fieldRing'
import { EDGE_DIM, EDGE_FAR, EDGE_NEAR, EDGE_HASH, blockDropped, chunkDrawn, edgeHash, edgeShare, groupDropped, makeTerrainMaterial } from '../terrainMaterial'
import {
  CUBES_MAX, CUBE_CAM_BLEND, CUBE_CAM_CLEAR, CUBE_CAM_LOOK_CLEAR, CUBE_CAM_LOOK_FULL, CUBE_FADE_OUT, CUBE_OPACITY, CUBE_REACH_MAX, CUBE_REACH_MIN, ExtentMemory, FULL_BOX, boxFor, boxFar, boxNear, contentBox, cubeReach, cubeShare, cubeShareSeen, cubeWanted, fieldBox, pickCubes, type KnownChunk,
} from '../farCubes'
import { CUBE_ORDER, makeFarCubeMaterial } from '../../scene/ChunkFarCubes'
import { FIELD_DOTS_ORDER } from '../../scene/ShaderPointField'
import { DOTS_ORDER, MARK_ORDER, OVERLAY_ORDER, TRANSLUCENT_ORDER } from '../../scene/shardFaces'
import { DRAW_RING } from '../../store/useTerrain'
import { READ_RING } from '../../store/terrainShare'
import { LOOK_MAX_CHUNKS, LOOK_RING, lookKeptMax, lookMaxChunks, lookRing } from '../lookCentre'
import { DROP_GROUP } from '../../lib/terrain/mesh'
import { idx } from '../../lib/terrain/coords'

afterEach(() => setFieldRing(BASE_RING))

describe('how far the field draws its chunks', () => {
  it('was two chunks round yours everywhere, the relay ring; until the app sets it, it still is', () => {
    expect(BASE_RING).toBe(2)
    expect(READ_RING).toBe(BASE_RING)
    expect(DRAW_RING).toBe(BASE_RING)
    expect(fieldRing()).toBe(BASE_RING)
    expect(fieldEdge()).toEqual([EDGE_NEAR, EDGE_FAR])
    expect([EDGE_NEAR, EDGE_FAR]).toEqual([48, 64])
  })

  it('stays two chunks on a touch screen (a phone draws no more blocks) and is three with a mouse: the band 80 to 96 blocks off', () => {
    expect(ringFor(true)).toBe(TOUCH_RING)
    expect(TOUCH_RING).toBe(BASE_RING)
    expect(ringFor(false)).toBe(MOUSE_RING)
    expect([edgeNearOf(TOUCH_RING), edgeFarOf(TOUCH_RING)]).toEqual([48, 64])
    expect(MOUSE_RING).toBe(3)
    expect([edgeNearOf(MOUSE_RING), edgeFarOf(MOUSE_RING)]).toEqual([80, 96])
    expect([edgeNearOf(4), edgeFarOf(4)]).toEqual([112, 128])
    for (const r of [BASE_RING, MOUSE_RING, 4]) expect(edgeFarOf(r) - edgeNearOf(r)).toBe(EDGE_BAND)
  })

  it('never sets a ring under the old one, and only whole chunks', () => {
    setFieldRing(1)
    expect(fieldRing()).toBe(BASE_RING)
    setFieldRing(3.7)
    expect(fieldRing()).toBe(3)
  })

  it('ends the band at the nearest the ring ever ends, so a chunk coming or going is never seen', () => {
    for (const r of [BASE_RING, MOUSE_RING, 4]) {
      setFieldRing(r)
      const [near, far] = fieldEdge()
      // Anywhere in your chunk: every chunk past the ring is wholly past the band's end, and has every block dropped.
      for (const p of [0.5, 16.5, 31.5]) {
        const at: [number, number, number] = [p, 16.5, p]
        for (let x = -r - 2; x <= r + 2; x++) {
          if (Math.abs(x) <= r) continue
          expect(chunkDrawn([x, 0, 0], at)).toBe(false)
          for (let i = 0; i < 32; i += 4) expect(blockDropped([32 * x + i, 16, 3], at)).toBe(true)
        }
        expect(chunkDrawn([0, 0, 0], at)).toBe(true)
      }
      // Every group in the band's start is drawn; every one past its end is dropped.
      const you: [number, number, number] = [16.5, 16.5, 16.5]
      for (let gx = -40; gx <= 40; gx++) {
        const d = Math.abs((gx + 0.5) * DROP_GROUP - you[0])
        if (d <= near) expect(groupDropped([gx, 2, 2], you)).toBe(false)
        if (d >= far) expect(groupDropped([gx, 2, 2], you)).toBe(true)
      }
      expect(far).toBeLessThanOrEqual(32 * r)
    }
  })

  it('hands the shader the same band (setReach), and the dimming follows it', () => {
    setFieldRing(MOUSE_RING)
    const made = makeTerrainMaterial()
    made.setReach({ fogNear: 80, fogFar: 300, fogColor: new Color(0, 0, 0), lampReach: null, youCell: [0.5, 0.5, 0.5] })
    const u = made.material.uniforms
    expect([u.edgeNear.value, u.edgeFar.value]).toEqual([80, 96])
    expect(edgeShare(80)).toBe(0)
    expect(edgeShare(88)).toBeCloseTo(EDGE_DIM / 2)
    expect(edgeShare(96)).toBeCloseTo(EDGE_DIM)
    made.dispose()
  })

  it('brings a chunk drawn for the first time in a few blocks at a time, by its own share; at rest (1) nothing is dropped', () => {
    const made = makeTerrainMaterial()
    const a = { value: 0 }
    const pair = made.forChunk(null, [1, 0, 0], a)
    // One share for both its materials, so the solid and the see-through come in together, and a new light keeps it.
    expect(pair.material.uniforms.appear).toBe(a)
    expect(pair.clearMaterial.uniforms.appear).toBe(a)
    expect(made.forChunk(null, [2, 0, 0]).material.uniforms.appear.value).toBe(1)
    expect(made.material.vertexShader).toContain('edgeHash(g) >= appear')
    // Every hash is under 1, so a share of 1 drops nothing; at a share of a half about half the groups are in.
    let max = 0, under = 0, n = 0
    for (let x = 0; x < 61; x++) for (let z = 0; z < 53; z += 2) { const h = edgeHash(x, 7, z); max = Math.max(max, h); if (h < 0.5) under++; n++ }
    expect(max).toBeLessThan(1)
    expect(max).toBeLessThanOrEqual((EDGE_HASH.modulus - 1) / EDGE_HASH.modulus)
    expect(under / n).toBeGreaterThan(0.4)
    expect(under / n).toBeLessThan(0.6)
    made.dispose()
  })

  it('holds the look centre a ring as wide as yours', () => {
    expect(lookMaxChunks(LOOK_RING)).toBe(LOOK_MAX_CHUNKS)
    expect(lookKeptMax(MOUSE_RING)).toBeGreaterThan(lookMaxChunks(MOUSE_RING))
    const all = lookRing([40, 0, 0], [0, 0, 0], MOUSE_RING, () => true, MOUSE_RING)
    expect(all.length).toBe(lookMaxChunks(MOUSE_RING))
    // Those within your own ring are yours already, not the look centre's.
    const near = lookRing([6, 0, 0], [0, 0, 0], MOUSE_RING, () => true, MOUSE_RING)
    expect(near.every((o) => Math.max(Math.abs(o[0]), Math.abs(o[1]), Math.abs(o[2])) > MOUSE_RING)).toBe(true)
    expect(near.every((o) => Math.max(Math.abs(o[0] - 6), Math.abs(o[1]), Math.abs(o[2])) <= MOUSE_RING)).toBe(true)
  })
})

describe('the far boxes', () => {
  it('fit round a chunk\'s blocks, and a chunk with none has none', () => {
    const b = new Uint8Array(32768)
    expect(contentBox(b)).toBeNull()
    b[idx(3, 7, 5)] = 1
    expect(contentBox(b)).toEqual([3, 7, 5, 4, 8, 6])
    b[idx(30, 2, 31)] = 9
    expect(contentBox(b)).toEqual([3, 2, 5, 31, 8, 32])
    b.fill(4)
    expect(contentBox(b)).toEqual(FULL_BOX)
  })

  it('fade in across the band the blocks drop in, all there past it, none before it', () => {
    for (const r of [BASE_RING, TOUCH_RING, MOUSE_RING]) {
      setFieldRing(r)
      const [near, far] = fieldEdge()
      const reach = 640
      expect(cubeShare(near - 1, near, far, reach)).toBe(0)
      expect(cubeShare(near, near, far, reach)).toBe(0)
      expect(cubeShare(far, near, far, reach)).toBeCloseTo(CUBE_OPACITY)
      expect(cubeShare(far + 100, near, far, reach)).toBeCloseTo(CUBE_OPACITY)
      // Smooth and only ever growing across the band: no step anywhere, so no pop.
      let was = 0
      for (let d = near; d <= far; d += 0.25) {
        const v = cubeShare(d, near, far, reach)
        expect(v).toBeGreaterThanOrEqual(was)
        expect(v - was).toBeLessThan(0.05)
        was = v
      }
    }
  })

  it('cross over with the blocks point by point: where a block\'s group is drawn whole the box is not there, where every group is gone the box is all there', () => {
    for (const r of [BASE_RING, TOUCH_RING, MOUSE_RING]) {
      setFieldRing(r)
      const [near, far] = fieldEdge()
      const you: [number, number, number] = [16.5, 16.5, 16.5]
      for (let gx = 0; gx <= 30; gx++) {
        const d = Math.abs((gx + 0.5) * DROP_GROUP - you[0])
        const share = cubeShare(d, near, far, 640)
        // The box only where blocks may be going, and the blocks dimming toward the fog by the same smoothstep.
        if (!groupDropped([gx, 2, 2], you) && d <= near) expect(share).toBe(0)
        if (d >= far) { expect(groupDropped([gx, 2, 2], you)).toBe(true); expect(share).toBeCloseTo(CUBE_OPACITY) }
        expect(share / CUBE_OPACITY).toBeCloseTo(edgeShare(d) / EDGE_DIM, 6)
      }
    }
  })

  it('fade away again at their reach, the fog\'s end within limits, so none pops at the line', () => {
    expect(cubeReach(100)).toBe(CUBE_REACH_MIN)
    expect(cubeReach(300)).toBe(320)
    expect(cubeReach(1000)).toBe(1024)
    expect(cubeReach(1e7)).toBe(CUBE_REACH_MAX)
    expect(cubeReach(Infinity)).toBe(CUBE_REACH_MAX)
    const reach = 320
    expect(cubeShare(reach - CUBE_FADE_OUT, 112, 128, reach)).toBeCloseTo(CUBE_OPACITY)
    expect(cubeShare(reach, 112, 128, reach)).toBe(0)
    expect(cubeShare(reach - CUBE_FADE_OUT / 2, 112, 128, reach)).toBeCloseTo(CUBE_OPACITY / 2)
  })

  it('stand only for counted chunks known to hold blocks: held ones by their blocks, remembered ones as they were, surveyed ones whole, plots never held none', () => {
    const tight = [1, 2, 3, 4, 5, 6] as const
    expect(boxFor(tight, undefined, true, false)).toBe(tight)
    expect(boxFor(null, tight, true, false)).toBeNull()
    expect(boxFor(undefined, tight, true, false)).toBe(tight)
    expect(boxFor(undefined, null, true, false)).toBeNull()
    expect(boxFor(undefined, undefined, true, false)).toBe(FULL_BOX)
    expect(boxFor(undefined, undefined, true, true)).toBeNull()
    // A chunk that lost its last counted layer (a builder key found void), held or remembered: no box.
    expect(boxFor(tight, undefined, false, false)).toBeNull()
    expect(boxFor(undefined, tight, false, false)).toBeNull()
    expect(boxFor(undefined, undefined, false, false)).toBeNull()
  })

  it('a chunk dissolves in only past the old ring of two: nearer (your own edits) it shows at once', () => {
    const at: [number, number, number] = [40.5, 10.5, -5.5]
    // You stand in chunk [1, 0, -1].
    expect(comesIn([1, 0, -1], at)).toBe(false)
    expect(comesIn([2, 0, -1], at)).toBe(false)
    expect(comesIn([3, 2, -3], at)).toBe(false)
    expect(comesIn([4, 0, -1], at)).toBe(true)
    expect(comesIn([1, -2, -4], at)).toBe(true)
  })

  it('draw after the solid shard faces and before everything see-through, writing no depth, so they never hide or cover anything', () => {
    expect(CUBE_ORDER).toBeGreaterThan(0)
    expect(CUBE_ORDER).toBeLessThan(TRANSLUCENT_ORDER)
    expect(TRANSLUCENT_ORDER).toBeLessThan(DOTS_ORDER)
    expect(DOTS_ORDER).toBeLessThan(OVERLAY_ORDER)
    expect(OVERLAY_ORDER).toBeLessThan(MARK_ORDER)
    const m = makeFarCubeMaterial()
    expect(m.depthTest).toBe(true)
    expect(m.depthWrite).toBe(false)
    expect(m.transparent).toBe(true)
    m.dispose()
  })

  it('draw before the terrain K field\'s dots, so dots at eye level never dim crossing the band of boxes', () => {
    expect(FIELD_DOTS_ORDER).toBeGreaterThan(CUBE_ORDER)
    expect(FIELD_DOTS_ORDER).toBeLessThan(TRANSLUCENT_ORDER)
  })

  it('remember the boxes of chunks let go, the longest unmet forgotten first', () => {
    const m = new ExtentMemory(3)
    m.note('a', FULL_BOX); m.note('b', null); m.note('c', FULL_BOX)
    expect(m.get('b')).toBeNull()
    expect(m.get('z')).toBeUndefined()
    m.note('a', FULL_BOX)
    m.note('d', FULL_BOX)
    expect(m.get('b')).toBeUndefined()
    expect([...m.keys()]).toEqual(['c', 'a', 'd'])
  })

  it('are picked only where they can show, nearest first, never more than CUBES_MAX', () => {
    const you: [number, number, number] = [16.5, 16.5, 16.5]
    const near = 112, reach = 640
    const chunk = (key: string, off: [number, number, number]): KnownChunk => ({ key, off, box: FULL_BOX })
    // Your chunk and the next: wholly inside the band's start. Four and nine chunks off: shown. Thirty off: past the reach.
    const list = pickCubes([chunk('far', [9, 0, 0]), chunk('here', [0, 0, 0]), chunk('next', [1, 0, 0]), chunk('edge', [4, 0, 0]), chunk('gone', [30, 0, 0])], you, null, near, reach)
    expect(list.map((k) => k.key)).toEqual(['edge', 'far'])
    // Round the look centre the band forms there too: a chunk by it is drawn in full, so no box.
    const look: [number, number, number] = [32 * 9 + 16.5, 16.5, 16.5]
    expect(pickCubes([chunk('far', [9, 0, 0]), chunk('edge', [4, 0, 0])], you, look, near, reach).map((k) => k.key)).toEqual(['edge'])
    const many: KnownChunk[] = []
    for (let i = 0; i < CUBES_MAX + 50; i++) many.push(chunk(`k${i}`, [5 + (i % 9), Math.floor(i / 81) - 6, Math.floor(i / 9) % 9 - 4]))
    const capped = pickCubes(many, you, null, near, 4096)
    expect(capped.length).toBe(CUBES_MAX)
  })

  it('measure a box\'s nearest and furthest point as the band does (Chebyshev)', () => {
    const b = fieldBox([2, 0, 0], FULL_BOX)
    expect(boxNear(b, [16, 16, 16])).toBe(48)
    expect(boxFar(b, [16, 16, 16])).toBe(80)
    expect(boxNear(b, [70, 10, 10])).toBe(0)
    expect(cubeWanted(b, [16, 16, 16], null, 80, 640)).toBe(false)
    expect(cubeWanted(b, [16, 16, 16], null, 79, 640)).toBe(true)
  })

  it('draw with one see-through, fogged program that fades by the same band and never blooms', () => {
    const m = makeFarCubeMaterial()
    expect(m.transparent).toBe(true)
    expect(m.depthWrite).toBe(false)
    expect(m.fog).toBe(true)
    expect(m.uniforms.uOpacity.value).toBe(CUBE_OPACITY)
    expect(m.uniforms.uEdge.value).toBeInstanceOf(Vector4)
    expect(m.uniforms.uYou.value).toBeInstanceOf(Vector3)
    // The share as cubeShare has it, then fogged and gone with the fog; nothing drawn where nothing shows.
    expect(m.fragmentShader).toContain('smoothstep(uEdge.x, uEdge.y, d) * (1.0 - smoothstep(uEdge.z - uEdge.w, uEdge.z, d))')
    expect(m.fragmentShader).toContain('discard')
    expect(m.fragmentShader).toContain('#include <fog_fragment>')
    expect(m.fragmentShader).toContain('gl_FragColor.a *= 1.0 - fogFactor')
    // The alpha written is never more than was there (the bloom's tag only dimmed): ZeroFactor for the source's.
    expect(m.blendSrcAlpha).toBe(ZeroFactor)
    m.dispose()
  })
})

describe('near the camera the boxes all but vanish, past the band only (coordinator, 2026-12-09: no walls in the foreground in VIEW)', () => {
  const reach = 640
  const rings = [BASE_RING, MOUSE_RING, 4]

  it('leaves the crossover with the blocks exactly as it was, wherever the camera is', () => {
    for (const r of rings) {
      const near = edgeNearOf(r), far = edgeFarOf(r)
      for (let d = near - 4; d <= far; d += 0.5) for (const dCam of [0, 10, 30, 60, 200]) for (const camLook of [0, 26, 96, 220]) {
        expect(cubeShareSeen(d, dCam, near, far, reach, camLook)).toBe(cubeShare(d, near, far, reach))
      }
    }
  })

  it('in first person (the camera at you) every box shows exactly as before', () => {
    for (const r of rings) {
      const near = edgeNearOf(r), far = edgeFarOf(r)
      // The camera is at you, so a point d blocks off (Chebyshev) is at least d off in a straight line.
      for (let d = near - 4; d <= far + 300; d += 1) for (const extra of [0, 5, 40]) {
        expect(cubeShareSeen(d, d + extra, near, far, reach, 1.6)).toBe(cubeShare(d, near, far, reach))
      }
    }
  })

  it('past the band, nearly nothing within a chunk of the camera, all of it from the band\'s end; rising smoothly', () => {
    for (const r of rings) {
      const near = edgeNearOf(r), far = edgeFarOf(r)
      const d = far + CUBE_CAM_BLEND + 10
      expect(cubeShareSeen(d, CUBE_CAM_CLEAR, near, far, reach, 26)).toBe(0)
      expect(cubeShareSeen(d, 32, near, far, reach, 26)).toBeLessThan(0.11 * CUBE_OPACITY)
      expect(cubeShareSeen(d, far, near, far, reach, 26)).toBeCloseTo(CUBE_OPACITY)
      let last = -1
      for (let dCam = 0; dCam <= 300; dCam += 1) {
        const v = cubeShareSeen(d, dCam, near, far, reach, 26)
        expect(v).toBeGreaterThanOrEqual(last)
        expect(v - Math.max(last, 0)).toBeLessThan(0.05)
        last = v
      }
    }
  })

  it('a camera pulled back keeps what lies between it and what it looks at clear, and marks what lies round and past that', () => {
    const near = edgeNearOf(BASE_RING), far = edgeFarOf(BASE_RING)
    const camLook = 96
    const d = far + CUBE_CAM_BLEND + 10
    expect(cubeShareSeen(d, CUBE_CAM_LOOK_CLEAR * camLook, near, far, reach, camLook)).toBe(0)
    expect(cubeShareSeen(d, 66, near, far, reach, camLook)).toBeLessThan(0.1 * CUBE_OPACITY)
    expect(cubeShareSeen(d, CUBE_CAM_LOOK_FULL * camLook, near, far, reach, camLook)).toBeCloseTo(CUBE_OPACITY)
  })

  it('the shader does the same with the camera in the boxes\' frame', () => {
    const m = makeFarCubeMaterial()
    expect(m.fragmentShader).toContain('length(vField - uCam)')
    expect(m.fragmentShader).toContain('length(uCam - uLook)')
    expect(m.fragmentShader).toContain('smoothstep(uEdge.y, uEdge.y + uCamFade.y, d)')
    expect(m.uniforms.uCamFade.value.toArray()).toEqual([CUBE_CAM_CLEAR, CUBE_CAM_BLEND])
    expect(m.uniforms.uCamLook.value.toArray()).toEqual([CUBE_CAM_LOOK_CLEAR, CUBE_CAM_LOOK_FULL])
    m.dispose()
  })
})
