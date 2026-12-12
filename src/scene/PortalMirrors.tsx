/**
 * PortalMirrors.tsx - what portals add to the scene (DECK-0003 §1.20, §3.6):
 *
 * - the live view through a window: the scene drawn again, small and every
 *   third frame, from a camera at the far end that keeps your offset from
 *   the near end, so the window lines up with the world beyond the far end
 *   as a doorway does (rationed by portalRegistry.ts MIRROR; the shimmer
 *   otherwise);
 * - the name over a portal as you come near it: PORTAL · its name, white
 *   with a dark edge;
 * - a faint ring where you land after a portal's hop, for you alone, that
 *   fades in a couple of seconds. Nothing lasting is drawn at a destination:
 *   it is someone else's place (DECK-0003 §3.6).
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Frustum, Matrix4, Mesh, PerspectiveCamera, RingGeometry, MeshBasicMaterial, Sphere, WebGLRenderTarget, DoubleSide } from 'three'
import type { ViewAxes } from '../lib/space'
import { itemCentre, shardOrigin } from '../lib/space'
import { alignedOrigin, useCyberspace } from '../store/useCyberspace'
import { usePortals, ARRIVAL_MS, windowTop } from '../store/usePortals'
import { keepOutOfViews, MIRROR, mirrorFrame, ownOnly, pickLive, setNearOnScreen, shownInScene, windowsNow, type MirrorCandidate, type WindowEntry } from './portalRegistry'
import type { WorldPortal } from '../store/usePortals'
import { setWindowView } from './PortalWindow'
import { WorldLabel } from './WorldLabel'
import { PortalArrow } from './PortalArrow'
import { withEverySeam } from '../terrain/terrainMaterial'

/** A touch screen: the owner's phone gets the smaller budget. */
function touch(): boolean {
  try { return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches } catch { return false }
}

export function PortalMirrors({ axes }: { axes: ViewAxes }): JSX.Element {
  const gl = useThree((s) => s.gl)
  const phone = useMemo(touch, [])
  const max = phone ? MIRROR.maxLiveTouch : MIRROR.maxLive
  const size = phone ? MIRROR.sizeTouch : MIRROR.size
  const targets = useMemo(() => Array.from({ length: max }, () => new WebGLRenderTarget(size, size)), [max, size])
  useEffect(() => () => { for (const t of targets) t.dispose() }, [targets])
  const cam = useMemo(() => new PerspectiveCamera(), [])
  // Everything a frame needs, made once: a frame allocates nothing (review of #1013).
  const scratch = useMemo(() => ({
    frustum: new Frustum(), m: new Matrix4(), sphere: new Sphere(),
    wins: [] as WindowEntry[], cands: [] as MirrorCandidate[], live: [] as number[], shown: [] as boolean[], own: [] as boolean[],
    // Each window's offset to its far end, in render cells, worked out when the scene's origin, zoom, turn or portals change.
    offsets: new WeakMap<WindowEntry, { key: unknown; off: [number, number, number] | null }>(),
  }), [])
  const frame = useRef(0)

  useFrame((state) => {
    const { wins, cands, live, shown, own, offsets } = scratch
    wins.length = 0
    for (const w of windowsNow()) wins.push(w)
    if (wins.length === 0) { setNearOnScreen(0); return }
    frame.current++
    const camera = state.camera as PerspectiveCamera
    const cs = useCyberspace.getState()
    const portals = usePortals.getState().portals
    scratch.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    scratch.frustum.setFromProjectionMatrix(scratch.m)
    let near = 0
    let seen = 0
    for (let id = 0; id < wins.length; id++) {
      const w = wins[id]
      const g = w.mesh.geometry
      if (!g.boundingSphere) g.computeBoundingSphere()
      scratch.sphere.copy(g.boundingSphere!).applyMatrix4(w.mesh.matrixWorld)
      // A window in a hidden group (far culled, a shard not drawn) is not on screen, whatever its own flag says.
      const onScreen = shownInScene(w.mesh) && scratch.frustum.intersectsSphere(scratch.sphere)
      const distance = Math.max(0, scratch.sphere.center.distanceTo(camera.position) - scratch.sphere.radius)
      const close = onScreen && distance <= MIRROR.nearCells
      if (onScreen) seen++
      if (close) near++
      const c = cands[id] ?? (cands[id] = { id, distance: 0, onScreen: false, farEndInScene: false })
      c.id = id
      c.distance = distance
      c.onScreen = onScreen
      c.farEndInScene = close && farEnd(w, cs, portals, axes, offsets) !== null
    }
    // Every window on screen moves (its shimmer runs on continuous time): frames keep coming for it at any distance.
    setNearOnScreen(seen)
    // Nothing near and on screen: no view to draw, and nothing more to work out.
    const count = near === 0 ? 0 : pickLive(cands, wins.length, max, live)
    for (let id = 0; id < wins.length; id++) if (count === 0 || live.indexOf(id) < 0) setWindowView(wins[id].material, null)
    if (count === 0 || !mirrorFrame(frame.current)) return
    // Drawn without any window, so a view never looks into itself, and without
    // what is drawn for you alone (SELECT's arrow, the arrival ring); put back whatever happens.
    shown.length = 0
    for (const w of wins) { shown.push(w.mesh.visible); w.mesh.visible = false }
    own.length = 0
    for (let i = 0; i < ownOnly.length; i++) { own.push(ownOnly[i].visible); ownOnly[i].visible = false }
    const was = gl.getRenderTarget()
    try {
      for (let slot = 0; slot < count; slot++) {
        const w = wins[live[slot]]
        const off = offsets.get(w)!.off!
        cam.copy(camera, false)
        cam.position.set(camera.position.x + off[0], camera.position.y + off[1], camera.position.z + off[2])
        cam.quaternion.copy(camera.quaternion)
        cam.updateMatrixWorld()
        const target = targets[slot]
        gl.setRenderTarget(target)
        gl.clear()
        // Every seam drawn: the blocks' seamCut was worked out for the main camera, not this one (terrain/terrainMaterial.ts).
        withEverySeam(() => gl.render(state.scene, cam))
        setWindowView(w.material, target.texture)
      }
    } finally {
      gl.setRenderTarget(was)
      for (let i = 0; i < wins.length; i++) wins[i].mesh.visible = shown[i]
      for (let i = 0; i < own.length && i < ownOnly.length; i++) ownOnly[i].visible = own[i]
    }
  })

  return (
    <>
      <PortalNameLabel axes={axes} />
      <ArrivalRing axes={axes} />
      {/* SELECT: from the portal being placed to the cursor (scene/PortalArrow.tsx). */}
      <PortalArrow axes={axes} />
    </>
  )
}

/**
 * A window's offset to its far end, in render cells, or null when the far end
 * is not in the scene now (another plane, past the reach shards are drawn
 * at, or no portal for it). Kept per window until the scene's origin, zoom,
 * turn or the portals change, so a still frame works out nothing.
 */
function farEnd(w: WindowEntry, cs: ReturnType<typeof useCyberspace.getState>, portals: readonly WorldPortal[], axes: ViewAxes, kept: WeakMap<WindowEntry, { key: unknown; off: [number, number, number] | null }>): [number, number, number] | null {
  const held = kept.get(w)
  const key = held?.key as { anchor: unknown; scaleExp: number; plane: number; axes: ViewAxes; portals: unknown } | undefined
  if (held && key && key.anchor === cs.anchor && key.scaleExp === cs.scaleExp && key.plane === cs.anchorPlane && key.axes === axes && key.portals === portals) return held.off
  const p = w.item ? portals.find((x) => x.key === w.item) : undefined
  let off: [number, number, number] | null = null
  if (p && p.to.plane === cs.anchorPlane) {
    const origin = alignedOrigin(cs.anchor, cs.scaleExp)
    // From where the portal is drawn: its gibson's centre, or its low corner for "corner" (DECK-0003 §1.21), to where you land.
    const a = shardOrigin(p.at, origin, cs.scaleExp, axes, !!p.corner)
    const b = itemCentre(p.to.position, origin, cs.scaleExp, axes)
    if (Math.hypot(b[0], b[1], b[2]) <= MIRROR.destReachCells) off = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  }
  kept.set(w, { key: { anchor: cs.anchor, scaleExp: cs.scaleExp, plane: cs.anchorPlane, axes, portals }, off })
  return off
}

/** PORTAL · its name, over the window you are nearest, while you are near it. */
function PortalNameLabel({ axes }: { axes: ViewAxes }): JSX.Element | null {
  const near = usePortals((s) => s.offer ?? s.near)
  const portals = usePortals((s) => s.portals)
  const anchor = useCyberspace((s) => s.anchor)
  const scaleExp = useCyberspace((s) => s.scaleExp)
  const walker = useCyberspace((s) => (s.walking ? s.cursor : s.position))
  if (!near) return null
  const p = portals.find((x) => x.key === near.key)
  if (!p) return null
  const at = itemCentre(windowTop(p, walker), alignedOrigin(anchor, scaleExp), scaleExp, axes)
  const text = near.to.label ? `PORTAL · ${near.to.label}` : 'PORTAL'
  return <WorldLabel text={text} color="#ffffff" at={at} offsetPx={[0, 10]} px={13} align="center" />
}

/** A faint ring where a portal's hop landed you, fading out (yours alone, drawn nowhere else). */
function ArrivalRing({ axes }: { axes: ViewAxes }): JSX.Element | null {
  const arrival = usePortals((s) => s.arrival)
  const anchor = useCyberspace((s) => s.anchor)
  const anchorPlane = useCyberspace((s) => s.anchorPlane)
  const scaleExp = useCyberspace((s) => s.scaleExp)
  const geometry = useMemo(() => new RingGeometry(0.8, 1, 48), [])
  const material = useMemo(() => new MeshBasicMaterial({ color: '#7af3ff', transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true, toneMapped: false }), [])
  useEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
  const mesh = useRef<Mesh>(null)
  const shown = !!arrival && arrival.plane === anchorPlane && Date.now() - arrival.t <= ARRIVAL_MS
  // Yours alone: never drawn into a window's live view.
  useEffect(() => (shown && mesh.current ? keepOutOfViews(mesh.current) : undefined), [shown])
  useFrame(() => {
    const m = mesh.current
    if (!m || !arrival) return
    const t = (Date.now() - arrival.t) / ARRIVAL_MS
    if (t >= 1) { m.visible = false; return }
    m.visible = true
    const s = (0.5 + 2.5 * t) * 2 ** -scaleExp * 2
    m.scale.set(s, s, s)
    material.opacity = 0.6 * (1 - t)
  })
  if (!shown) return null
  const at = itemCentre(arrival.at, alignedOrigin(anchor, scaleExp), scaleExp, axes)
  return <mesh ref={mesh} geometry={geometry} material={material} position={at} rotation={[-Math.PI / 2, 0, 0]} frustumCulled={false} />
}
