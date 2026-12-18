/**
 * ViewTapLayer.tsx - VIEW's tap on a touch screen, in the scene (owner,
 * 2026-12-03; lib/viewTap.ts holds the rules and the numbers).
 *
 * It hears the scene's fingers (one at a time: two are the camera's pan or
 * pinch, lib/viewCamera.ts PanGesture), works out where a finger points, and
 * draws it while the finger is down:
 *
 * - On a shard (nearer than any block under the finger): the cell the finger's
 *   ray meets its surface in, as its own tap puts the cursor there (never its
 *   origin: owner, 2026-12-05). A ghost cursor only.
 * - On a block of your field (within MAX_TAP_CELLS of where the view centres): the cell on
 *   the face the finger points at, the cell a placed block would fill (the
 *   cursor's ray rules, lib/terrain/raycast.ts). A ghost cursor only. Only a
 *   block drawn counts: one dropped at the edge of the blocks held round you
 *   (TerrainLayer.tsx drawnOnly) neither catches the finger nor stands in its way.
 * - Anywhere else: the snapped work plane through where the view centres (flat
 *   when the camera looks steeply down or up, else upright and facing the
 *   camera), a faint grid patch on it round a ghost cursor in the cell the tap
 *   lands in.
 *
 * Where the view centres is the cursor until the view is flown or panned off
 * it (lib/viewCamera.ts useViewCentre). The cursor no longer follows a fly
 * (owner item 58, 2026-12-10), so a tap after one is measured from where you
 * are looking, not from a cursor left far behind.
 *
 * A tap (a quick lift that never moved) leaves its cell waiting
 * (viewTap.pending): a shard under the finger has the click first (its own
 * tap moves the cursor onto it, hooks/useViewTouch.ts shardTapMovesCursor),
 * and only an unclaimed click places it (App.tsx onSceneTap). A finger held
 * still aims: the camera stands still (Scene.tsx), the ghost follows a
 * point AIM_LIFT_PX above the finger, so the thumb never covers it (owner,
 * 2026-12-03), and the lift places there at once, the click after it dropped
 * (scene/sceneEvents.ts). While it aims a small cross marks the finger's own
 * point with a dotted line up to the point aimed at, so the offset reads as
 * meant (styles.css .viewaim; drawn on the page under the HUD, no pointer). A drag first is the camera's orbit, as before.
 * A press on the scene while another finger is held on the HUD (a NUDGE
 * arrow) is a stray and places nothing; the browser's long-press menu is
 * kept off the scene, so it never cuts a held aim short.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { BoxGeometry, BufferGeometry, EdgesGeometry, Float32BufferAttribute, Group, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial, Raycaster, Vector2, Vector3, type Camera, type Object3D, type Ray } from 'three'
import { alignedOrigin, useCyberspace } from '../store/useCyberspace'
import { aimCentres, type Position } from '../lib/space'
import { moveStepOf } from '../lib/buildCursor'
import { aimTest, raycast } from '../lib/terrain/raycast'
import { terrainSession } from '../store/useTerrain'
import { tvIsOn } from '../store/tvOn'
import { useViewCentre } from '../lib/viewCamera'
import { aimPoint, cellsFrom, cursorMovedBy, GRID_PATCH_CELLS, MAX_TAP_CELLS, viewTap, workPlaneAxis, workPlanePoint, type RenderAxis, type Vec3 } from '../lib/viewTap'
import { placeViewCursor, viewClickNow, viewTouchNow } from '../hooks/useViewTouch'
import { cellReaders, drawnOnly, drawnScale, fieldMatrix, fieldVisible } from './TerrainLayer'
import { NO_BLOOM_BLEND } from './shardFaces'
import { nearestTapClaim } from './TapTarget'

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
 * cursor can go to. `targets` are R3F's tap targets (its
 * `internal.interaction`): a shard nearer than any block under the finger
 * is where it points, its cell, as its own tap would put the cursor.
 */
export function aimViewTap(camera: Camera, canvas: HTMLElement, clientX: number, clientY: number, targets: ReadonlyArray<Object3D> = []): ViewTapAim | null {
  const s = useCyberspace.getState()
  const rect = canvas.getBoundingClientRect()
  if (!(rect.width > 0 && rect.height > 0)) return null
  ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1)
  ray.setFromCamera(ndc, camera)
  const axes = s.axes()
  const scale = s.scaleExp
  const origin = alignedOrigin(s.anchor, scale)
  const centre = aimCentres(s.cursor, origin, scale, axes).cell
  // Where the view centres, in whole cells off the cursor (useViewCentre): what a tap's reach and work plane go by.
  const vc = useViewCentre.getState()
  const near: Vec3 = [centre[0] + vc.right, centre[1] + vc.up, centre[2] + vc.out]
  const o: Vec3 = [ray.ray.origin.x, ray.ray.origin.y, ray.ray.origin.z]
  const d: Vec3 = [ray.ray.direction.x, ray.ray.direction.y, ray.ray.direction.z]

  // A shard under the finger (its tap target's own claim, as the click would judge it): the cell the finger's ray meets
  // its surface in, as its own tap puts the cursor there (owner, 2026-12-05: "tapping should always go to where you
  // tapped for the cursor not to the shard's origin"; scene/WorldShards.tsx shardAimAt).
  const claim = targets.length > 0 ? nearestTapClaim(ray, targets) : null
  const shardAt = claim ? (claim.object.userData.aimAt as ((r: Ray, c: Camera) => Position | null) | undefined)?.(ray.ray, camera) ?? null : null
  const onShard = (): ViewTapAim => ({ position: shardAt!, render: aimCentres(shardAt!, origin, scale, axes).cell, plane: null })

  // A block of your field under the finger, within reach of the cursor: the face's cell.
  let behindBlock = false
  const t = terrainSession
  if (t && fieldVisible(t, s.plane, drawnScale(), tvIsOn())) {
    fieldMatrix(t, axes, drawnScale(), field)
    inverse.copy(field).invert()
    from.set(o[0], o[1], o[2]).applyMatrix4(inverse)
    toward.set(o[0] + d[0], o[1] + d[1], o[2] + d[2]).applyMatrix4(inverse).sub(from)
    const camToCentre = Math.hypot(near[0] - o[0], near[1] - o[1], near[2] - o[2])
    const reach = Math.min(1024, (camToCentre + MAX_TAP_CELLS) * 2 ** drawnScale())
    const hit = raycast([from.x - 0.5, from.y - 0.5, from.z - 0.5], [toward.x, toward.y, toward.z], reach, drawnOnly(t, aimTest(cellReaders(t).blockAt, true)))
    if (hit) {
      const w = t.world.origin
      const position: Position = {
        x: w.x + BigInt(hit.cell[0] + hit.normal[0]),
        y: w.y + BigInt(hit.cell[1] + hit.normal[1]),
        z: w.z + BigInt(hit.cell[2] + hit.normal[2]),
      }
      const render = aimCentres(position, origin, scale, axes).cell
      // The block itself, how far from the eye: a shard nearer than it has the finger.
      const solid = aimCentres({ x: w.x + BigInt(hit.cell[0]), y: w.y + BigInt(hit.cell[1]), z: w.z + BigInt(hit.cell[2]) }, origin, scale, axes).cell
      const blockDistance = Math.hypot(solid[0] - o[0], solid[1] - o[1], solid[2] - o[2]) - 0.5
      if (shardAt && claim!.distance <= blockDistance) return onShard()
      behindBlock = true
      if (Math.hypot(render[0] - near[0], render[1] - near[1], render[2] - near[2]) <= MAX_TAP_CELLS) return { position, render, plane: null }
    }
  }
  if (shardAt && !behindBlock) return onShard()

  // Open space: the work plane through where the view centres (the cursor, unless flown or panned off it).
  camera.getWorldDirection(forward)
  const plane = workPlaneAxis([forward.x, forward.y, forward.z])
  const point = workPlanePoint(o, d, near, plane, MAX_TAP_CELLS)
  if (!point) return null
  const cells = cellsFrom(point, centre)
  return {
    position: cursorMovedBy(s.cursor, cells, axes, scale, moveStepOf(s)),
    render: [centre[0] + cells[0], centre[1] + cells[1], centre[2] + cells[2]],
    plane,
  }
}

/**
 * Whether the finger at (clientX, clientY) is on a tap target that opens something (a star, a coin, a message: one
 * with no `aimAt`), as its click would judge it. A press there that stays still, held or not, is a press on it: no
 * ghost, and the lift places no cursor (owner, 2026-12-07: "stars on starred coordinates can't be tapped"). An aim that
 * slid away, or points at one from 64px above the finger, places as any aim does.
 */
export function opensUnder(camera: Camera, canvas: HTMLElement, clientX: number, clientY: number, targets: ReadonlyArray<Object3D>): boolean {
  if (targets.length === 0) return false
  const rect = canvas.getBoundingClientRect()
  if (!(rect.width > 0 && rect.height > 0)) return false
  ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1)
  ray.setFromCamera(ndc, camera)
  const claim = nearestTapClaim(ray, targets)
  return claim !== null && !claim.object.userData.aimAt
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
    // Fingers held on the HUD (a NUDGE arrow, a button): a press on the scene meanwhile is a stray, and places nothing.
    const anyDown = (ev: Event): void => {
      const e = ev as PointerEvent
      if (e.pointerType !== 'touch' || (e.target instanceof Node && surface.contains(e.target))) return
      g.hudDown(e.pointerId)
      viewTap.pending = null
    }
    const anyUp = (ev: Event): void => { g.hudUp((ev as PointerEvent).pointerId) }
    const down = (ev: Event): void => {
      const e = ev as PointerEvent
      // A new touch (or a mouse press) forgets what the last one left, every finger it kept included (ViewTapGesture.down).
      if (e.isPrimary) { viewTap.pending = null; viewTap.aimed = false }
      // A mouse's left press is told from its drag by itself (lib/viewTap.ts MouseClickGesture): no grid, no ghost.
      if (e.pointerType !== 'touch') { if (e.isPrimary) g.reset(); if (e.pointerType === 'mouse') viewTap.mouse.down(e.clientX, e.clientY, e.button); return }
      if (!viewTouchNow()) { g.clear(); return }
      g.down(e.pointerId, e.clientX, e.clientY, stamp(e), e.isPrimary)
    }
    // The browser's long-press menu (Android Chrome) and callout (iOS Safari) would cut a held aim short.
    const menu = (e: Event): void => { if (viewTouchNow()) e.preventDefault() }
    const move = (ev: Event): void => {
      const e = ev as PointerEvent
      if (e.pointerType !== 'touch') return
      g.move(e.pointerId, e.clientX, e.clientY, stamp(e))
    }
    const up = (ev: Event): void => {
      const e = ev as PointerEvent
      // A mouse's click in VIEW leaves its cell waiting, as a finger's tap does (owner, 2026-12-18: "clicking somewhere
      // with the mouse does not put my cursor there. it should, just like tapping does"): a shard under it has the
      // click first (its own tap moves the cursor onto the cell it hit and offers its chip), else App.tsx places it.
      if (e.pointerType === 'mouse') {
        if (!viewTap.mouse.up(e.clientX, e.clientY, e.button, e.type === 'pointercancel') || !viewClickNow()) return
        const st = get()
        const aim = aimViewTap(st.camera, surface, e.clientX, e.clientY, st.internal.interaction)
        if (aim) viewTap.pending = aim.position
        return
      }
      if (e.pointerType !== 'touch') return
      const end = g.up(e.pointerId, e.clientX, e.clientY, stamp(e), e.type === 'pointercancel')
      if (!end || !viewTouchNow()) return
      const st = get()
      if (end === 'tap') {
        const aim = aimViewTap(st.camera, surface, e.clientX, e.clientY, st.internal.interaction)
        if (aim) viewTap.pending = aim.position
        return
      }
      // A held press that stayed on a star, a coin or a message is a press on it: its click opens it, no cursor moves.
      if (g.still && opensUnder(st.camera, surface, e.clientX, e.clientY, st.internal.interaction)) return
      // A held aim places where it pointed, over the finger (aimPoint), not under it.
      const lifted = aimPoint(e.clientX, e.clientY, true, surface.getBoundingClientRect().top)
      const held = aimViewTap(st.camera, surface, lifted.x, lifted.y, st.internal.interaction)
      if (!held) return
      // An aim places on the lift; the click that follows is no tap on what lies under the finger.
      viewTap.aimed = true
      placeViewCursor(held.position)
    }
    const blur = (): void => { g.reset(); viewTap.mouse.clear(); viewTap.pending = null }
    const hidden = (): void => { if (document.hidden) blur() }
    surface.addEventListener('pointerdown', down, { capture: true })
    surface.addEventListener('contextmenu', menu, { capture: true })
    // On the window in the capture phase, before anything on the page below it can stop a lift. A listener added to the
    // window earlier still runs first (lib/tapGuard.ts swallows a backdrop's lift there), so ViewTapGesture.down forgets
    // the HUD's fingers at the next lone press: a lift stopped even before these never leaves a finger held.
    window.addEventListener('pointerdown', anyDown, true)
    window.addEventListener('pointerup', anyUp, true)
    window.addEventListener('pointercancel', anyUp, true)
    window.addEventListener('lostpointercapture', anyUp, true)
    window.addEventListener('pointermove', move, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
    window.addEventListener('blur', blur)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      surface.removeEventListener('pointerdown', down, { capture: true })
      surface.removeEventListener('contextmenu', menu, { capture: true })
      window.removeEventListener('pointerdown', anyDown, true)
      window.removeEventListener('pointerup', anyUp, true)
      window.removeEventListener('pointercancel', anyUp, true)
      window.removeEventListener('lostpointercapture', anyUp, true)
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', up, true)
      window.removeEventListener('blur', blur)
      document.removeEventListener('visibilitychange', hidden)
      g.reset()
    }
  }, [gl, get])

  // The finger's mark while a held aim points above it: a cross at the finger, a dotted line up to the point aimed at.
  // A plain element on the page beside the canvas (under the HUD, no pointer), moved by the frame below.
  const mark = useMemo(() => {
    if (typeof document === 'undefined') return null
    const el = document.createElement('div')
    el.className = 'viewaim'
    el.setAttribute('aria-hidden', 'true')
    el.innerHTML = '<span class="viewaim__line"></span><span class="viewaim__cross"></span>'
    return el
  }, [])
  useEffect(() => {
    const host = gl.domElement?.parentElement
    if (!mark || !host) return
    host.appendChild(mark)
    return () => { mark.remove() }
  }, [gl, mark])

  useFrame((state) => {
    const g = viewTap.gesture
    g.tick(performance.now())
    // A finger still on a star, a coin or a message aims nowhere: no ghost, no cross (the lift opens it, above).
    const on = g.showing && viewTouchNow() && !(g.still && opensUnder(state.camera, gl.domElement, g.x, g.y, state.internal.interaction))
    const top = on && g.aiming ? gl.domElement.getBoundingClientRect().top : 0
    const p = aimPoint(g.x, g.y, on && g.aiming, top)
    const aim = on ? aimViewTap(state.camera, gl.domElement, p.x, p.y, state.internal.interaction) : null
    if (mark) {
      const lifted = on && g.aiming && p.y < g.y
      mark.style.display = lifted ? 'block' : 'none'
      if (lifted) {
        mark.style.left = `${g.x}px`
        mark.style.top = `${p.y}px`
        mark.style.height = `${g.y - p.y}px`
      }
    }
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

