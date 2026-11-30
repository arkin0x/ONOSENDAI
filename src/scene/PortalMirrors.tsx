/**
 * PortalMirrors.tsx - what portals add to the scene (DECK-0003 §1.19, §3.6):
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
import { Frustum, Matrix4, Mesh, PerspectiveCamera, RingGeometry, MeshBasicMaterial, Sphere, Vector3, WebGLRenderTarget, DoubleSide } from 'three'
import type { ViewAxes } from '../lib/space'
import { itemCentre } from '../lib/space'
import { alignedOrigin, useCyberspace } from '../store/useCyberspace'
import { usePortals, ARRIVAL_MS, windowTop } from '../store/usePortals'
import { MIRROR, chooseLive, mirrorFrame, setNearOnScreen, windowsNow, type MirrorCandidate } from './portalRegistry'
import { setWindowView } from './PortalWindow'
import { WorldLabel } from './WorldLabel'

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
  const scratch = useMemo(() => ({ frustum: new Frustum(), m: new Matrix4(), sphere: new Sphere(), v: new Vector3() }), [])
  const frame = useRef(0)

  useFrame((state) => {
    const wins = [...windowsNow()]
    if (wins.length === 0) { setNearOnScreen(0); return }
    frame.current++
    const camera = state.camera as PerspectiveCamera
    const cs = useCyberspace.getState()
    const origin = alignedOrigin(cs.anchor, cs.scaleExp)
    const portals = usePortals.getState().portals
    scratch.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    scratch.frustum.setFromProjectionMatrix(scratch.m)
    const cands: MirrorCandidate[] = []
    const offsets: Array<[number, number, number] | null> = []
    let near = 0
    wins.forEach((w, id) => {
      const g = w.mesh.geometry
      if (!g.boundingSphere) g.computeBoundingSphere()
      scratch.sphere.copy(g.boundingSphere!).applyMatrix4(w.mesh.matrixWorld)
      const onScreen = w.mesh.visible && scratch.frustum.intersectsSphere(scratch.sphere)
      const distance = Math.max(0, scratch.sphere.center.distanceTo(camera.position) - scratch.sphere.radius)
      if (onScreen && distance <= MIRROR.nearCells) near++
      const p = w.item ? portals.find((x) => x.key === w.item) : undefined
      let offset: [number, number, number] | null = null
      if (p && p.to.plane === cs.anchorPlane) {
        const a = itemCentre(p.at, origin, cs.scaleExp, axes)
        const b = itemCentre(p.to.position, origin, cs.scaleExp, axes)
        if (Math.hypot(...b) <= MIRROR.destReachCells) offset = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
      }
      offsets.push(offset)
      cands.push({ id, distance, onScreen, farEndInScene: offset !== null })
    })
    setNearOnScreen(near)
    const live = new Set(chooseLive(cands, max))
    wins.forEach((w, id) => { if (!live.has(id)) setWindowView(w.material, null) })
    if (live.size === 0 || !mirrorFrame(frame.current)) return
    // Drawn without any window, so a view never looks into itself.
    const shown = wins.map((w) => w.mesh.visible)
    for (const w of wins) w.mesh.visible = false
    const was = gl.getRenderTarget()
    let slot = 0
    for (const id of live) {
      const w = wins[id]
      const off = offsets[id]!
      cam.copy(camera)
      cam.position.set(camera.position.x + off[0], camera.position.y + off[1], camera.position.z + off[2])
      cam.quaternion.copy(camera.quaternion)
      cam.updateMatrixWorld()
      const target = targets[slot++]
      gl.setRenderTarget(target)
      gl.clear()
      gl.render(state.scene, cam)
      setWindowView(w.material, target.texture)
    }
    gl.setRenderTarget(was)
    wins.forEach((w, i) => { w.mesh.visible = shown[i] })
  })

  return (
    <>
      <PortalNameLabel axes={axes} />
      <ArrivalRing axes={axes} />
    </>
  )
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
  const material = useMemo(() => new MeshBasicMaterial({ color: '#7af3ff', transparent: true, depthWrite: false, side: DoubleSide, toneMapped: false }), [])
  useEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
  const mesh = useRef<Mesh>(null)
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
  if (!arrival || arrival.plane !== anchorPlane || Date.now() - arrival.t > ARRIVAL_MS) return null
  const at = itemCentre(arrival.at, alignedOrigin(anchor, scaleExp), scaleExp, axes)
  return <mesh ref={mesh} geometry={geometry} material={material} position={at} rotation={[-Math.PI / 2, 0, 0]} frustumCulled={false} />
}
