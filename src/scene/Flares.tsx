/**
 * Flares.tsx - beacon flares in the scene (store/useFlares.ts holds them;
 * scene/flarePlume.ts draws one).
 *
 * Each flare shown (yours, from its fuse on; everyone else's burning, muted
 * ones left out) is a slim stick standing in its cell and, once its work is
 * done, its plume: a column of sparks a hundred gibsons tall with fog at its
 * foot, in its block's colour, and for the rare band a fan of light lines and
 * the block's own effect (lib/flare/flareLook.ts). While its work runs only
 * the lit fuse sputters at its foot. Nothing is said about it in the HUD.
 *
 * Drawn where it is in this plane and this sector, or nearer than
 * PLUME_NEAR across a sector's edge (lib/flare/flareView.ts); further off its
 * marker carries a thin line instead (hud/Targets.tsx). At most PLUMES_DRAWN
 * at once, the nearest. Tapping one spectates its lighter (store/flareView.ts spectateFlare).
 *
 * Heard as well as seen (lib/flare/flareSound.ts): near a lit flare, yours or
 * anyone's, a quiet crackling hum, louder the nearer you stand and silent
 * from HUM_RANGE gibsons, its level set four times a second from where you
 * are, or while you spectate from the avatar you watch (hearingFrom;
 * useFlareHum), never per frame; it fades out when the flare ends or you
 * walk away. Reduced motion stills the plume, never the sound.
 *
 * Every plume is five draws and a few uniforms a frame (its sparks and its
 * quads twice, split by the face stencil, flarePlume.ts blended). Only one near
 * enough to read (PLUME_NEAR) and on screen asks for every frame
 * (scene/flareFrames.ts, frameDriver viewBusy); any other holds still between
 * frames drawn for something else. Never under reduced motion, which holds
 * each still at a moment that shows it. None is drawn during the
 * first-arrival tutorial.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Group, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, Points, ShaderMaterial, type Camera } from 'three'
import { useFlares, shownFlares, type ShownFlare } from '../store/useFlares'
import { useCyberspace } from '../store/useCyberspace'
import { useMutes } from '../store/useMutes'
import { flareLook } from '../lib/flare/flareLook'
import { hearingFrom, nearestBurning, nearestFirst, plumeShown, within } from '../lib/flare/flareView'
import { dropPlume, notePlume, plumeOnScreen } from './flareFrames'
import { useTutorialHidesFlares } from '../store/useTutorial'
import { reducedMotionNow } from '../lib/reducedMotion'
import type { Position, ViewAxes } from '../lib/space'
import { ChronoClock, GenesisRig, Heartbeat, flareStickGeometry, chronoRings, plumePoints, plumeQuads, plumeUniforms, pointsMaterial, quadsMaterial, type PlumeUniforms } from './flarePlume'
import { glyphAtlas } from './glyphAtlas'
import { flareHum, humLevel } from '../lib/flare/flareSound'
import { headNow } from '../store/useTerrain'
import { drawnAnchor, drawnScale, originMatrix } from './TerrainLayer'
import { TapTarget } from './TapTarget'
import { spectateFlare } from '../store/flareView'

/** The most plumes drawn at once: the nearest. */
export const PLUMES_DRAWN = 8

/** A moment a still plume is held at, under reduced motion: its rings, glyphs and sparks all showing, Singularity's beam up. */
const STILL_T = 7.3

/** A seed from a flare's key: the same plume for the same flare everywhere. */
function seedOf(key: string): number {
  let h = 2166136261
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619)
  return h >>> 0
}

/** The flares drawn as plumes from `from` in `plane`: in reach, nearest first, at most PLUMES_DRAWN. */
export function plumesFrom(flares: readonly ShownFlare[], from: Position, plane: number): ShownFlare[] {
  return nearestFirst(flares.filter((f) => plumeShown(f.at, f.plane, from, plane)), from, PLUMES_DRAWN)
}

/** Pixels to a view unit at a distance of one, for the shaders' point sizes and line floors. */
function pxPerUnit(camera: Camera, heightPx: number): number {
  const fov = camera instanceof PerspectiveCamera ? camera.fov : 50
  return heightPx / (2 * Math.tan((fov * Math.PI) / 360))
}

function Plume({ flare, axes }: { flare: ShownFlare; axes: ViewAxes }): JSX.Element {
  const group = useRef<Group>(null)
  const look = flareLook(flare.block)
  const seed = seedOf(flare.key)
  const made = useMemo(() => {
    const u: PlumeUniforms = plumeUniforms(look, look.fx === 'static' ? glyphAtlas() : null)
    // Each drawn twice, off the tagged faces and over them, sharing geometry and uniforms (flarePlume.ts blended).
    const ptsGeo = plumePoints(look, seed)
    const quadsGeo = plumeQuads(look, seed)
    const pts = new Points(ptsGeo, pointsMaterial(u, 'off'))
    const ptsOver = new Points(ptsGeo, pointsMaterial(u, 'over'))
    const quads = new Mesh(quadsGeo, quadsMaterial(u, 'off'))
    const quadsOver = new Mesh(quadsGeo, quadsMaterial(u, 'over'))
    const can = new Mesh(flareStickGeometry(look.color), new MeshBasicMaterial({ vertexColors: true, toneMapped: false }))
    for (const o of [pts, ptsOver, quads, quadsOver, can]) { o.frustumCulled = false; o.raycast = () => {} }
    pts.renderOrder = ptsOver.renderOrder = 12
    quads.renderOrder = quadsOver.renderOrder = 11
    const heart = look.fx === 'heartbeat' ? new Heartbeat() : null
    const chrono = look.fx === 'echo' ? new ChronoClock(chronoRings(seed)) : null
    const gold = look.fx === 'genesis' ? new GenesisRig() : null
    return { u, pts, ptsOver, quads, quadsOver, can, heart, chrono, gold }
  }, [look, seed])
  useEffect(() => () => {
    made.pts.geometry.dispose(); (made.pts.material as ShaderMaterial).dispose(); (made.ptsOver.material as ShaderMaterial).dispose()
    made.quads.geometry.dispose(); (made.quads.material as ShaderMaterial).dispose(); (made.quadsOver.material as ShaderMaterial).dispose()
    made.can.geometry.dispose(); (made.can.material as MeshBasicMaterial).dispose()
  }, [made])
  // Out of the moving set once it is no longer drawn (scene/flareFrames.ts).
  useEffect(() => () => dropPlume(flare.key), [flare.key])
  const born = useRef(performance.now())
  const m = useMemo(() => new Matrix4(), [])
  useFrame((state) => {
    const g = group.current
    if (!g) return
    const zoom = drawnScale()
    originMatrix(flare.at, axes, zoom, m)
    g.matrix.copy(m)
    g.matrixWorldNeedsUpdate = true
    // Whether it moves on its own: near enough to read, and on screen (scene/flareFrames.ts).
    g.updateWorldMatrix(true, false)
    notePlume(flare.key, within(flare.at, drawnAnchor()), plumeOnScreen(g.matrixWorld, state.camera))
    const u = made.u
    const still = reducedMotionNow()
    const t = still ? STILL_T : (performance.now() - born.current) / 1000
    u.uTime.value = t
    u.uIntro.value = t
    u.uK.value = 2 ** -zoom
    u.uPx.value = pxPerUnit(state.camera, state.size.height * state.viewport.dpr)
    u.uMining.value = flare.mining ? 1 : 0
    if (!flare.mining) {
      if (made.heart) u.uPulse.value = made.heart.tick(t, u.uData.value)
      made.chrono?.tick(t, u.uData.value)
      made.gold?.tick(t, u.uData.value)
    }
  })
  return (
    <group ref={group} matrixAutoUpdate={false}>
      <primitive object={made.can} />
      <primitive object={made.pts} />
      <primitive object={made.ptsOver} />
      <primitive object={made.quads} />
      <primitive object={made.quadsOver} />
      {!flare.mining && <TapTarget px={44} at={[0.5, 30, 0.5]} onTap={() => spectateFlare(flare)} />}
    </group>
  )
}

/** How often the hum's level follows where you stand, ms. */
const HUM_EVERY_MS = 250

/** The burn's hum (lib/flare/flareSound.ts) while any flare is shown: its level from the nearest, set a few times a second. */
function useFlareHum(shown: readonly ShownFlare[]): void {
  const latest = useRef(shown)
  latest.current = shown
  const any = shown.some((f) => !f.mining)
  useEffect(() => {
    if (!any) { flareHum.set(0); return }
    const tick = (): void => {
      const ear = hearingFrom(useCyberspace.getState(), headNow())
      flareHum.set(humLevel(nearestBurning(latest.current, ear.at, ear.plane)))
    }
    tick()
    const timer = setInterval(tick, HUM_EVERY_MS)
    return () => { clearInterval(timer); flareHum.set(0) }
  }, [any])
  // Gone with the scene (TV, a reload of the view): silent at once.
  useEffect(() => () => flareHum.stop(), [])
}

/** Every flare in reach, drawn. */
export function Flares({ axes }: { axes: ViewAxes }): JSX.Element {
  const live = useFlares((s) => s.live)
  const own = useFlares((s) => s.own)
  const me = useCyberspace((s) => s.identity.pubkey)
  const plane = useCyberspace((s) => s.anchorPlane)
  const anchor = useCyberspace((s) => s.anchor)
  const muted = useMutes((s) => s.muted.pubkeys)
  const tutorial = useTutorialHidesFlares()
  // Which are near is worked out again as you move a long way, not per frame: a plume's own frame follows the anchor.
  // From the anchor this render is drawn against (the store's), never drawnAnchor(): the scene commits a new anchor
  // only after this render, so a jump (VIEW, SPECTATE, a hyperjump) read the old one, found nothing near, and nothing
  // asked again until the next 1024-gibson move (owner, 2026-12-11: the witness saw the chip but not the flare).
  const coarse = `${anchor.x >> 10n},${anchor.y >> 10n},${anchor.z >> 10n}`
  const shown = useMemo(() => tutorial ? [] : plumesFrom(shownFlares({ live, own }, me, muted, Math.floor(Date.now() / 1000)), anchor, plane),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [live, own, me, muted, plane, coarse, tutorial])
  useFlareHum(shown)
  return (
    <group name="beacon-flares">
      {shown.map((f) => <Plume key={f.key + (f.mining ? ':fuse' : '')} flare={f} axes={axes} />)}
    </group>
  )
}

/** Whether a flare is near enough that its plume reads: for tests and the HUD. */
export const nearFlare = within
