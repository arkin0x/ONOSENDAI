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

import { createElement } from 'react'
import { Matrix4, Quaternion, Vector4, type Material, type Object3D, type PerspectiveCamera } from 'three'
import { fromPayload, type ShardModel } from 'sno-core/shards'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { canonicalQuaternion, itemCentre, viewAxes, type Position } from '../../lib/space'
import { alignedOrigin } from '../../store/useCyberspace'
import { opaqueOrder, transparentOrder, type Sortable } from '../../lib/sortNoAlloc'
import { PlacedShard, drawableShards } from '../WorldShards'
import { GreenTargetBox, TARGET_BOX_DEPTH, TARGET_BOX_ORDER } from '../GreenTargetBox'
import { DOTS_ORDER, OVERLAY_ORDER, TRANSLUCENT_ORDER } from '../shardFaces'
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

/** Whether `o` is part of the green box. */
function inBox(o: Object3D | null): boolean {
  for (let p = o; p; p = p.parent) if (p.name === 'tutorial-target') return true
  return false
}

let r: R3fRoot | null = null
afterEach(async () => { await r?.unmount(); r = null })

async function mount(): Promise<R3fRoot> {
  const placed = drawableShards([{ key: 'tutorial-course-0', type: 'shard', at: anchor, height: 3, plane: 0, shard: square }], anchor, 0, 0, axes)
  expect(placed.length).toBe(1)
  const root = await r3fRoot({ width: 768, height: 1024 })
  await root.render(createElement('group', null,
    createElement(PlacedShard, { key: placed[0].key, w: placed[0], birth: undefined, occludes: true }),
    createElement(GreenTargetBox, { name: 'tutorial-target', centre: markCentre, scale: 1, turn: new Quaternion(), side: TARGET_SIDE, guiding: true })))
  for (let f = 0; f < 3; f++) await root.frame()
  return root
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
      const cam = r.state().camera as PerspectiveCamera
      cam.fov = 55
      cam.near = 0.05
      cam.far = 6000
      cam.position.set(...at)
      cam.lookAt(markCentre[0], markCentre[1], markCentre[2])
      cam.updateProjectionMatrix()
      const order = drawOrder(r.state().scene, cam)
      const faces = order.filter((i) => i.object.name === 'shard-faces')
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
