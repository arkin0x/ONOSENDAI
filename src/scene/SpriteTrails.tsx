/**
 * SpriteTrails.tsx - where a watched sprite has been: a faint line of its real path since you began to WATCH it
 * (owner, 2026-12-19: "is there a way to visualize how far a sprite has traveled since you bookmarked it?").
 *
 * A sprite's positions are the same for everyone and fixed by the blocks (DECK-0011 §5), so its path from a mark to
 * now is worked out exactly, off the frame: store/spriteWatch.ts makes each trail in idle time, once per block and per
 * watched sprite (lib/sprites/watch.ts trailOf: the newest TRAIL_TURNS turns of its path, a few dozen points), and
 * only for the sprites this component asks of it. Here they are one draw: line segments in one buffer, each trail in
 * its sprite's own colour, light where it is now and fading toward where it was.
 *
 * WHICH. The watched sprites within the view's range: in the view's plane, of a class this zoom draws (§10), their
 * home region meeting the view's box, the rule the engine draws sprites by. At most MAX_TRAILS, the newest watches
 * first. Shown whenever such a sprite is in view, with its card open or not: the card covers the scene on a phone,
 * so a trail drawn only behind it would never be seen, and VIEW SPRITE from the CODEX is how a watched sprite is
 * visited, so it cannot depend on where you stand either.
 *
 * COST. A frame moves one point per trail (the sprite's own centre, the glide's few integer operations, as the
 * engine's) and draws one line object. The buffer is written again only when a trail or the view changes.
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
import type { Sprite } from '../lib/sprites/resident'
import { TRAIL_TURNS } from '../lib/sprites/watch'
import { worldNow } from '../lib/worldClock'
import { spriteTrails, useSpriteTravel, useSpriteWatch, wantSpriteTrails, watchedSprite, type SpriteTrail } from '../store/spriteWatch'
import { useCyberspace } from '../store/useCyberspace'
import { spriteColour } from './sprites/spriteLights'
import { spriteView } from './Sprites'

/** The most trails drawn at once. */
export const MAX_TRAILS = 8
/** A trail's light where the sprite is now, of its colour's own; it fades from there to TRAIL_FAINT of that at its oldest point. */
export const TRAIL_LIGHT = 0.5
export const TRAIL_FAINT = 0.06

/** Segments one trail can take: its turns, the mark in front, and the glide in progress. */
const SEGMENTS = TRAIL_TURNS + 1
const VERTS = MAX_TRAILS * SEGMENTS * 2

const AXIS = { x: 0, y: 1, z: 2 } as const
const SIDE: Record<Sprite['side'], -1 | 0 | 1> = { pale: 0, blue: -1, red: 1 }
/** The line rewrites a vertex every frame by design: it does not count as the view moving (lib/frameGate). */
const AMBIENT = { ambientGeometry: true }
const noRaycast = (): void => {}

/**
 * Whether a watched sprite is within a view's range: the view's plane, a class the zoom draws (§10: its range at
 * least a quarter of the view's width), and its home region meeting the view's box, half the width each way.
 */
export function trailInView(s: Pick<Sprite, 'n' | 'bx' | 'by' | 'bz' | 'plane'>, view: SpriteView): boolean {
  if (s.plane !== view.plane || 2 ** s.n * 4 < view.width) return false
  const r = BigInt(Math.ceil(view.width / 2))
  const side = 1n << BigInt(s.n)
  const meets = (b: bigint, c: bigint): boolean => b <= c + r && b + side > c - r
  return meets(s.bx, view.at.x) && meets(s.by, view.at.y) && meets(s.bz, view.at.z)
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

/** A trail's colour: its sprite's own (scene/sprites/spriteLights.ts spriteColour), brought to a full light. */
export function trailColour(s: Pick<Sprite, 'side' | 'hardness' | 'hue'>): [number, number, number] {
  const [r, g, b] = spriteColour(SIDE[s.side], s.hardness, s.hue)
  const top = Math.max(r, g, b, 1e-6)
  return [r / top, g / top, b / top]
}

/** How light a trail's point `i` of `n` is (0 the oldest): TRAIL_FAINT at the oldest when the trail starts at the mark, nothing when it is cut. */
export function trailLight(i: number, n: number, whole: boolean): number {
  const t = n <= 0 ? 1 : i / n
  const low = whole ? TRAIL_FAINT : 0
  return TRAIL_LIGHT * (low + (1 - low) * t * t)
}

/** The view a buffer is written for. */
interface Frame { cell: number; axis: readonly [number, number, number]; dir: readonly [number, number, number]; at: { x: bigint; y: bigint; z: bigint } }

/** A sprite's point (sprite units from its base) in the trails' own cells, as scene/sprites/spriteField.ts places a light. */
function place(out: Float32Array, o: number, base: readonly [number, number, number], u: ArrayLike<number>, uo: number, f: Frame): void {
  for (let k = 0; k < 3; k++) {
    const a = f.axis[k]
    out[o + k] = ((base[a] + u[uo + a] / 65536) / f.cell - 0.5) * f.dir[k]
  }
}

/** One trail's glide as a frame moves it: the vertex its head is at, and the glide's ends and times. */
interface Head { vertex: number; base: [number, number, number]; A: ArrayLike<number>; B: ArrayLike<number> | null; m0: number; m1: number }

/**
 * Write `list`'s trails into the buffers as line segments; returns how many vertices, and each trail's head. A trail
 * is its points in order, then the glide in progress: from the last turn to where the sprite is (the head, moved per
 * frame). With no turn passed since the mark, it is the one line from the mark to the sprite.
 */
export function writeTrails(list: readonly SpriteTrail[], f: Frame, position: Float32Array, colour: Float32Array): { count: number; heads: Head[] } {
  const heads: Head[] = []
  let v = 0
  for (const t of list.slice(0, MAX_TRAILS)) {
    const s = t.sprite
    const base: [number, number, number] = [Number(s.bx - f.at.x), Number(s.by - f.at.y), Number(s.bz - f.at.z)]
    const [r, g, b] = trailColour(s)
    const pts = t.trail ? t.trail.points : t.from
    const n = pts.length / 3
    const whole = t.trail ? t.trail.whole : true
    const ink = (o: number, i: number): void => { const l = trailLight(i, n, whole); colour[o] = r * l; colour[o + 1] = g * l; colour[o + 2] = b * l }
    for (let i = 0; i + 1 < n && v + 4 <= VERTS; i++) {
      place(position, v * 3, base, pts, i * 3, f); ink(v * 3, i); v++
      place(position, v * 3, base, pts, (i + 1) * 3, f); ink(v * 3, i + 1); v++
    }
    if (v + 2 > VERTS) break
    // The glide in progress: from the newest point to the sprite itself.
    place(position, v * 3, base, pts, (n - 1) * 3, f); ink(v * 3, n - 1); v++
    place(position, v * 3, base, t.now.P, 0, f); ink(v * 3, n); v++
    heads.push({ vertex: v - 1, base, A: t.now.A, B: t.now.B, m0: t.now.m0, m1: t.now.m1 })
  }
  return { count: v, heads }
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
    }
    const w = writeTrails(list, f, position.array as Float32Array, colour.array as Float32Array)
    heads.current = w.heads
    frame.current = f
    geometry.setDrawRange(0, w.count)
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
    for (const h of list) place(array, h.vertex * 3, h.base, headAt(h, s), 0, f)
    position.needsUpdate = true
  })

  if (ids.length === 0) return null
  return (
    <group position={[right, up, out]}>
      <lineSegments ref={ref} geometry={geometry} material={material} frustumCulled={false} raycast={noRaycast} userData={AMBIENT} name="sprite-trails" />
    </group>
  )
}
