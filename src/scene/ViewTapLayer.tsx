/**
 * ViewTapLayer.tsx - VIEW's tap on a touch screen, in the scene (owner,
 * 2026-12-03; lib/viewTap.ts holds the rules and the numbers).
 *
 * It hears the scene's fingers (one at a time: two are the camera's pan or
 * pinch, lib/viewCamera.ts PanGesture), works out where a finger points, and
 * draws it while the finger is down:
 *
 * - On a block of your field (within MAX_TAP_CELLS of the cursor): the cell on
 *   the face the finger points at, the cell a placed block would fill (the
 *   cursor's ray rules, lib/terrain/raycast.ts). A ghost cursor only.
 * - Anywhere else: the snapped work plane through the cursor (flat when the
 *   camera looks steeply down or up, else upright and facing the camera), a
 *   faint grid patch on it round a ghost cursor in the cell the tap lands in.
 *
 * A tap (a quick lift that never moved) leaves its cell waiting
 * (viewTap.pending): a shard under the finger has the click first (its own
 * tap moves the cursor onto it, hooks/useViewTouch.ts shardTapMovesCursor),
 * and only an unclaimed click places it (App.tsx onSceneTap). A finger held
 * still aims: the camera stands still (Scene.tsx), the ghost follows the
 * finger, and the lift places at once, the click after it dropped
 * (scene/sceneEvents.ts). A drag first is the camera's orbit, as before.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { BoxGeometry, BufferGeometry, EdgesGeometry, Float32BufferAttribute, Group, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial, Raycaster, Vector2, Vector3, type Camera } from 'three'
import { alignedOrigin, useCyberspace } from '../store/useCyberspace'
import { aimCentres, type Position } from '../lib/space'
import { moveStepOf } from '../lib/buildCursor'
import { aimTest, raycast } from '../lib/terrain/raycast'
import { terrainSession } from '../store/useTerrain'
import { tvIsOn } from '../store/tvOn'
import { cellsFrom, cursorMovedBy, GRID_PATCH_CELLS, MAX_TAP_CELLS, viewTap, workPlaneAxis, workPlanePoint, type RenderAxis, type Vec3 } from '../lib/viewTap'
import { placeViewCursor, viewTouchNow } from '../hooks/useViewTouch'
import { cellReaders, drawnScale, fieldMatrix, fieldVisible } from './TerrainLayer'
import { NO_BLOOM_BLEND } from './shardFaces'

/** Where a finger points: the cell the cursor would go to, its centre in render space, and the work plane it lies on (null on a block). */
export interface ViewTapAim {
  position: Position
  render: [number, number, number]
  plane: RenderAxis | null
}

const ray = new Raycaster()
const ndc = new Vector2()
const forward = new Vector3()
const field = new Matrix4()
const inverse = new Matrix4()
const from = new Vector3()
const toward = new Vector3()

/**
 * Where the finger at (clientX, clientY) on `canvas` points, seen by
 * `camera` (see the file's head), or null where it points at nothing the
 * cursor can go to.
 */
export function aimViewTap(camera: Camera, canvas: HTMLElement, clientX: number, clientY: number): ViewTapAim | null {
  const s = useCyberspace.getState()
  const rect = canvas.getBoundingClientRect()
  if (!(rect.width > 0 && rect.height > 0)) return null
  ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1)
  ray.setFromCamera(ndc, camera)
  const axes = s.axes()
  const scale = s.scaleExp
  const origin = alignedOrigin(s.anchor, scale)
  const centre = aimCentres(s.cursor, origin, scale, axes).cell
  const o: Vec3 = [ray.ray.origin.x, ray.ray.origin.y, ray.ray.origin.z]
  const d: Vec3 = [ray.ray.direction.x, ray.ray.direction.y, ray.ray.direction.z]

  // A block of your field under the finger, within reach of the cursor: the face's cell.
  const t = terrainSession
  if (t && fieldVisible(t, s.plane, drawnScale(), tvIsOn())) {
    fieldMatrix(t, axes, drawnScale(), field)
    inverse.copy(field).invert()
    from.set(o[0], o[1], o[2]).applyMatrix4(inverse)
    toward.set(o[0] + d[0], o[1] + d[1], o[2] + d[2]).applyMatrix4(inverse).sub(from)
    const camToCursor = Math.hypot(centre[0] - o[0], centre[1] - o[1], centre[2] - o[2])
    const reach = Math.min(1024, (camToCursor + MAX_TAP_CELLS) * 2 ** drawnScale())
    const hit = raycast([from.x - 0.5, from.y - 0.5, from.z - 0.5], [toward.x, toward.y, toward.z], reach, aimTest(cellReaders(t).blockAt, true))
    if (hit) {
      const w = t.world.origin
      const position: Position = {
        x: w.x + BigInt(hit.cell[0] + hit.normal[0]),
        y: w.y + BigInt(hit.cell[1] + hit.normal[1]),
        z: w.z + BigInt(hit.cell[2] + hit.normal[2]),
      }
      const render = aimCentres(position, origin, scale, axes).cell
      if (Math.hypot(render[0] - centre[0], render[1] - centre[1], render[2] - centre[2]) <= MAX_TAP_CELLS) return { position, render, plane: null }
    }
  }

  // Open space: the work plane through the cursor.
  camera.getWorldDirection(forward)
  const plane = workPlaneAxis([forward.x, forward.y, forward.z])
  const point = workPlanePoint(o, d, centre, plane, MAX_TAP_CELLS)
  if (!point) return null
  const cells = cellsFrom(point, centre)
  return {
    position: cursorMovedBy(s.cursor, cells, axes, scale, moveStepOf(s)),
    render: [centre[0] + cells[0], centre[1] + cells[1], centre[2] + cells[2]],
    plane,
  }
}

/** A grid patch of (2R + 1) cells a side on the plane square to `axis`, centred on 0, lines on the cells' edges. */
function gridGeometry(axis: RenderAxis, r: number): BufferGeometry {
  const pts: number[] = []
  const [u, v] = axis === 0 ? [1, 2] : axis === 1 ? [0, 2] : [0, 1]
  const edge = r + 0.5
  for (let k = -r - 0.5; k <= edge + 1e-6; k++) {
    const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0], e = [0, 0, 0]
    a[u] = k; a[v] = -edge; b[u] = k; b[v] = edge
    c[v] = k; c[u] = -edge; e[v] = k; e[u] = edge
    pts.push(...a, ...b, ...c, ...e)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pts, 3))
  return g
}

/** The colour of the tap's marks: the HUD's white-cyan, faint for the grid. */
const MARK = '#bff6ff'

export function ViewTapLayer(): JSX.Element {
  const gl = useThree((st) => st.gl)
  const get = useThree((st) => st.get)
  const group = useRef<Group>(null)
  const marks = useMemo(() => {
    const line = Object.assign(new LineBasicMaterial({ color: MARK, transparent: true, opacity: 0.95, depthTest: false, toneMapped: false }), NO_BLOOM_BLEND)
    const fill = Object.assign(new MeshBasicMaterial({ color: MARK, transparent: true, opacity: 0.14, depthTest: false, depthWrite: false, toneMapped: false }), NO_BLOOM_BLEND)
    const gridLine = Object.assign(new LineBasicMaterial({ color: MARK, transparent: true, opacity: 0.16, depthTest: false, toneMapped: false }), NO_BLOOM_BLEND)
    const box = new BoxGeometry(1, 1, 1)
    const ghost = new LineSegments(new EdgesGeometry(box), line)
    const ghostFill = new Mesh(box, fill)
    const grids = ([0, 1, 2] as const).map((a) => new LineSegments(gridGeometry(a, GRID_PATCH_CELLS), gridLine))
    for (const o of [ghost, ghostFill, ...grids]) { o.renderOrder = 12; o.frustumCulled = false; o.visible = false; o.raycast = () => {} }
    return { line, fill, gridLine, box, ghost, ghostFill, grids }
  }, [])
  useEffect(() => () => {
    marks.line.dispose(); marks.fill.dispose(); marks.gridLine.dispose(); marks.box.dispose(); marks.ghost.geometry.dispose()
    for (const g of marks.grids) g.geometry.dispose()
  }, [marks])

  // The scene's fingers: a press on the canvas, its moves and lift anywhere on the page.
  useEffect(() => {
    // No page (a test's renderer): no fingers to hear.
    if (typeof document === 'undefined' || typeof window === 'undefined' || !gl.domElement?.addEventListener) return
    const surface = gl.domElement
    const g = viewTap.gesture
    // Each event's own time, on performance.now()'s clock (the frame's tick reads that clock too).
    const stamp = (e: Event): number => (e.timeStamp > 0 ? e.timeStamp : performance.now())
    const down = (ev: Event): void => {
      const e = ev as PointerEvent
      // A new touch (or a mouse press) forgets what the last one left.
      if (e.isPrimary) { g.clear(); viewTap.pending = null; viewTap.aimed = false }
      if (e.pointerType !== 'touch') return
      if (!viewTouchNow()) { g.clear(); return }
      g.down(e.pointerId, e.clientX, e.clientY, stamp(e))
    }
    const move = (ev: Event): void => {
      const e = ev as PointerEvent
      if (e.pointerType !== 'touch') return
      g.move(e.pointerId, e.clientX, e.clientY, stamp(e))
    }
    const up = (ev: Event): void => {
      const e = ev as PointerEvent
      if (e.pointerType !== 'touch') return
      const end = g.up(e.pointerId, e.clientX, e.clientY, stamp(e), e.type === 'pointercancel')
      if (!end || !viewTouchNow()) return
      const aim = aimViewTap(get().camera, surface, e.clientX, e.clientY)
      if (!aim) return
      if (end === 'tap') { viewTap.pending = aim.position; return }
      // An aim places on the lift; the click that follows is no tap on what lies under the finger.
      viewTap.aimed = true
      placeViewCursor(aim.position)
    }
    const blur = (): void => { g.clear(); viewTap.pending = null }
    surface.addEventListener('pointerdown', down, { capture: true })
    document.addEventListener('pointermove', move, true)
    document.addEventListener('pointerup', up, true)
    document.addEventListener('pointercancel', up, true)
    window.addEventListener('blur', blur)
    return () => {
      surface.removeEventListener('pointerdown', down, { capture: true })
      document.removeEventListener('pointermove', move, true)
      document.removeEventListener('pointerup', up, true)
      document.removeEventListener('pointercancel', up, true)
      window.removeEventListener('blur', blur)
      g.clear()
    }
  }, [gl, get])

  useFrame((state) => {
    const g = viewTap.gesture
    g.tick(performance.now())
    const aim = g.showing && viewTouchNow() ? aimViewTap(state.camera, gl.domElement, g.x, g.y) : null
    marks.ghost.visible = marks.ghostFill.visible = aim !== null
    marks.grids.forEach((grid, i) => {
      grid.visible = aim !== null && aim.plane === i
      if (grid.visible) grid.position.set(aim!.render[0], aim!.render[1], aim!.render[2])
    })
    if (aim) {
      marks.ghost.position.set(aim.render[0], aim.render[1], aim.render[2])
      marks.ghostFill.position.copy(marks.ghost.position)
    }
  })

  return (
    <group ref={group}>
      <primitive object={marks.ghost} />
      <primitive object={marks.ghostFill} />
      {marks.grids.map((grid, i) => <primitive key={i} object={grid} />)}
    </group>
  )
}

/** Whether a finger is aiming (held still, sliding the ghost): the camera stands still meanwhile (Scene.tsx). */
export function viewTapAiming(): boolean {
  return viewTap.gesture.aiming && viewTouchNow()
}

