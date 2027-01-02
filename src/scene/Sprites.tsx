/**
 * Sprites.tsx - the wildlife of cyberspace, drawn (DECK-0011 §6, §10; sprites
 * v1, arkinox 2026-12-19), behind the Settings switch Sprites
 * (store/useLayers.ts).
 *
 * Each frame: the engine says which sprites are near the view and where each
 * centre is (lib/sprites spritesNear, exact, the same for everyone);
 * sprites/spriteField.ts turns them into lights for this zoom, each sprite's
 * flock run here (look only); sprites/spriteLights.ts adds the lights into a
 * small buffer and lays it over the scene, as the nebula's cloud is.
 *
 * The view is the window the nebula follows (useViewWindow NEBULA_FOLLOW_MS):
 * the cell at its middle is the engine's `at`, and 19 cells its width; sprites
 * are looked for round it, residents to 3 chunks and travellers to 6, and fade
 * in and out, by distance and by time, never at once. A sprite is met, not
 * mapped: those distances are the same at every zoom, and once they are under
 * three of the view's cells there is nothing to draw and nothing is asked.
 *
 * Off (the switch, an Earth or hyperspace view, Cyberspace TV) this is not
 * mounted: no frame callback, no buffer, nothing asked of the engine.
 *
 * A tap on a sprite offers its card (owner, 2026-12-19: "i want to be able to
 * tap on sprites to see something. probably a chip like shards"): one unseen
 * tap target for every light (`sprite-tap`, sprites/spriteTap.ts), the last
 * in line: it takes a tap only when nothing else under it would (a shard, a
 * person, a chest, a hyperjump block, a port dot), blocks in front hide it
 * (TapOccluder.tsx), and in MAIN it counts only for a real tap on the light
 * itself. It is judged on screen against the lights the last frame drew
 * (sprites/spritePick.ts), only when a pointer event casts a ray, never per
 * frame. The tap puts the sprite on the OPEN line (hud/spriteOffer.ts).
 * A mouse's click does the same by its own road (sprites/spritePress.ts,
 * owner, 2026-12-21), captured or free: a captured one is the middle of the
 * screen's, and in MAIN it is a sprite's only where it would mine nothing.
 *
 * Each kind has its own sound, heard from 48 gibsons of your avatar (further for a big one, and for a fast one far enough
 * to hear it coming) and the loudest few at once (owner, 2026-12-25 and 2027-01-01; lib/sprites/spriteSoundBank.ts): read off the frame drawn, a few times a second.
 *
 * Not here yet: its codex card, bookmarks, sightings and firsts.
 */

import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import type { Camera, Fog, InstancedBufferAttribute, Mesh, PerspectiveCamera, ShaderMaterial } from 'three'
import type { Plane } from 'cyberspace-core'
import { NEBULA_FOLLOW_MS, useViewWindow } from '../hooks/useViewWindow'
import { reducedMotionNow } from '../lib/reducedMotion'
import { noteMoving, worldNow } from '../lib/worldClock'
import { alignTo, stepFor, type Position, type ViewAxes } from '../lib/space'
import { markSceneTapHandled } from '../hooks/useCanvasTap'
import { offerSprite, spritesListed } from '../hud/spriteOffer'
import { SWARM_CLASS, SWARM_SIGHT, TRAIL_CLASS, TRAIL_SEEN_ID, TRAIL_SIGHT, WALL_CLASS, WALL_SIGHT } from '../lib/sprites/constants'
import { isTrailId } from '../lib/sprites/trailFollower'
import { stirColourOf } from '../lib/sprites/stirring'
import { CLASS_MAX, classReach, familyOf, spritesNear, T_CLASS_MAX, T_CLASS_MIN, travellerReach, viewWidth, type SpriteFrame, type SpriteView } from '../lib/sprites'
import { useCyberspace } from '../store/useCyberspace'
import { toolsRest } from '../store/followView'
import { useComposerBufferType } from './composerBudget'
import { QUAD } from './nebulaDraw'
import { SpriteField, type FieldOut, type FieldSprite, type FieldView } from './sprites/spriteField'
import { newBodyMeshes } from './sprites/bodyMeshes'
import { SpriteReactions, type ReactStage } from './sprites/reactionInputs'
import { shipFlight } from '../lib/ships/flight'
import { useHyperspace } from '../store/useHyperspace'
import { spriteTapTarget, type SpriteTapEvent } from './sprites/spriteTap'
import { SpriteNotice } from './sprites/spriteNotice'
import { noteDrawn } from './spriteNotices'
import { behindEarth } from './StopField'
import { installSpritePress } from './sprites/spritePress'
import { PICK_SPEED_MAX, type SpriteLights } from './sprites/spritePick'
import { blockOcclusion } from './TerrainLayer'
import { crossToy } from './toySpots'
import { lockSwallowedPress, lockWanted, mouseLocked } from '../hooks/useMouseLock'
import { virtualCursorOn } from '../hooks/virtualCursor'
import { terrainCursor } from '../lib/terrain/terrainCursor'
import { mainPlacing } from '../store/mainPlace'
import { cellInReach, terrainSession, useTerrain } from '../store/useTerrain'
import { terrainInput } from '../terrain/terrainInput'
import { installSpriteSoundGates, SpriteSoundBank } from '../lib/sprites/spriteSoundBank'
import type { HeardSprite } from '../lib/sprites/spriteSound'
import { avatarInFrame, SpriteHearing } from './sprites/spriteHearing'
import { disposeSpriteRig, drawSpriteBuffer, newSpriteRig, SPRITE_LAYER, SPRITE_ORDER, SPRITE_PRIORITY, spriteGeometry, spritesDirect, type SpriteRig } from './sprites/spriteLights'

/** The furthest zoom out at which any sprite is drawn: a traveller's 192 gibsons are three cells of 2^6 (lib/sprites travellerReach). Residents stop at 2^5. */
export const SPRITES_MAX_SCALE = 6

/**
 * How far off sprites are seen, in render cells from the middle of the view: three chunks at the closest zoom
 * (arkinox, 2026-12-19: "be seen from a few chunks away"). Each class is looked for out to four times its own
 * range, or SPRITES_NEAR_GIBSONS if that is further, and no further than this (lib/sprites classReach); and each
 * goes out with distance toward the end of its own reach (spriteField rangeFade). It was half the view's 19 cells,
 * under a third of a chunk, where a sprite came in at full light.
 */
export const SPRITES_RANGE_CELLS = 96
/**
 * Every resident within this many gibsons of the middle of the view is looked for, whatever its class and whatever the
 * zoom, while that is at least three of the view's cells (zooms 2^0 to 2^5): three chunks. With sprites as rare as
 * they are, the one a few chunks off is the one there is to see, and §10's rule alone (a class under a quarter of the view is not drawn) hid every homebody from
 * zoom 2^1 out. Far and small it is one faint glow (spriteField SMALL_BODY).
 */
export const SPRITES_NEAR_GIBSONS = 96

const AXIS = { x: 0, y: 1, z: 2 } as const
/** How often the sprites near you are heard again, seconds. */
const HEAR_EVERY_S = 0.1

/**
 * What the engine is asked: the gibson at the low corner of the cell the window is centred on, the plane, and the
 * view's width in gibsons. Null at a zoom where no class is drawn.
 */
export function spriteView(anchor: Position, scaleExp: number, axes: ViewAxes, right: number, up: number, out: number, plane: Plane): SpriteView | null {
  if (!(scaleExp >= 0 && scaleExp <= SPRITES_MAX_SCALE)) return null
  const step = stepFor(scaleExp)
  const at: Position = { x: alignTo(anchor.x, scaleExp), y: alignTo(anchor.y, scaleExp), z: alignTo(anchor.z, scaleExp) }
  const put = (a: ViewAxes['right'], n: number): void => {
    at[a.axis] += BigInt(Number.isFinite(n) ? Math.round(n) : 0) * step * BigInt(a.dir)
  }
  put(axes.right, right)
  put(axes.up, up)
  put(axes.out, out)
  // A window past the low end of an axis is clamped by the engine's own boxes; a negative gibson names nothing.
  if (at.x < 0n) at.x = 0n
  if (at.y < 0n) at.y = 0n
  if (at.z < 0n) at.z = 0n
  return { at, plane, width: viewWidth(scaleExp), range: SPRITES_RANGE_CELLS * 2 ** scaleExp, near: SPRITES_NEAR_GIBSONS, travellers: travellersFrom(scaleExp) }
}

/** How far travellers are looked for from the low corner of the view's middle cell: their reach from its middle, and the cell. 0 past the zoom that draws them. */
function travellersFrom(scaleExp: number): number {
  const reach = travellerReach(viewWidth(scaleExp))
  return reach > 0 ? reach + 2 ** scaleExp : 0
}

/** How far class n is looked for in a view, gibsons from the middle of its middle cell, and so what it fades out toward: a resident's classReach, a traveller's one distance. */
export function reachOf(n: number, view: SpriteView): number {
  // The landfall swarm is seen from SWARM_SIGHT whatever the zoom: one in all of cyberspace, met where it is.
  if (n === SWARM_CLASS) return SWARM_SIGHT
  if (n === WALL_CLASS) return WALL_SIGHT
  if (n === TRAIL_CLASS) return TRAIL_SIGHT
  if (n >= T_CLASS_MIN) return travellerReach(view.width)
  return n <= CLASS_MAX ? classReach(n, view.width, view.range, view.near) : 0
}

/** What the browser checks read and set, in development only. */
interface SpritesHook {
  /** Sprites from somewhere other than the engine (a capture's own). */
  source: ((view: SpriteView) => SpriteFrame) | null
  /** The comet tail on fast lights. */
  tails: boolean
  /** The designed bodies (off: every sprite its lights, to time one against the other). */
  bodies?: boolean
  /** The wall clock, ms, in place of the world's (a check's own, to hold a Stirring's cells at a moment). */
  wallMs?: () => number
  /** How sprites react to you (off: drawn on the agreed path alone). With `source` set, off unless true. */
  reactions?: boolean
  /** Who follows you now, longest first. */
  followers?: () => string[]
  /** Where you were last read, in the frame's gibsons. */
  me?: () => { x: number; y: number; z: number } | null
  /** Stands in for you, your hops and your afterburner, so a check can show feeding, flying alongside and the scatter. */
  stage?: ReactStage | null
  /** The buffer in use, so a check can time its draw alone. */
  rig: SpriteRig | null
  stats: { state: string; count: number; sprites: number; lights: number; instances: number; tails: number; streaks: number; fading: number; simMs: number; frames: number; direct: boolean; bodies?: number }
}

let hook: SpritesHook | null = null
function devHook(): SpritesHook | null {
  if (!import.meta.env.DEV || typeof window === 'undefined') return null
  if (!hook) {
    hook = { source: null, tails: true, rig: null, stats: { state: '', count: 0, sprites: 0, lights: 0, instances: 0, tails: 0, streaks: 0, fading: 0, simMs: 0, frames: 0, direct: false } }
    ;(window as unknown as { __sprites?: SpritesHook }).__sprites = hook
  }
  return hook
}

/** In development, `?spritesdirect` draws with no buffer, as a browser without float buffers does. */
function forceDirect(): boolean {
  try { return import.meta.env.DEV && typeof location !== 'undefined' && new URLSearchParams(location.search).has('spritesdirect') } catch { return false }
}

/** The lights mesh rewrites its vertices every frame by design: they do not count as the view moving (lib/frameGate). */
const AMBIENT = { ambientGeometry: true }
const OPTIONS = { reduced: false, tails: true, sinceBlockS: 1e6, noBodies: false, wallMs: 0 }
/** When the newest block last changed, performance seconds (the Corona's burst): long ago until one comes while the page is open. */
let tipAt = -1e6
let tipSeen: number | null = null
const noteTip = (h: number | null): void => { if (h !== null && tipSeen !== null && h > tipSeen) tipAt = performance.now() / 1000; if (h !== null) tipSeen = h }
const noRaycast = (): void => {}
/** The engine's list the offer was last checked against, when it drew none. */
const NONE: unknown = []
const tapMain = (): boolean => useTerrain.getState().active
// A trail follower has no id of its own (lib/sprites/trailFollower.ts): its tap offers the kind's card.
const offerTapped = (s: FieldSprite): void => {
  const trail = isTrailId(s.id)
  // A Stirring has no id of its own: its card is the kind's, in its colour, and says when it follows your own trail.
  const stir = trail && s.digest ? { colour: stirColourOf(s.digest[30]).id, own: (s as { own?: boolean }).own === true, id: s.id } : undefined
  offerSprite({ id: trail ? TRAIL_SEEN_ID : s.id, family: s.family ?? familyOf(s.hardness), kindId: s.kindId, side: s.side, hardness: s.hardness, hue: s.hue, ...(stir ? { stir } : {}) })
}

/** Whether the mouse was captured as the press now on the scene landed: GO lets it go at the press (hooks/useMouseLock.ts). */
const pressCaptured = (): boolean => mouseLocked() || lockSwallowedPress()

/**
 * Whether a mouse's press now is something else's before any sprite's (sprites/spritePress.ts): a card's, worked by the
 * drawn cursor; a placement's, its cards up over MAIN; and with the mouse captured in MAIN, the block at the cross it
 * mines, a prize toy there, or LAUNCH (TerrainView.tsx terrainPointer, which has had the press by now, swallows it).
 * Behind you in VIEW, and until the camera is back in your eye, a captured mouse has no cross to point with
 * (store/followView.ts toolsRest): its press is no sprite's.
 */
export function spritePressBusy(captured: boolean): boolean {
  if (virtualCursorOn() || mainPlacing()) return true
  if (captured && toolsRest()) return true
  if (!captured || !tapMain()) return false
  const s = terrainSession, hit = terrainCursor.hit
  return terrainInput.swallowTap || (!!s && !!hit && cellInReach(s, hit.cell)) || crossToy() !== null
}

/** Whether a mouse's free press now mines when it is let go: MAIN, where no mode's claim takes the mouse back at the press instead. */
const pressMines = (captured: boolean): boolean => !captured && tapMain() && !lockWanted()

/** A sprite has the captured press in MAIN: it has nothing to mine, so TERRAIN does not say the block behind is out of reach. */
function spritePressed(captured: boolean): void {
  if (captured && tapMain() && terrainInput.action?.kind === 'mine' && terrainInput.action.at === null) terrainInput.action = null
}

export function Sprites({ axes }: { axes: ViewAxes }): JSX.Element {
  const win = useViewWindow(NEBULA_FOLLOW_MS)
  const anchor = useCyberspace((s) => s.anchor)
  const scaleExp = useCyberspace((s) => s.scaleExp)
  const plane = useCyberspace((s) => s.anchorPlane)
  const type = useComposerBufferType()
  const lightsRef = useRef<Mesh>(null)
  const compositeRef = useRef<Mesh>(null)
  const floorRef = useRef<Mesh>(null)

  // Where a sprite is comes from the world clock, so the device's is measured against it while any may be drawn, as for
  // an animated shard (animMotion.ts): 30 seconds out is hundreds of gibsons on a fast one.
  useEffect(() => { noteMoving(1); return () => noteMoving(-1) }, [])

  const right = Number.isFinite(win.right) ? Math.round(win.right) : 0
  const up = Number.isFinite(win.up) ? Math.round(win.up) : 0
  const out = Number.isFinite(win.out) ? Math.round(win.out) : 0
  // anchor.x/y/z stand in for the anchor, whose identity changes with every landing.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const view = useMemo(() => spriteView(anchor, scaleExp, axes, right, up, out, plane), [anchor.x, anchor.y, anchor.z, scaleExp, axes, right, up, out, plane])

  const geometry = useMemo(() => spriteGeometry(), [])
  const rig = useMemo(() => newSpriteRig(type, spritesDirect(type) || forceDirect()), [type])
  useEffect(() => () => disposeSpriteRig(rig), [rig])
  useEffect(() => () => geometry.dispose(), [geometry])
  const field = useMemo(() => new SpriteField(), [])
  const reactions = useMemo(() => new SpriteReactions(), [])
  // The designed bodies, one mesh a design, drawn in the world at full resolution (sprites/bodyMeshes.ts).
  const bodies = useMemo(() => newBodyMeshes(type), [type])
  useEffect(() => () => bodies.dispose(), [bodies])
  useEffect(() => { noteTip(useHyperspace.getState().tipHeight); return useHyperspace.subscribe((st) => noteTip(st.tipHeight)) }, [])
  // The bodies' clock: still with reduced motion, where it stood.
  const bodyClock = useRef(0)
  const notice = useMemo(() => new SpriteNotice(), [])
  // The sprites near you, heard (lib/sprites/spriteSoundBank.ts): silent the moment a gate shuts, and when this goes.
  const sounds = useMemo(() => new SpriteSoundBank(), [])
  useEffect(() => installSpriteSoundGates(sounds), [sounds])
  const hearing = useMemo(() => ({ at: -1, me: { x: 0, y: 0, z: 0 }, right: [1, 0, 0], heard: [] as HeardSprite[], kinds: new Set<string>(), ears: new SpriteHearing() }), [])
  const buffers = useMemo<FieldOut>(() => ({
    head: (geometry.getAttribute('aHead') as InstancedBufferAttribute).array as Float32Array,
    tail: (geometry.getAttribute('aTail') as InstancedBufferAttribute).array as Float32Array,
    look: (geometry.getAttribute('aLook') as InstancedBufferAttribute).array as Float32Array,
    seed: (geometry.getAttribute('aSeed') as InstancedBufferAttribute).array as Float32Array,
  }), [geometry])
  // The frame's view, rewritten in place.
  const fv = useMemo<{ cell: number; axis: [number, number, number]; dir: [number, number, number]; matrix: ArrayLike<number>; eye: [number, number, number]; forward: [number, number, number]; pxPerUnit: number; reach: Float64Array }>(
    () => ({ cell: 1, axis: [0, 1, 2], dir: [1, 1, 1], matrix: [], eye: [0, 0, 0], forward: [0, 0, -1], pxPerUnit: 1, reach: new Float64Array(T_CLASS_MAX + 1) }), [])
  // How far each class is looked for at this zoom: what its sprites fade out toward.
  useLayoutEffect(() => {
    for (let n = 0; n <= T_CLASS_MAX; n++) fv.reach[n] = view ? reachOf(n, view) : 0
  }, [fv, view])
  const last = useRef<number | null>(null)
  // The engine's list the offer was last checked against (hud/spriteOffer.ts spritesListed).
  const listed = useRef<unknown>(null)
  useEffect(() => () => spritesListed(null), [])

  // The tap target (see the head, and sprites/spriteTap.ts): one ray's answer, the light nearest it on screen among
  // those the last frame drew.
  const get = useThree((st) => st.get)
  const target = useMemo(() => spriteTapTarget({
    count: () => geometry.instanceCount,
    head: buffers.head,
    look: buffers.look,
    tail: buffers.tail,
    matrix: () => lightsRef.current?.matrixWorld.elements ?? null,
    spriteOf: (k) => field.spriteOf(k),
    view: get,
    main: tapMain,
    hidden: behindEarth,
  }), [get, geometry, field, buffers])
  // A mouse's click (sprites/spritePress.ts).
  const axesNow = useRef(axes)
  axesNow.current = axes
  useEffect(() => {
    const lights: SpriteLights = {
      head: buffers.head, look: buffers.look, tail: buffers.tail, n: 0, m: [],
      spriteOf: (k) => field.spriteOf(k),
      // From the world's axes, in gibsons, to the field's own cells.
      velocityOf: (k, out) => {
        field.velocityOf(k, out)
        const x = out[0], y = out[1], z = out[2]
        const share = Math.min(1, PICK_SPEED_MAX / Math.max(Math.hypot(x, y, z), 1e-6)) / fv.cell
        for (let i = 0; i < 3; i++) out[i] = (fv.axis[i] === 0 ? x : fv.axis[i] === 1 ? y : z) * fv.dir[i] * share
      },
    }
    return installSpritePress(window, {
      view: get,
      lights: () => {
        const mesh = lightsRef.current
        if (!mesh) return null
        lights.n = geometry.instanceCount
        lights.m = mesh.matrixWorld.elements
        return lights
      },
      captured: pressCaptured,
      busy: spritePressBusy,
      mines: pressMines,
      brief: tapMain,
      blocks: (ray) => blockOcclusion(terrainSession, axesNow.current, ray),
      hidden: behindEarth,
      pressed: spritePressed,
      taken: (s) => { offerTapped(s); markSceneTapHandled() },
    })
  }, [get, geometry, field, buffers, fv])
  const tap = useMemo(() => {
    const click = target.click(offerTapped, markSceneTapHandled)
    return (e: ThreeEvent<MouseEvent>): void => click(e as unknown as SpriteTapEvent)
  }, [target])

  useLayoutEffect(() => {
    lightsRef.current?.layers.set(rig.direct ? 0 : SPRITE_LAYER)
    if (floorRef.current) floorRef.current.visible = false
  }, [rig])

  useFrame((state) => {
    const mesh = lightsRef.current, composite = compositeRef.current
    if (!mesh || !composite) return
    const dev = devHook()
    const t0 = dev ? performance.now() : 0
    const t = performance.now() / 1000
    const dt = last.current === null ? 0 : Math.min(0.25, Math.max(0, t - last.current))
    last.current = t

    // One wall clock for the engine's frame and the field's (a Stirring's cells, lib/sprites/stirring.ts).
    const wallMs = dev?.wallMs ? dev.wallMs() : worldNow() * 1000
    const frame = view ? (dev?.source ? dev.source(view) : spritesNear(view, wallMs)) : null
    // A new list from the engine (a new block, a new place, another zoom): an offered sprite no longer in it goes, and
    // so at a zoom where none is drawn, and when the engine's answer is that none is near. While the engine waits for
    // an answer the offer waits with it.
    if (!view) { if (listed.current !== null) { listed.current = null; spritesListed(null) } }
    else if (frame && frame.count > 0) { if (frame.sprites !== listed.current) { listed.current = frame.sprites; spritesListed(frame.sprites) } }
    else if (frame && frame.state !== 'waiting' && listed.current !== NONE) { listed.current = NONE; spritesListed(null) }
    let n = 0
    if (frame && frame.count > 0) {
      const cam = state.camera as PerspectiveCamera
      mesh.updateWorldMatrix(true, false)
      fv.cell = 2 ** scaleExp
      fv.axis[0] = AXIS[axes.right.axis]; fv.axis[1] = AXIS[axes.up.axis]; fv.axis[2] = AXIS[axes.out.axis]
      fv.dir[0] = axes.right.dir; fv.dir[1] = axes.up.dir; fv.dir[2] = axes.out.dir
      fv.matrix = mesh.matrixWorld.elements
      const e = cam.matrixWorld.elements
      fv.eye[0] = e[12]; fv.eye[1] = e[13]; fv.eye[2] = e[14]
      // The way it looks: its -Z.
      { const l = Math.hypot(e[8], e[9], e[10]) || 1; fv.forward[0] = -e[8] / l; fv.forward[1] = -e[9] / l; fv.forward[2] = -e[10] / l }
      // Device pixels a world unit covers at a depth of one: half the view's height over the tangent of half its angle.
      fv.pxPerUnit = state.size.height * state.viewport.dpr * 0.5 * cam.projectionMatrix.elements[5]
      OPTIONS.reduced = reducedMotionNow()
      OPTIONS.tails = dev ? dev.tails : true
      OPTIONS.noBodies = dev ? dev.bodies === false : false
      OPTIONS.sinceBlockS = t - tipAt
      OPTIONS.wallMs = wallMs
      buffers.bodies = bodies.batches
      // Drawn as you see them: each moved by how it reacts to you and those near (look only, DECK-0011 §6.1); the
      // engine's frame, which cards, WATCH and sightings read, is never changed.
      // A capture's own sprites (dev.source) are drawn on their path alone unless a check asks for reactions.
      const drawnFrame = view && !OPTIONS.reduced && (dev ? (dev.source ? dev.reactions === true : dev.reactions !== false) : true)
        ? reactions.step(frame, view.at, view.plane, fv, t, dt, t * 1000, shipFlight.burn, dev?.stage)
        : frame
      n = field.fill(drawnFrame, fv as FieldView, t, dt, OPTIONS, buffers)
      noteDrawn(notice, t, n, field, buffers, mesh, axes, state, reactions.away)
      if (t - hearing.at >= HEAR_EVERY_S) {
        hearing.at = t
        hearing.right[0] = e[0]; hearing.right[1] = e[1]; hearing.right[2] = e[2]
        if (avatarInFrame(fv, hearing.me, t * 1000)) {
          hearing.ears.hear(drawnFrame, fv, hearing.me, hearing.right, hearing.heard, t, hearing.kinds)
          sounds.prefetch(hearing.kinds)
          sounds.update(hearing.heard)
        } else sounds.update([])
      }
    } else if (t - hearing.at >= HEAR_EVERY_S) {
      hearing.at = t
      sounds.update([])
    }
    if (n > 0 || geometry.instanceCount > 0) {
      const g = geometry.attributes as Record<string, InstancedBufferAttribute>
      g.aHead.needsUpdate = true
      g.aTail.needsUpdate = true
      g.aLook.needsUpdate = true
      g.aSeed.needsUpdate = true
      geometry.instanceCount = n
    }
    drawSpriteBuffer(rig, state.gl, state.camera, mesh, composite, n, state.scene.fog as Fog | null, floorRef.current)
    if (n === 0) for (const b of bodies.batches.values()) b.n = 0
    if (!OPTIONS.reduced) bodyClock.current += dt
    const fog = state.scene.fog as Fog | null
    bodies.update({
      camera: state.camera, width: state.size.width * state.viewport.dpr, height: state.size.height * state.viewport.dpr, dpr: state.viewport.dpr,
      pxPerUnit: fv.pxPerUnit, t: bodyClock.current, fog: fog && 'near' in fog ? { near: fog.near, far: fog.far } : null,
    })
    if (dev) {
      const st = dev.stats
      st.state = frame ? frame.state : 'far'
      st.count = frame ? frame.count : 0
      st.sprites = n > 0 ? field.sprites : 0; st.lights = n > 0 ? field.lights : 0; st.instances = n; st.tails = n > 0 ? field.tails : 0; st.streaks = n > 0 ? field.streaks : 0; st.fading = n > 0 ? field.fading : 0
      st.direct = rig.direct
      st.bodies = n > 0 ? field.bodies : 0
      dev.rig = rig
      dev.followers = () => reactions.followers()
      dev.me = () => reactions.lastMe()
      st.frames++
      st.simMs += performance.now() - t0
    }
  }, SPRITE_PRIORITY)

  // Shown in the view the buffer was drawn for and nowhere else (a portal's camera sees nothing of it).
  const onBeforeRender = useMemo(() => (_r: unknown, _s: unknown, camera: Camera, _g: unknown, material: unknown): void => {
    const m = material as ShaderMaterial | undefined
    if (m?.uniforms?.uOn) m.uniforms.uOn.value = camera === rig.drawnFor ? 1 : 0
  }, [rig])

  return (
    <>
    <primitive object={bodies.group} />
    <group position={[right, up, out]}>
      {rig.floor && <mesh ref={floorRef} geometry={geometry} material={rig.floor} frustumCulled={false} renderOrder={SPRITE_ORDER - 0.01} visible={false} raycast={noRaycast} userData={AMBIENT} name="sprite-floor" />}
      <mesh ref={lightsRef} geometry={geometry} material={rig.lights} frustumCulled={false} renderOrder={SPRITE_ORDER} raycast={noRaycast} userData={AMBIENT} name="sprite-lights" />
      <mesh ref={compositeRef} geometry={QUAD} material={rig.composite} frustumCulled={false} renderOrder={SPRITE_ORDER} visible={false} raycast={noRaycast} onBeforeRender={onBeforeRender} name="sprite-composite" />
      {/* Never drawn, only raycast (R3F raycasts an object whatever its `visible`): the tap target of every light. */}
      <mesh name="sprite-tap" raycast={target.raycast} onClick={tap} visible={false} frustumCulled={false} userData={target.userData} />
    </group>
    </>
  )
}
