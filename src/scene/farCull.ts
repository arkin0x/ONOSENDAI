/**
 * farCull.ts: a world shard too small on screen to be anything is not drawn;
 * one dot is drawn in its place (owner, 2026-11-28: HOP at 2^14 near the Block
 * 101 town crawled, every shard in the town drawn in full while the whole
 * town was a few pixels across).
 *
 * Each frame, one pass over every world shard (WorldShards and WorldSeeds,
 * through PlacedShard) works out how many pixels its bounding sphere spans on
 * screen, from where the camera is now, and hides what it draws below
 * HIDE_BELOW_PX, showing it again only above SHOW_ABOVE_PX, so a shard right
 * at the line never flickers. The sphere is the shard's own reach (WorldShards
 * shardReach), widened by its glow's radius (a glow reaches past its points,
 * DECK-0003 §1.16), and for a shard that places objects, by the box its drawn
 * group measures (TapTarget's box), since a placed object can be far larger
 * than its parent.
 *
 * The far cull in WorldShards (drawableShards) is a bound that holds at any
 * camera distance, so it assumes the camera as near as anything is drawn, and
 * it never touches a shard with placed objects. This one asks the live camera.
 *
 * Never hidden: the shard EDIT is moving, the tutorial's own shards, and a
 * shard being born (decoding in), whose animation is the point.
 *
 * A hidden world shard (WorldShards; `glint`) is drawn as one glint in its
 * own colour (the mean of its vertices'), from the frame it is hidden
 * (FarShardGlints.tsx; owner, 2026-12-17: "the shards are too small to draw
 * at 2^14"): the glints find who came and went when `glintsChanged` says the
 * set moved, and keep a slot each. A hidden seed (WorldSeeds) is drawn as one
 * dot, as every hidden shard was before; the dots are one points draw
 * (FarShardDots.tsx), rebuilt only when the set of dotted seeds changes.
 * DECK-0003 §1.15 asks a reader to keep every point visible; a glint or a dot
 * for a shard under two pixels keeps it in sight.
 *
 * Between full detail and the dot, a ladder by the same measure (owner,
 * 2026-11-30: "at 2^15 zoom the framerate is unaffected, but at any zoom below
 * that to 2^7 has a noticeable slowdown when the block 101 city is in the
 * viewport"). The dot only helped where every shard was under two pixels; a
 * town of kit pieces a few to a few dozen pixels each still drew every face
 * and a vertex dot at every corner of every face, three times the points of
 * its faces, all of them specks. So each shard takes one of four forms by its
 * sphere's radius on screen, each line with a gap between going down and
 * coming back (hysteresis), so a camera easing at a line never flickers:
 *
 * - FULL, over LITE_SHOW_PX: as it always was.
 * - LITE, under LITE_BELOW_PX: its faces and lines, without the vertex dots
 *   under a solid or lined shard (ShardMesh tags them `lodDetail`). A POINTS
 *   shard's points are its shape and stay, as does a glow.
 * - BOX, under BOX_BELOW_PX: a solid, opaque, still shard with no placed
 *   objects and no glow (boxableShard) is drawn as its drawn box in its own
 *   colour (the area-weighted mean of its faces'), every one of them in one
 *   instanced draw (FarShardDots.tsx). Anything else skips this rung.
 * - DOT, under HIDE_BELOW_PX: one dot, as above.
 *
 * Going from LITE to BOX the box fades in over the shard and the shard goes
 * when it is whole; coming back the shard is there at once and the box fades
 * away round it (BOX_FADE_MS, a dither, so nothing is sorted or blended).
 *
 * Below FULL a shard's own per-frame work sleeps (lodSleeps): its point
 * materials are not sized and its billboards and halos are not synced while
 * they are not drawn.
 *
 * A frame allocates nothing: the entries are kept in an array, the box and
 * the dot list are reused.
 */

import { Box3, type Object3D } from 'three'
import { drawnOpacity, type ShardModel } from 'sno-core/shards'
import { SHARD_DECODE_MS } from '../lib/decode'
import { animOf } from '../lib/anim'
import { pointLookOf, unseenObject } from '../lib/pointLook'
import { drawnByMark, isGuideAuthor, passesTaps } from '../tutorial/guideBags'

/** Under this many pixels of radius on screen, a shown shard is hidden. */
export const HIDE_BELOW_PX = 1
/** Over this many pixels of radius on screen, a hidden shard is shown again. */
export const SHOW_ABOVE_PX = 2
/** How many never-measured shards with placed objects have their drawn box measured in one frame (one measured one more, in turn). */
export const MEASURE_PER_FRAME = 2
/** How many boxable shards have their drawn box measured in one frame, before they may be drawn as one: a few objects each, so many at once. */
export const BOX_MEASURE_PER_FRAME = 16

/** The forms a shard takes, nearest to farthest (the ladder above). */
export const TIER_FULL = 0
export const TIER_LITE = 1
export const TIER_BOX = 2
export const TIER_DOT = 3
export type Tier = typeof TIER_FULL | typeof TIER_LITE | typeof TIER_BOX | typeof TIER_DOT

/** Under this many pixels of radius on screen, a FULL shard goes LITE. */
export const LITE_BELOW_PX = 24
/** Over this many, a LITE (or farther) shard is FULL again. */
export const LITE_SHOW_PX = 32
/** Under this many, a boxable shard is drawn as its box. */
export const BOX_BELOW_PX = 8
/** Over this many, a boxed (or dotted) shard is drawn as itself again. */
export const BOX_SHOW_PX = 11

/** How long a box takes to fade in over its shard, or away round it. */
export const BOX_FADE_MS = 160
/** The fade in whole steps (a whole number in a field allocates nothing): the box's share is steps over this. */
export const BOX_FADE_STEPS = 16

/** One world shard as the pass sees it. PlacedShard keeps the fields current. */
export interface FarCullEntry {
  key: string
  /** Who put it there: the bag's signer (the tutorial's guide, for its shards). */
  container?: string
  /** What the pass hides and shows: the shard's drawing, under its positioned group. */
  group: Object3D | null
  /** The positioned group: where the shard is, and whether it is drawn at all (hidden past the reach, or drawn by a tutorial mark). */
  at: Object3D | null
  /** What the shard draws, measured for its placed objects. */
  drawn: Object3D | null
  shard: ShardModel | null
  /** Render units per model unit. */
  scale: number
  /** Its own reach plus its glow's radius, in model units (WorldShards farCullUnits). */
  ownUnits: number
  /** It places objects: measured from its drawn box, and never hidden until measured once. */
  places: boolean
  /** The furthest its drawn box has reached from its centre, in model units: only grows, until its model changes. */
  measuredUnits: number
  measured: boolean
  moving: boolean
  /** performance.now() when it was found (its decode), if it was. */
  birth: number | undefined
  /**
   * Its dot's width in steps of DOT_STEP_PX: its sphere's diameter on screen
   * at the last frame, from 2 px to 4 px. A whole number, so a frame that
   * writes it allocates nothing (a fraction in a field or handed back from a
   * call can be a fresh heap number each time).
   */
  dotSteps: number
  /** It shows nothing from afar (noFarSpeck): no dot is drawn for it. */
  speckless: boolean
  /** Its dot's colour, 0..1. */
  r: number
  g: number
  b: number
  /** Hidden by this pass. */
  hidden: boolean
  /** Drawn as a dot: hidden by this pass while its positioned group is drawn. */
  dotted: boolean
  /**
   * A world shard's (WorldShards): while dotted it is drawn as a glint
   * (FarShardGlints.tsx), not in `dots`. A seed's is not, and keeps its dot.
   */
  glint: boolean
  /** Its glint's slot in the glints' buffers while it has one, else -1 (FarGlints owns it). */
  glintSlot: number
  /** Its form now (TIER_FULL..TIER_DOT). */
  tier: Tier
  /** Whether its `lodDetail` objects (the vertex dots) are shown: true only at FULL. */
  detail: boolean
  /** It may be drawn as a box (boxableShard). */
  boxable: boolean
  /** Its drawn box has been measured for the box since its model, pose or cut last changed. */
  boxMeasured: boolean
  /** Its drawn box, about its centre, in model units: what the box is drawn as. */
  bx0: number
  by0: number
  bz0: number
  bx1: number
  by1: number
  bz1: number
  /** Its box's colour, 0..1: the area-weighted mean of its faces'. */
  fr: number
  fg: number
  fb: number
  /** How much of its box is drawn, in steps of BOX_FADE_STEPS: 0 none, all of them whole. */
  fade: number
  /** Drawn as a box (or fading as one) while its positioned group is drawn. */
  boxed: boolean
  /** The pose and cut its box was measured for (WorldShards hands the same objects while they hold). */
  form: unknown
  cut: unknown
}

/** A fresh entry, with nothing attached yet. */
export function farCullEntry(key: string): FarCullEntry {
  return {
    key, container: undefined, group: null, at: null, drawn: null, shard: null, scale: 1, ownUnits: 0, places: false, measuredUnits: 0, measured: false, moving: false, birth: undefined, dotSteps: DOT_STEPS_MIN, speckless: false, r: 1, g: 1, b: 1, hidden: false, dotted: false, glint: false, glintSlot: -1,
    tier: TIER_FULL, detail: true, boxable: false, boxMeasured: false, bx0: 0, by0: 0, bz0: 0, bx1: 0, by1: 0, bz1: 0, fr: 1, fg: 1, fb: 1, fade: 0, boxed: false, form: undefined, cut: undefined,
  }
}

/** A shard's mean vertex colour, kept for as long as the model is; the fallback for one with no vertices of its own. */
const colours = new WeakMap<ShardModel, [number, number, number]>()
const NO_VERTICES: [number, number, number] = [0, 0.9, 1]
export function shardColour(shard: ShardModel): [number, number, number] {
  let c = colours.get(shard)
  if (c) return c
  const n = shard.vertices.length
  if (n === 0) c = NO_VERTICES
  else {
    let r = 0, g = 0, b = 0
    for (const v of shard.vertices) { r += v.c[0]; g += v.c[1]; b += v.c[2] }
    c = [r / n, g / n, b / n]
  }
  colours.set(shard, c)
  return c
}

/**
 * A shard's faces' colour, each face weighted by its area, kept for as long as
 * the model is: what its box is drawn in, so a town of one tan reads as that
 * tan and not as the mean of its corners. Its vertex colour (shardColour) for
 * one with no area.
 */
const faceColours = new WeakMap<ShardModel, [number, number, number]>()
export function shardFaceColour(shard: ShardModel): [number, number, number] {
  let c = faceColours.get(shard)
  if (c) return c
  let r = 0, g = 0, b = 0, total = 0
  const vs = shard.vertices
  for (let f = 0; f < shard.faces.length; f++) {
    const face = shard.faces[f]
    const own = shard.facecolors?.[f]
    for (let k = 1; k + 1 < face.length; k++) {
      const a = vs[face[0]], p = vs[face[k]], q = vs[face[k + 1]]
      if (!a || !p || !q) continue
      const ux = p.p[0] - a.p[0], uy = p.p[1] - a.p[1], uz = p.p[2] - a.p[2]
      const wx = q.p[0] - a.p[0], wy = q.p[1] - a.p[1], wz = q.p[2] - a.p[2]
      const area = Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx)
      if (!(area > 0)) continue
      const cr = own ? own[0] : (a.c[0] + p.c[0] + q.c[0]) / 3
      const cg = own ? own[1] : (a.c[1] + p.c[1] + q.c[1]) / 3
      const cb = own ? own[2] : (a.c[2] + p.c[2] + q.c[2]) / 3
      r += cr * area; g += cg * area; b += cb * area; total += area
    }
  }
  c = total > 0 ? [r / total, g / total, b / total] : shardColour(shard)
  faceColours.set(shard, c)
  return c
}

/**
 * Whether a model is a portal surface (DECK-0003 §1.19): `portal` exactly
 * true, at the top or in `extra`, as lib/portal.ts isPortal reads it once
 * portals land. Read here directly so this holds whichever lands first.
 */
export function portalSurface(s: ShardModel): boolean {
  const top = (s as { portal?: unknown }).portal
  return (top !== undefined ? top : s.extra?.portal) === true
}

/**
 * Whether a shard may be drawn as a box when small: solid, with faces, fully
 * opaque, still, with no placed objects, no point size and no glow, and not a
 * portal. A box is a fair picture of a solid thing a few pixels across; it is
 * not one of a cloud of points, a see-through shard, a glow, a portal's
 * window (its faces show the far end, never their colours), or a whole
 * arrangement of placed objects, which keep their own form down to the dot.
 */
const boxables = new WeakMap<ShardModel, boolean>()
export function boxableShard(shard: ShardModel): boolean {
  let ok = boxables.get(shard)
  if (ok !== undefined) return ok
  const look = pointLookOf(shard)
  ok = shard.mode === 'solid' && shard.faces.length > 0 && !(shard.parts?.length) && !portalSurface(shard) && drawnOpacity(shard) === 1 && look.glow === undefined && look.pointSize === undefined && animOf(shard).length === 0
  boxables.set(shard, ok)
  return ok
}

/**
 * Whether a shard shows nothing of itself from any distance: no face, line or
 * point (opacity 0, or POINTS at point size 0; pointLook unseenObject) and no
 * glow. No far dot is drawn for it, and no glint (FarShardGlints.tsx): a speck
 * would show where something no one can see stands.
 */
export function noFarSpeck(shard: ShardModel): boolean {
  return unseenObject(shard) && pointLookOf(shard).glow === undefined
}

/** Points the entry at a model (and a measured box no longer, when the model is new). */
export function setShard(e: FarCullEntry, shard: ShardModel, ownUnits: number): void {
  if (e.shard !== shard) {
    e.shard = shard
    e.speckless = noFarSpeck(shard)
    e.measuredUnits = 0
    e.measured = false
    e.boxMeasured = false
    const [r, g, b] = shardColour(shard)
    e.r = r; e.g = g; e.b = b
    e.boxable = boxableShard(shard)
    if (e.boxable) {
      const [fr, fg, fb] = shardFaceColour(shard)
      e.fr = fr; e.fg = fg; e.fb = fb
    }
  }
  e.ownUnits = ownUnits
  e.places = (shard.parts?.length ?? 0) > 0
}

/** The pose and cut the shard is drawn with: a new one turns or cuts its shape, so its box is measured again. */
export function setForm(e: FarCullEntry, pose: unknown, cut: unknown): void {
  if (e.form === pose && e.cut === cut) return
  e.form = pose
  e.cut = cut
  e.boxMeasured = false
}

/** A dot's width is kept to steps of this many CSS px, so a camera easing to rest sends the dots' widths again only a few times. */
export const DOT_STEP_PX = 0.25
/** The narrowest dot, in steps: as wide as a shard is where it is hidden (a radius of HIDE_BELOW_PX). */
export const DOT_STEPS_MIN = (2 * HIDE_BELOW_PX) / DOT_STEP_PX
/** The widest dot, in steps: as wide as a shard is where it is shown again (a radius of SHOW_ABOVE_PX). */
export const DOT_STEPS_MAX = (2 * SHOW_ABOVE_PX) / DOT_STEP_PX

/**
 * A hidden shard's dot width, in steps of DOT_STEP_PX, for a sphere `px`
 * pixels in radius on screen: its diameter, from DOT_STEPS_MIN to
 * DOT_STEPS_MAX. As the camera comes in, the dot grows to the size the shard
 * is shown at, so the shard taking its place does not pop.
 */
export function dotSteps(px: number): number {
  const steps = Math.round((2 * px) / DOT_STEP_PX)
  return steps < DOT_STEPS_MIN ? DOT_STEPS_MIN : steps > DOT_STEPS_MAX ? DOT_STEPS_MAX : steps
}

/** Whether a shown shard (`hidden` false) or a hidden one is hidden after a frame at `px` pixels of radius on screen. */
export function nextHidden(hidden: boolean, px: number): boolean {
  return hidden ? !(px > SHOW_ABOVE_PX) : px < HIDE_BELOW_PX
}

/**
 * A shard's form after a frame at `px` pixels of radius on screen, from the
 * form it had (`tier`): each line crossed going down at its lower figure and
 * coming back at its higher one. A shard that cannot be a box (`boxable`
 * false) skips that rung, LITE down to the dot. The pass works the same rules
 * in place (FarCull.frame).
 */
export function nextTier(tier: Tier, px: number, boxable: boolean): Tier {
  if (tier === TIER_DOT ? !(px > SHOW_ABOVE_PX) : px < HIDE_BELOW_PX) return TIER_DOT
  if (boxable && (tier >= TIER_BOX ? !(px > BOX_SHOW_PX) : px < BOX_BELOW_PX)) return TIER_BOX
  if (tier >= TIER_LITE ? !(px > LITE_SHOW_PX) : px < LITE_BELOW_PX) return TIER_LITE
  return TIER_FULL
}

/** Whether a shard's own per-frame work can sleep: its `lodDetail` objects are not drawn (`detail`), or nothing of it is (`hidden`). */
export function lodSleeps(e: Pick<FarCullEntry, 'detail' | 'hidden'> | null, detailOnly: boolean): boolean {
  return e !== null && (detailOnly ? !e.detail : e.hidden)
}

/** Shows or hides every `lodDetail` object under `root`: one walk, at a change of form, with a hoisted visitor, so it allocates nothing. */
let detailShown = true
function showDetailOne(o: Object3D): void {
  if (o.userData.lodDetail === true) o.visible = detailShown
}
export function showDetail(root: Object3D, on: boolean): void {
  detailShown = on
  root.traverse(showDetailOne)
}

/** Pixels of radius a sphere of `radius` render units spans at `distance` from the eye, `projScale` pixels per unit at one unit of depth. */
export function screenRadiusPx(radius: number, distance: number, projScale: number): number {
  return (radius * projScale) / Math.max(distance, 1e-9)
}

/** Whether the shard is never hidden at `now`: moving in EDIT, the tutorial's, or being born. */
export function cullExempt(e: Pick<FarCullEntry, 'key' | 'container' | 'moving' | 'birth'>, now: number): boolean {
  return e.moving || (e.birth !== undefined && now - e.birth < SHARD_DECODE_MS) || tutorialShard(e)
}

/** One of the tutorial's shards: one it lets taps through, one its marks draw, or one its guide placed. */
export function tutorialShard(e: Pick<FarCullEntry, 'key' | 'container'>): boolean {
  return drawnByMark(e.key) || passesTaps(e.key) || isGuideAuthor(e.container)
}

/** The camera as the pass reads it: where it is. */
export interface Eye { x: number; y: number; z: number }

const box = new Box3()

/**
 * The world shards, and the one pass that hides and shows them. Scene-wide
 * through `farCull`; a test makes its own.
 */
export class FarCull {
  readonly entries: FarCullEntry[] = []
  /**
   * The shards drawn as dots, in the order their dots are written: the first
   * `dotCount`. Never cut shorter (V8 lets an emptied array's storage go, and
   * it would be made again at the next change); the slots past the count are
   * cleared, so nothing taken down is held.
   */
  readonly dots: Array<FarCullEntry | null> = []
  dotCount = 0
  /** The shards drawn as boxes (or fading as one), as `dots`: the first `boxCount`. */
  readonly boxes: Array<FarCullEntry | null> = []
  boxCount = 0
  /** Whether the last frame changed the set of glint shards (`glint`) that are dotted: the glints then look for who came and went. */
  glintsChanged = false
  /** Whether the last frame changed the set drawn as boxes (their colours and count are written again). */
  boxesChanged = false
  private turn = 0
  private unmeasuredTurn = 0
  private boxTurn = 0
  private stale = false
  private glintsStale = false
  private boxesStale = false
  /** The last frame's time, in whole ms: how far a fade moves. */
  private lastMs = -1

  add(e: FarCullEntry): void {
    if (this.entries.includes(e)) return
    this.entries.push(e)
  }

  remove(e: FarCullEntry): void {
    const i = this.entries.indexOf(e)
    if (i < 0) return
    const last = this.entries.pop()!
    if (i < this.entries.length) this.entries[i] = last
    if (e.dotted) { if (e.glint) this.glintsStale = true; else this.stale = true }
    if (e.boxed) this.boxesStale = true
    shownAgain(e)
    // Its glint's slot is freed by the glints (it is no longer dotted); added again, it takes a new one.
    e.glintSlot = -1
  }

  /** Every shard shown again, and no dots or boxes: the pass is going away. */
  restore(): void {
    for (const e of this.entries) { shownAgain(e); e.glintSlot = -1 }
    this.dots.fill(null)
    this.dotCount = 0
    this.boxes.fill(null)
    this.boxCount = 0
  }

  /** How far the shard reaches from its centre now, in render units. */
  radius(e: FarCullEntry): number {
    return Math.max(e.ownUnits, e.measuredUnits) * e.scale
  }

  /**
   * One frame: every shard's form for the camera at `eye` (nextTier), and
   * true when the set drawn as dots changed (the dot list is then rebuilt;
   * `boxesChanged` says the same of the boxes, `glintsChanged` of the glint
   * shards hidden). Each
   * shard's centre is its positioned group's position, in the same frame as
   * the camera (the scene's root group, which has no transform).
   *
   * The rules of cullExempt, screenRadiusPx, nextTier and dotSteps are
   * worked here in place, not called: a fraction handed to a function the
   * compiler does not inline is a fresh heap number, one per shard per frame
   * (measured: up to 200 bytes a frame at 200 shards). The tests hold the
   * pass to the same answers.
   */
  frame(eye: Eye, projScale: number, now: number): boolean {
    const list = this.entries
    this.measureSome()
    let changed = this.stale
    let glintsChanged = this.glintsStale
    this.glintsStale = false
    let boxesChanged = this.boxesStale
    this.stale = false
    this.boxesStale = false
    // How many fade steps this frame moves: whole ms, so nothing here is a fraction kept between frames.
    const ms = now | 0
    const dt = this.lastMs < 0 ? 0 : ms - this.lastMs
    this.lastMs = ms
    let fadeBy = Math.round((dt * BOX_FADE_STEPS) / BOX_FADE_MS)
    if (fadeBy < 1) fadeBy = 1
    for (let i = 0; i < list.length; i++) {
      const e = list[i]
      const at = e.at
      // Its groups gone (taken down, the refs let go before the entry is): no dot or box for it.
      if (!at || !e.group) {
        if (e.dotted) { e.dotted = false; if (e.glint) glintsChanged = true; else changed = true }
        if (e.boxed) { e.boxed = false; e.fade = 0; boxesChanged = true }
        continue
      }
      let tier: Tier = TIER_FULL
      const born = e.birth !== undefined && now - e.birth < SHARD_DECODE_MS
      if (!(e.places && !e.measured) && !e.moving && !born && !tutorialShard(e)) {
        const p = at.position
        const dx = p.x - eye.x, dy = p.y - eye.y, dz = p.z - eye.z
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz)
        const r = (e.ownUnits > e.measuredUnits ? e.ownUnits : e.measuredUnits) * e.scale
        const px = (r * projScale) / (d > 1e-9 ? d : 1e-9)
        // The eye inside its sphere: it is all around, never a speck. A box
        // waits for its first measure; one being measured again (a new pose)
        // keeps the box it has meanwhile.
        if (d > r) {
          const was = e.tier
          if (was === TIER_DOT ? !(px > SHOW_ABOVE_PX) : px < HIDE_BELOW_PX) tier = TIER_DOT
          else if (e.boxable && (e.boxMeasured || was === TIER_BOX) && (was >= TIER_BOX ? !(px > BOX_SHOW_PX) : px < BOX_BELOW_PX)) tier = TIER_BOX
          else if (was >= TIER_LITE ? !(px > LITE_SHOW_PX) : px < LITE_BELOW_PX) tier = TIER_LITE
        }
        if (tier === TIER_DOT) {
          const steps = Math.round((2 * px) / DOT_STEP_PX)
          e.dotSteps = steps < DOT_STEPS_MIN ? DOT_STEPS_MIN : steps > DOT_STEPS_MAX ? DOT_STEPS_MAX : steps
        }
      }
      // The box: whole at once from the dot, gone at once to it; faded otherwise.
      let fade = e.fade
      if (tier === TIER_DOT) fade = 0
      else if (tier === TIER_BOX) fade = e.tier === TIER_DOT ? BOX_FADE_STEPS : fade + fadeBy > BOX_FADE_STEPS ? BOX_FADE_STEPS : fade + fadeBy
      else fade = fade - fadeBy < 0 ? 0 : fade - fadeBy
      e.fade = fade
      e.tier = tier
      // What it draws goes at the dot, and as a box once the box is whole over it.
      const hide = tier === TIER_DOT || (tier === TIER_BOX && fade === BOX_FADE_STEPS)
      if (hide !== e.hidden) {
        e.hidden = hide
        e.group.visible = !hide
      }
      const detail = tier === TIER_FULL
      if (detail !== e.detail) {
        e.detail = detail
        if (e.drawn) showDetail(e.drawn, detail)
      }
      const drawn = at.visible !== false
      // A shard that shows nothing gets no dot either (noFarSpeck).
      const dotted = tier === TIER_DOT && drawn && !e.speckless
      if (dotted !== e.dotted) { e.dotted = dotted; if (e.glint) glintsChanged = true; else changed = true }
      const boxed = fade > 0 && drawn
      if (boxed !== e.boxed) { e.boxed = boxed; boxesChanged = true }
    }
    if (changed) this.dotCount = collect(list, this.dots, this.dotCount, false)
    if (boxesChanged) this.boxCount = collect(list, this.boxes, this.boxCount, true)
    this.boxesChanged = boxesChanged
    this.glintsChanged = glintsChanged
    return changed
  }

  /**
   * The drawn box of shards that place objects: how far it reaches from the
   * shard's centre, kept when it is the furthest yet. First, up to
   * MEASURE_PER_FRAME never measured (new, a new model, or nothing drawn yet
   * when last asked), so a shard whose placed objects have just arrived is
   * sized within a frame or two and not after a whole round; then one more
   * in turn, so every measured one is looked at again in time. Their placed
   * objects arrive when they resolve, and they still arrive while the shard
   * is hidden (what is hidden is still built), so a box measured again later
   * sees them.
   */
  private measureSome(): void {
    const list = this.entries
    const n = list.length
    if (n === 0) return
    // Boxable shards not yet measured for their box (new, or a new pose or cut): many a frame, they are a few objects each.
    let boxes = 0
    for (let step = 0; step < n && boxes < BOX_MEASURE_PER_FRAME; step++) {
      this.boxTurn = (this.boxTurn + 1) % n
      const e = list[this.boxTurn]
      if (!e.boxable || e.boxMeasured || !e.drawn || !e.at) continue
      boxes++
      measureBox(e)
    }
    let first = 0
    for (let step = 0; step < n && first < MEASURE_PER_FRAME; step++) {
      this.unmeasuredTurn = (this.unmeasuredTurn + 1) % n
      const e = list[this.unmeasuredTurn]
      if (!e.places || e.measured || !e.drawn || !e.at) continue
      first++
      measureEntry(e)
    }
    for (let step = 0; step < n; step++) {
      this.turn = (this.turn + 1) % n
      const e = list[this.turn]
      if (!e.places || !e.measured || !e.drawn || !e.at) continue
      measureEntry(e)
      return
    }
  }
}

/** One shard's drawn box, from the geometry as last drawn, against its centre as last drawn. */
export function measureEntry(e: FarCullEntry): void {
  if (!e.drawn || !e.at || !(e.scale > 0)) return
  // Its chain brought up to date first: a shard mounted since the last render has not been placed yet.
  e.drawn.updateWorldMatrix(true, false)
  box.setFromObject(e.drawn)
  if (box.isEmpty()) return
  // The box is in world space as of the last render: so is this.
  const m = e.at.matrixWorld.elements
  const dx = Math.max(Math.abs(box.min.x - m[12]), Math.abs(box.max.x - m[12]))
  const dy = Math.max(Math.abs(box.min.y - m[13]), Math.abs(box.max.y - m[13]))
  const dz = Math.max(Math.abs(box.min.z - m[14]), Math.abs(box.max.z - m[14]))
  const units = Math.sqrt(dx * dx + dy * dy + dz * dz) / e.scale
  if (Number.isFinite(units) && units > e.measuredUnits) e.measuredUnits = units
  e.measured = true
}

/**
 * A boxable shard's drawn box, about its centre, in model units: what it is
 * drawn as when it is a box. Measured when it is new, and again at a new
 * model, pose or cut (setShard, setForm); a landing moves only its centre
 * and a zoom only its scale, neither of which the box in its own units sees.
 */
export function measureBox(e: FarCullEntry): void {
  if (!e.drawn || !e.at || !(e.scale > 0)) return
  e.drawn.updateWorldMatrix(true, false)
  box.setFromObject(e.drawn)
  if (box.isEmpty()) return
  const m = e.at.matrixWorld.elements
  const k = 1 / e.scale
  const x0 = (box.min.x - m[12]) * k, y0 = (box.min.y - m[13]) * k, z0 = (box.min.z - m[14]) * k
  const x1 = (box.max.x - m[12]) * k, y1 = (box.max.y - m[13]) * k, z1 = (box.max.z - m[14]) * k
  if (!Number.isFinite(x0 + y0 + z0 + x1 + y1 + z1)) return
  e.bx0 = x0; e.by0 = y0; e.bz0 = z0
  e.bx1 = x1; e.by1 = y1; e.bz1 = z1
  e.boxMeasured = true
}

/** A shard as it is with no pass: what it draws shown, its vertex dots too, no dot and no box. */
function shownAgain(e: FarCullEntry): void {
  if (e.hidden && e.group) e.group.visible = true
  if (!e.detail && e.drawn) showDetail(e.drawn, true)
  e.hidden = false
  e.detail = true
  e.dotted = false
  e.boxed = false
  e.fade = 0
  e.tier = TIER_FULL
}

/** The entries drawn as dots (`boxes` false) or boxes into `out`, never cutting it shorter; the slots past the new count, up to `was`, cleared. Returns the count. */
function collect(list: readonly FarCullEntry[], out: Array<FarCullEntry | null>, was: number, boxes: boolean): number {
  let n = 0
  for (let i = 0; i < list.length; i++) {
    if (!(boxes ? list[i].boxed : list[i].dotted && !list[i].glint)) continue
    if (n < out.length) out[n] = list[i]
    else out.push(list[i])
    n++
  }
  for (let i = n; i < was; i++) out[i] = null
  return n
}

/** The scene's pass: PlacedShard registers its world shards here, FarShardDots runs it. */
export const farCull = new FarCull()
