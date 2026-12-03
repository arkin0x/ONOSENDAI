/**
 * greenTargetOrder.test.tsx: the tour's green target box draws over the
 * course under it, on every device (owner's old iPad, 2026-12-02: the start
 * square hid the box during the course step).
 *
 * The course's real start square (tutorial/pieces/plat-square-6.json) is
 * mounted as the world mounts a found shard (WorldShards PlacedShard, the real
 * ShardMesh), and the real GreenTargetBox above it where the course target
 * stands, in an R3F scene with no WebGL (test/r3fRoot.ts). Then the render
 * list is made as three makes it (WebGLRenderer projectObject: the group's
 * order, each object's order, its middle's depth) and sorted with the app's
 * own comparators (lib/sortNoAlloc.ts, which the main view installs).
 *
 * An opaque shard face writes its colour over whatever was drawn before it,
 * wherever it is behind it on screen, since the box writes no depth to stop
 * it. So every part of the box must be drawn after every face of the square,
 * from wherever the camera stands, and then the depth the faces wrote decides.
 * Before the fix the outline drew first of all (order -1), and the ring, beam
 * and ping took their turn by distance among the faces.
 *
 * The same for the other marks that write no depth and stand over the course
 * (the owner: "the target box and other overlays"): an item's blue box
 * (ItemModel) and a sound's rims, level lines and pulse (SoundMark), all at
 * shardFaces.ts MARK_ORDER.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}
vi.mock('../../lib/relay', () => ({ publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))

import { createElement, type ReactElement } from 'react'
import { Matrix4, Quaternion, Vector4, type Material, type Object3D, type PerspectiveCamera } from 'three'
import { fromPayload, type ShardModel } from 'sno-core/shards'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { canonicalQuaternion, itemCentre, viewAxes, type Position } from '../../lib/space'
import { alignedOrigin } from '../../store/useCyberspace'
import { opaqueOrder, transparentOrder, type Sortable } from '../../lib/sortNoAlloc'
import { PlacedShard, drawableShards } from '../WorldShards'
import { GreenTargetBox, TARGET_BOX_DEPTH, TARGET_BOX_ORDER } from '../GreenTargetBox'
import { DOTS_ORDER, MARK_DEPTH, MARK_ORDER, OVERLAY_ORDER, TRANSLUCENT_ORDER } from '../shardFaces'
import { ModelInMotion } from '../ItemModel'
import { SoundMark } from '../SoundMark'
import { measureModel } from '../../hooks/useItemModel'
import { TARGET, TARGET_SIDE } from '../../tutorial/course'
import platSquare6 from '../../tutorial/pieces/plat-square-6.json'

const axes = viewAxes(canonicalQuaternion())
const anchor: Position = { x: 1n << 40n, y: 1n << 40n, z: 1n << 40n }
const square = fromPayload(platSquare6, 'tutorial-course-0') as ShardModel
// The start square at the anchor, and the target cube as high over it as the course has it (course.ts TARGET, from the square's own height 0).
const markAt: Position = { x: anchor.x, y: anchor.y + BigInt(TARGET[1]), z: anchor.z }
const markCentre = itemCentre(markAt, alignedOrigin(anchor, 0), 0, axes)

interface Item extends Sortable { object: Object3D; material: Material; transparent: boolean }

/** The render list three would make of `root` for `camera`, opaque then transparent, each sorted as the main view sorts it. */
function drawOrder(root: Object3D, camera: PerspectiveCamera): Item[] {
  root.updateMatrixWorld(true)
  camera.updateMatrixWorld(true)
  const projScreen = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  const items: Item[] = []
  let id = 0
  const project = (o: Object3D, groupOrder: number): void => {
    if (!o.visible) return
    if ((o as { isGroup?: boolean }).isGroup) groupOrder = o.renderOrder
    const drawable = o as Object3D & { isMesh?: boolean; isLine?: boolean; isPoints?: boolean; geometry?: { boundingSphere: { center: { x: number; y: number; z: number } } | null; computeBoundingSphere: () => void }; material?: Material | Material[] }
    if ((drawable.isMesh || drawable.isLine || drawable.isPoints) && drawable.geometry && drawable.material && !Array.isArray(drawable.material) && drawable.material.visible) {
      const g = drawable.geometry
      if (g.boundingSphere === null) g.computeBoundingSphere()
      const c = g.boundingSphere!.center
      const v = new Vector4(c.x, c.y, c.z, 1).applyMatrix4(o.matrixWorld).applyMatrix4(projScreen)
      items.push({ object: o, material: drawable.material, transparent: drawable.material.transparent, groupOrder, renderOrder: o.renderOrder, z: v.z, id: id++ })
    }
    for (const child of o.children) project(child, groupOrder)
  }
  project(root, 0)
  const opaque = items.filter((i) => !i.transparent).sort(opaqueOrder)
  const transparent = items.filter((i) => i.transparent).sort(transparentOrder)
  return [...opaque, ...transparent]
}

/** Whether `o` is under an object named `name`. */
function under(o: Object3D | null, name: string): boolean {
  for (let p = o; p; p = p.parent) if (p.name === name) return true
  return false
}
const inBox = (o: Object3D | null): boolean => under(o, 'tutorial-target')

let r: R3fRoot | null = null
afterEach(async () => { await r?.unmount(); r = null })

/** The start square as the world draws it, under a group named 'course', and `mark` beside it. */
async function mount(mark: ReactElement = createElement(GreenTargetBox, { name: 'tutorial-target', centre: markCentre, scale: 1, turn: new Quaternion(), side: TARGET_SIDE, guiding: true })): Promise<R3fRoot> {
  const placed = drawableShards([{ key: 'tutorial-course-0', type: 'shard', at: anchor, height: 3, plane: 0, shard: square }], anchor, 0, 0, axes)
  expect(placed.length).toBe(1)
  const root = await r3fRoot({ width: 768, height: 1024 })
  await root.render(createElement('group', null,
    createElement('group', { name: 'course' }, createElement(PlacedShard, { key: placed[0].key, w: placed[0], birth: undefined, occludes: true })),
    mark))
  for (let f = 0; f < 3; f++) await root.frame()
  return root
}

/** The camera at `at`, looking at the mark's place. */
function aim(root: R3fRoot, at: [number, number, number]): PerspectiveCamera {
  const cam = root.state().camera as PerspectiveCamera
  cam.fov = 55
  cam.near = 0.05
  cam.far = 6000
  cam.position.set(...at)
  cam.lookAt(markCentre[0], markCentre[1], markCentre[2])
  cam.updateProjectionMatrix()
  return cam
}

/** The square's faces, and the mark's parts picked by `part`, in draw order: every part after every face, depth tested, never written. */
function expectOverSquare(root: R3fRoot, cam: PerspectiveCamera, part: (o: Object3D) => boolean, parts: number): void {
  const order = drawOrder(root.state().scene, cam)
  const faces = order.filter((i) => i.object.name === 'shard-faces' && under(i.object, 'course'))
  const marks = order.filter((i) => part(i.object))
  expect(faces.length).toBeGreaterThan(0)
  expect(marks.length).toBe(parts)
  for (const f of faces) expect(f.material.depthWrite).toBe(true)
  const lastFace = Math.max(...faces.map((f) => order.indexOf(f)))
  for (const m of marks) {
    expect(order.indexOf(m), m.object.name).toBeGreaterThan(lastFace)
    expect(m.object.renderOrder).toBe(MARK_ORDER)
    expect(m.material.depthWrite).toBe(false)
    expect(m.material.depthTest).toBe(true)
  }
}

describe('the green target box over the course', () => {
  it('pins its draw settings: after every face, dot and overlay, before the cursor; depth tested, never written', () => {
    expect(TARGET_BOX_ORDER).toBeGreaterThan(0)
    expect(TARGET_BOX_ORDER).toBeGreaterThan(TRANSLUCENT_ORDER)
    expect(TARGET_BOX_ORDER).toBeGreaterThan(DOTS_ORDER)
    expect(TARGET_BOX_ORDER).toBeGreaterThan(OVERLAY_ORDER)
    // The cursor's lines and cell draw at 10 (scene/Cursor.tsx).
    expect(TARGET_BOX_ORDER).toBeLessThan(10)
    expect(TARGET_BOX_DEPTH).toEqual({ depthTest: true, depthWrite: false })
    // One rule for every such mark (shardFaces.ts).
    expect(TARGET_BOX_ORDER).toBe(MARK_ORDER)
    expect(TARGET_BOX_DEPTH).toEqual(MARK_DEPTH)
  })

  // From above and behind, looking down on the square (the view the iPad had), and from low beside it, where the square's middle is nearer than the box's.
  const views: Array<[string, [number, number, number]]> = [
    ['from above, looking down on the start square', [0, 14, 9]],
    ['from low beside the square, its middle nearer than the box', [0.5, -0.2, 3.6]],
    ['from the far side, level with the box', [-6, 3, -7]],
  ]
  for (const [label, at] of views) {
    it(`draws every part of the box after every face of the square, ${label}`, async () => {
      r = await mount()
      const cam = aim(r, at)
      const order = drawOrder(r.state().scene, cam)
      const faces = order.filter((i) => i.object.name === 'shard-faces' && under(i.object, 'course'))
      const box = order.filter((i) => inBox(i.object))
      expect(faces.length).toBeGreaterThan(0)
      // The outline, the ring, the beam twice and the ping twice.
      expect(box.length).toBe(6)
      // The square's faces write depth, so the box is hidden only where the square is really in front of it.
      for (const f of faces) expect(f.material.depthWrite).toBe(true)
      const lastFace = Math.max(...faces.map((f) => order.indexOf(f)))
      for (const b of box) {
        expect(order.indexOf(b)).toBeGreaterThan(lastFace)
        expect(b.material.depthWrite).toBe(false)
        expect(b.material.depthTest).toBe(true)
      }
    })
  }
})

describe('the other marks over the course', () => {
  const views: Array<[number, number, number]> = [[0, 14, 9], [0.5, -0.2, 3.6], [-6, 3, -7]]

  it('an item\'s blue box draws after every face of the square, from every spot', async () => {
    const extent = await measureModel(square)
    expect(extent).not.toBe(null)
    const item = createElement('group', { name: 'item', position: markCentre },
      createElement(ModelInMotion, { model: { shard: square, extent: extent! }, animation: [], id: 'item', box: { min: [-3, -1, -3], max: [3, 1, 3] }, amplitude: 0 }))
    for (const at of views) {
      r = await mount(item)
      expectOverSquare(r, aim(r, at), (o) => o.name === 'item-box', 1)
      await r.unmount()
      r = null
    }
  })

  it('a sound\'s rims, level lines and pulse draw after every face of the square, from every spot', async () => {
    const sound = createElement(SoundMark, { id: 'sound', at: markCentre, side: 1, playing: false })
    for (const at of views) {
      r = await mount(sound)
      // The pulse shows only while a found sound sends one out: shown here to be counted.
      r.state().scene.getObjectByName('sound-pulse')!.visible = true
      expectOverSquare(r, aim(r, at), (o) => ['sound-slice-lines', 'level-lines', 'sound-pulse'].includes(o.name), 3)
      await r.unmount()
      r = null
    }
  })
})
