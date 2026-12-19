/**
 * SpriteTrails.tsx - where a watched sprite has been: a faint line of its real path since you began to WATCH it
 * (owner, 2026-12-19: "is there a way to visualize how far a sprite has traveled since you bookmarked it?").
 *
 * A sprite's positions are the same for everyone and fixed by the blocks (DECK-0011 §5), so its path from a mark to
 * now is worked out exactly, off the frame: store/spriteWatch.ts makes each trail in idle time, once per block and per
 * watched sprite (lib/sprites/watch.ts trailOf: the newest TRAIL_TURNS turns of its path, a few dozen points), and
 * only for the sprites this component asks of it. Here they are one draw: line segments in one buffer, each trail in
 * its sprite's own colour, light where it is now and fading with age to nothing where the watch began.
 *
 * A PATH, NOT A SCRIBBLE. A sprite goes from target to target in straight glides, and a few dozen of those inside one
 * small home drawn as they are read as a tangle of struts. So the line is a smooth curve through the same points (a
 * centripetal Catmull-Rom, TRAIL_STEPS pieces a glide: it passes through every point and never loops or overshoots),
 * and its light falls with age, so the eye follows the bright recent end back into the past.
 *
 * WHICH. The watched sprites the sprite field itself draws in this view: in the view's plane, their home region in the
 * engine's own boxes for the view (lib/sprites/near.ts viewBoxes, with the view's reach and near distances: a larger
 * sprite is drawn from further off, and any within the near distance whatever the zoom). spriteDrawnIn is that rule.
 * And it goes out as its sprite does: toward the end of its class's reach the field fades the sprite to nothing
 * (scene/sprites/spriteField.ts rangeFade), and the trail's light is that same share, so no trail stays lit where
 * its sprite has gone out. At most MAX_TRAILS, the newest watches
 * first. Shown whenever such a sprite is in view, with its card open or not: the card covers the scene on a phone,
 * so a trail drawn only behind it would never be seen, and VIEW SPRITE from the CODEX is how a watched sprite is
 * visited, so it cannot depend on where you stand either.
 *
 * COST. A frame moves the last curve of each trail (TRAIL_STEPS points, to the sprite's own centre: the glide's few
 * integer operations, as the engine's), uploads those vertices alone (a small range record per trail is all a frame
 * makes), and draws one line object. The buffer is written again
 * only when a trail or the view changes.
 *
 * Its own component and file, beside scene/Sprites.tsx and reading nothing of its drawing: mounted with it (the
 * Settings switch Sprites, never under Cyberspace TV or an Earth or hyperspace view).
 */

import { useFrame } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { AdditiveBlending, BufferAttribute, BufferGeometry, LineBasicMaterial, type LineSegments } from 'three'
import { NEBULA_FOLLOW_MS, useViewWindow } from '../hooks/useViewWindow'
import type { ViewAxes } from '../lib/space'
import { LAG } from '../lib/sprites/constants'
import type { SpriteView } from '../lib/sprites/engine'
import { ease } from '../lib/sprites/fixed'
import { glideF } from '../lib/sprites/motion'
import { classReach, viewBoxes } from '../lib/sprites/near'
import type { Sprite } from '../lib/sprites/resident'
import { TRAIL_TURNS } from '../lib/sprites/watch'
import { worldNow } from '../lib/worldClock'
import { spriteTrails, useSpriteTravel, useSpriteWatch, wantSpriteTrails, watchedSprite, type SpriteTrail } from '../store/spriteWatch'
import { useCyberspace } from '../store/useCyberspace'
import { rangeFade } from './sprites/spriteField'
import { spriteColour } from './sprites/spriteLights'
import { spriteView } from './Sprites'

/** The most trails drawn at once. */
export const MAX_TRAILS = 8
/** A trail's light where the sprite is now, of its colour's own; it falls with age from there to nothing at its oldest point. */
export const TRAIL_LIGHT = 0.26
/** How the light falls with age: the power of the way along (0 the oldest, 1 the sprite). */
export const TRAIL_FALL = 2.2
/** Pieces of curve per glide. */
export const TRAIL_STEPS = 6

/** Segments one trail can take: its turns, the mark in front, and the glide in progress, each TRAIL_STEPS pieces. */
const SEGMENTS = (TRAIL_TURNS + 1) * TRAIL_STEPS
const VERTS = MAX_TRAILS * SEGMENTS * 2

const AXIS = { x: 0, y: 1, z: 2 } as const
const SIDE: Record<Sprite['side'], -1 | 0 | 1> = { pale: 0, blue: -1, red: 1 }
/** The line rewrites a vertex every frame by design: it does not count as the view moving (lib/frameGate). */
const AMBIENT = { ambientGeometry: true }
const noRaycast = (): void => {}

/** Whether a watched sprite's trail is drawn in a view: exactly when the sprite field draws the sprite (spriteDrawnIn). */
export function trailInView(s: Pick<Sprite, 'n' | 'bx' | 'by' | 'bz' | 'plane'>, view: SpriteView): boolean {
  return spriteDrawnIn(s, view)
}

/**
 * THE ONE RULE, whether the sprite field draws a sprite in a view: read from the field's own boxes (lib/sprites/near.ts
 * viewBoxes, what the engine lists its residents from), never restated here, so a trail is shown exactly when its
 * sprite is. When the field's reach or zoom rule changes, this is the one place to follow it.
 */
export function spriteDrawnIn(s: Pick<Sprite, 'n' | 'bx' | 'by' | 'bz' | 'plane'>, view: SpriteView): boolean {
  if (s.plane !== view.plane) return false
  const side = 1n << BigInt(s.n)
  for (const b of viewBoxes(view.at, view.width, view.range, view.near)) {
    if (b.n !== s.n) continue
    const inside = (v: bigint, lo: bigint, count: number): boolean => v >= lo && v < lo + BigInt(count) * side
    return inside(s.bx, b.x0, b.nx) && inside(s.by, b.y0, b.ny) && inside(s.bz, b.z0, b.nz)
  }
  return false
}

/** The watched sprites to draw trails of in a view: those in its range, the newest watches first, at most MAX_TRAILS. */
export function trailsFor(watched: Readonly<Record<string, { at: number }>>, view: SpriteView | null, spriteOf: (id: string) => Pick<Sprite, 'n' | 'bx' | 'by' | 'bz' | 'plane'> | null = watchedSprite): string[] {
  if (!view) return []
  return Object.entries(watched)
    .filter(([id]) => { const s = spriteOf(id); return s !== null && trailInView(s, view) })
    .sort((a, b) => b[1].at - a[1].at || (a[0] < b[0] ? -1 : 1))
    .slice(0, MAX_TRAILS)
    .map(([id]) => id)
}

/** The brightness to the eye (Rec. 709 luma of the colour at full light) a trail's colour is held to: about a blue sprite's own. */
export const TRAIL_LUMA = 0.42

/**
 * A trail's colour: its sprite's own (scene/sprites/spriteLights.ts spriteColour), brought to a full light and then
 * down to TRAIL_LUMA to the eye where it is over it. A pale sprite's white is three channels alight where a blue
 * one's is mostly one, so at the same light its trail was far the louder; held to one brightness they are as quiet
 * as each other.
 */
export function trailColour(s: Pick<Sprite, 'side' | 'hardness' | 'hue'>): [number, number, number] {
  const [r, g, b] = spriteColour(SIDE[s.side], s.hardness, s.hue)
  const top = Math.max(r, g, b, 1e-6)
  const luma = (0.2126 * r + 0.7152 * g + 0.0722 * b) / top
  const k = Math.min(1, TRAIL_LUMA / Math.max(luma, 1e-6)) / top
  return [r * k, g * k, b * k]
}

/** How light a trail is `t` of the way along it (0 its oldest point, 1 the sprite): nothing at the oldest, TRAIL_LIGHT at the sprite. */
export function trailLight(t: number): number {
  return TRAIL_LIGHT * Math.min(1, Math.max(0, t)) ** TRAIL_FALL
}

const knot = (a: ArrayLike<number>, ao: number, b: ArrayLike<number>, bo: number): number =>
  Math.max(1e-6, Math.sqrt(Math.hypot(a[ao] - b[bo], a[ao + 1] - b[bo + 1], a[ao + 2] - b[bo + 2])))

/**
 * A point `u` (0..1) of the way from p1 to p2 on the centripetal Catmull-Rom curve through p0 p1 p2 p3 (Barry and
 * Goldman's form, knots spaced by the square root of each chord), written to out[oo..oo+2]. Each `p` is an array and
 * the offset of its x. Points that coincide are held a hair apart in the knots, so an end may repeat its neighbour.
 */
export function curvePoint(out: { [i: number]: number }, oo: number, p0: ArrayLike<number>, o0: number, p1: ArrayLike<number>, o1: number, p2: ArrayLike<number>, o2: number, p3: ArrayLike<number>, o3: number, u: number): void {
  const t1 = knot(p0, o0, p1, o1)
  const t2 = t1 + knot(p1, o1, p2, o2)
  const t3 = t2 + knot(p2, o2, p3, o3)
  const t = t1 + (t2 - t1) * u
  for (let k = 0; k < 3; k++) {
    const a = p0[o0 + k], b = p1[o1 + k], c = p2[o2 + k], d = p3[o3 + k]
    const A1 = (a * (t1 - t) + b * t) / t1
    const A2 = (b * (t2 - t) + c * (t - t1)) / (t2 - t1)
    const A3 = (c * (t3 - t) + d * (t - t2)) / (t3 - t2)
    const B1 = (A1 * (t2 - t) + A2 * t) / t2
    const B2 = (A2 * (t3 - t) + A3 * (t - t1)) / (t3 - t1)
    out[oo + k] = (B1 * (t2 - t) + B2 * (t - t1)) / (t2 - t1)
  }
}

/** The view a buffer is written for. */
interface Frame {
  cell: number; axis: readonly [number, number, number]; dir: readonly [number, number, number]; at: { x: bigint; y: bigint; z: bigint }
  /** How far class n is looked for in this view, gibsons (lib/sprites/near.ts classReach): a trail fades as its sprite does toward it. None: no fade. */
  reach?: (n: number) => number
}

/**
 * How much of a trail shows for where its sprite is: the field's own share (spriteField rangeFade of the sprite's
 * distance from the middle of the view's centre cell over its class's reach), 1 with no reach given.
 */
export function trailFade(s: Pick<Sprite, 'n'>, base: readonly [number, number, number], P: ArrayLike<number>, f: Frame): number {
  const R = f.reach ? f.reach(s.n) : 0
  if (!(R > 0)) return 1
  const half = f.cell / 2
  const d = Math.hypot(base[0] + P[0] / 65536 - half, base[1] + P[1] / 65536 - half, base[2] + P[2] / 65536 - half)
  return rangeFade(d / R)
}

/** A sprite's point (sprite units from its base) in the trails' own cells, as scene/sprites/spriteField.ts places a light. */
function place(out: Float32Array, o: number, base: readonly [number, number, number], u: ArrayLike<number>, uo: number, f: Frame): void {
  for (let k = 0; k < 3; k++) {
    const a = f.axis[k]
    out[o + k] = ((base[a] + u[uo + a] / 65536) / f.cell - 0.5) * f.dir[k]
  }
}

/**
 * One trail's last curve as a frame moves it: the vertex it starts at (TRAIL_STEPS segments from there, the last
 * ending at the sprite), the two points before the sprite (sprite units; the same twice when there is only one), and
 * the glide's ends and times.
 */
interface Head { vertex: number; base: [number, number, number]; before: Float64Array; A: ArrayLike<number>; B: ArrayLike<number> | null; m0: number; m1: number }

const point = [0, 0, 0]

/**
 * A trail's last curve, from its newest point to the sprite at `P`, into the buffer: the inner ends of its
 * TRAIL_STEPS segments and the head itself. Its first vertex (the newest point) never moves.
 */
export function writeHead(position: Float32Array, h: Pick<Head, 'vertex' | 'base' | 'before'>, P: ArrayLike<number>, f: Frame): void {
  for (let j = 1; j <= TRAIL_STEPS; j++) {
    if (j === TRAIL_STEPS) { point[0] = P[0]; point[1] = P[1]; point[2] = P[2] }
    else curvePoint(point, 0, h.before, 0, h.before, 3, P, 0, P, 0, j / TRAIL_STEPS)
    place(position, (h.vertex + 2 * j - 1) * 3, h.base, point, 0, f)
    if (j < TRAIL_STEPS) place(position, (h.vertex + 2 * j) * 3, h.base, point, 0, f)
  }
}

/**
 * Write `list`'s trails into the buffers as line segments; returns how many vertices, and each trail's head. A trail
 * is the smooth curve through its points in order and on to where the sprite is: TRAIL_STEPS segments a glide, the
 * last glide's (to the sprite, moved per frame) at the end. With no turn passed since the mark, it is the one glide
 * from the mark to the sprite.
 */
export function writeTrails(list: readonly SpriteTrail[], f: Frame, position: Float32Array, colour: Float32Array): { count: number; heads: Head[] } {
  const heads: Head[] = []
  let v = 0
  for (const t of list.slice(0, MAX_TRAILS)) {
    const s = t.sprite
    const base: [number, number, number] = [Number(s.bx - f.at.x), Number(s.by - f.at.y), Number(s.bz - f.at.z)]
    const fade = trailFade(s, base, t.now.P, f)
    const [r, g, b] = trailColour(s).map((x) => x * fade)
    const pts = t.trail ? t.trail.points : t.from
    const n = pts.length / 3
    if (v + n * TRAIL_STEPS * 2 > position.length / 3) break
    // The way along: point i of n, the sprite the n-th.
    const ink = (o: number, way: number): void => { const l = trailLight(way / n); colour[o] = r * l; colour[o + 1] = g * l; colour[o + 2] = b * l }
    const at = (i: number): number => Math.min(n - 1, Math.max(0, i)) * 3
    // The glides between its points: each a curve through its neighbours, the sprite standing after the newest.
    for (let i = 0; i + 1 < n; i++) {
      const last = i + 2 >= n
      for (let j = 0; j < TRAIL_STEPS; j++) {
        for (let e = 0; e < 2; e++) {
          const u = (j + e) / TRAIL_STEPS
          if (u === 0) place(position, v * 3, base, pts, i * 3, f)
          else if (u === 1) place(position, v * 3, base, pts, (i + 1) * 3, f)
          else {
            curvePoint(point, 0, pts, at(i - 1), pts, i * 3, pts, (i + 1) * 3, last ? t.now.P : pts, last ? 0 : (i + 2) * 3, u)
            place(position, v * 3, base, point, 0, f)
          }
          ink(v * 3, i + u)
          v++
        }
      }
    }
    // The glide in progress: from the newest point to the sprite itself.
    const before = new Float64Array(6)
    for (let k = 0; k < 3; k++) { before[k] = pts[at(n - 2) + k]; before[3 + k] = pts[(n - 1) * 3 + k] }
    const head: Head = { vertex: v, base, before, A: t.now.A, B: t.now.B, m0: t.now.m0, m1: t.now.m1 }
    place(position, v * 3, base, pts, (n - 1) * 3, f)
    for (let j = 0; j < TRAIL_STEPS; j++) { ink((v + 2 * j) * 3, n - 1 + j / TRAIL_STEPS); ink((v + 2 * j + 1) * 3, n - 1 + (j + 1) / TRAIL_STEPS) }
    writeHead(position, head, t.now.P, f)
    v += TRAIL_STEPS * 2
    heads.push(head)
  }
  return { count: v, heads }
}

/**
 * What of the position buffer a frame sends to the GPU: each head's own vertices (the TRAIL_STEPS segments writeHead
 * moves), or with `all` the whole buffer (no ranges), for the frame after it was written again.
 */
export function headUploads(position: { clearUpdateRanges(): void; addUpdateRange(start: number, count: number): void; needsUpdate: boolean }, heads: ReadonlyArray<Pick<Head, 'vertex'>>, all: boolean): void {
  position.clearUpdateRanges()
  if (!all) for (const h of heads) position.addUpdateRange(h.vertex * 3, TRAIL_STEPS * 2 * 3)
  position.needsUpdate = true
}

const scratch: [number, number, number] = [0, 0, 0]

/** Where a head is at sprite time `s` (ms): the glide's own arithmetic (DECK-0011 §5.5), resting at its end once it is over. */
export function headAt(h: Pick<Head, 'A' | 'B' | 'm0' | 'm1'>, s: number, out: [number, number, number] = scratch): [number, number, number] {
  if (!h.B || !(h.m1 > h.m0)) { out[0] = h.A[0]; out[1] = h.A[1]; out[2] = h.A[2]; return out }
  const e = s >= h.m1 ? 65536 : s <= h.m0 ? 0 : ease(glideF(s, h.m0, h.m1))
  for (let a = 0; a < 3; a++) out[a] = h.A[a] + Math.floor(((h.B[a] - h.A[a]) * e) / 65536)
  return out
}

export function SpriteTrails({ axes }: { axes: ViewAxes }): JSX.Element | null {
  const win = useViewWindow(NEBULA_FOLLOW_MS)
  const anchor = useCyberspace((s) => s.anchor)
  const scaleExp = useCyberspace((s) => s.scaleExp)
  const plane = useCyberspace((s) => s.anchorPlane)
  const me = useCyberspace((s) => s.identity.pubkey)
  const owner = useSpriteWatch((s) => s.owner)
  const watched = useSpriteWatch((s) => s.record.watched)
  const version = useSpriteTravel((s) => s.trails)
  const ref = useRef<LineSegments>(null)

  const right = Number.isFinite(win.right) ? Math.round(win.right) : 0
  const up = Number.isFinite(win.up) ? Math.round(win.up) : 0
  const out = Number.isFinite(win.out) ? Math.round(win.out) : 0
  // anchor.x/y/z stand in for the anchor, whose identity changes with every landing.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const view = useMemo(() => spriteView(anchor, scaleExp, axes, right, up, out, plane), [anchor.x, anchor.y, anchor.z, scaleExp, axes, right, up, out, plane])
  const ids = useMemo(() => (owner === me ? trailsFor(watched, view) : []), [owner, me, watched, view])
  const key = ids.join(',')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { wantSpriteTrails(ids) }, [key])
  useEffect(() => () => wantSpriteTrails([]), [])

  const geometry = useMemo(() => {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(VERTS * 3), 3))
    g.setAttribute('color', new BufferAttribute(new Float32Array(VERTS * 3), 3))
    g.setDrawRange(0, 0)
    return g
  }, [])
  const material = useMemo(() => new LineBasicMaterial({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }), [])
  useEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
  const heads = useRef<Head[]>([])
  const frame = useRef<Frame | null>(null)
  /** The buffer was written again since the last frame: that frame uploads the whole of it. */
  const rewritten = useRef(false)

  // The buffer, written again when a trail changed (version) or the view did: never per frame.
  useLayoutEffect(() => {
    const position = geometry.getAttribute('position') as BufferAttribute
    const colour = geometry.getAttribute('color') as BufferAttribute
    if (!view || ids.length === 0) { heads.current = []; frame.current = null; geometry.setDrawRange(0, 0); return }
    const all = spriteTrails()
    const list = ids.map((id) => all.get(id)).filter((t): t is SpriteTrail => t !== undefined)
    const f: Frame = {
      cell: 2 ** scaleExp,
      axis: [AXIS[axes.right.axis], AXIS[axes.up.axis], AXIS[axes.out.axis]],
      dir: [axes.right.dir, axes.up.dir, axes.out.dir],
      at: view.at,
      reach: (n) => classReach(n, view.width, view.range, view.near),
    }
    const w = writeTrails(list, f, position.array as Float32Array, colour.array as Float32Array)
    heads.current = w.heads
    frame.current = f
    geometry.setDrawRange(0, w.count)
    position.clearUpdateRanges()
    rewritten.current = true
    position.needsUpdate = true
    colour.needsUpdate = true
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geometry, version, view, axes, scaleExp, key])

  useFrame(() => {
    const f = frame.current
    const list = heads.current
    if (!f || list.length === 0) return
    const position = geometry.getAttribute('position') as BufferAttribute
    const array = position.array as Float32Array
    const s = Math.floor(worldNow() * 1000) - 1000 * LAG
    // Only the last curves go to the GPU: each head's own few vertices, never the whole buffer. The one frame after
    // the buffer was written again sends all of it (no ranges), or the new trails would never arrive.
    const all = rewritten.current
    rewritten.current = false
    for (const h of list) writeHead(array, h, headAt(h, s), f)
    headUploads(position, list, all)
  })

  if (ids.length === 0) return null
  return (
    <group position={[right, up, out]}>
      <lineSegments ref={ref} geometry={geometry} material={material} frustumCulled={false} raycast={noRaycast} userData={AMBIENT} name="sprite-trails" />
    </group>
  )
}
