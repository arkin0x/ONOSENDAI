/**
 * SpriteRoute.tsx - ROUTE: a sprite's route traced, and where it is now marked (owner, 2026-12-25: "it would zoom out
 * until you could see their whole route in one screen and it would have the route traced and show their current
 * position"). What route, and the view that fits it, are store/spriteFollow.ts and lib/sprites/route.ts.
 *
 * The line is the route as the sprite went: straight glides from turn to turn (DECK-0011 §5.4), then on from the last
 * turn to where it is this frame. It is in the sprite's own colour, lit more toward now, so the eye reads which way it
 * went. The mark is a ring of a fixed size on the screen where the sprite is: at the zoom that fits a long route the
 * sprite itself is often too small to draw (the field draws each class only at its own zooms), and the ring is how it
 * is found.
 *
 * COST. The route is at most ROUTE_TURNS points, written to the buffer when it or the view changes; a frame moves the
 * line's last point and the ring (two vertices) and works out where the sprite is from its glide (the glide's few
 * operations, as the trails do), reading the blocks again only when a glide ends.
 *
 * Shown only in the route's plane, with the sprites (Settings > Sprites), beside scene/SpriteTrails.tsx.
 */

import { useFrame } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, Line, LineBasicMaterial, ShaderMaterial } from 'three'
import { alignTo, type Position, type ViewAxes } from '../lib/space'
import { pageBlocks } from '../lib/sprites'
import type { Sprite } from '../lib/sprites/resident'
import { LAG } from '../lib/sprites/constants'
import { MtpBook } from '../lib/sprites/motion'
import { ROUTE_TURNS } from '../lib/sprites/route'
import { trailPointAt } from '../lib/sprites/trailFollower'
import { stirColourOf } from '../lib/sprites/stirring'
import { isMissing, pathNow } from '../lib/sprites/watch'
import { worldNow } from '../lib/worldClock'
import { useSpriteFollow, type SpriteRouteShown } from '../store/spriteFollow'
import { useCyberspace } from '../store/useCyberspace'
import { headAt, trailColour } from './SpriteTrails'

/**
 * The route's light at its oldest point, of its light at the sprite, where its colour's brightest channel is full. The
 * light rises as the ROUTE_FALL power of the way along, so most of the route reads dim and its last turns bright, and
 * the way it ran shows from faint to bright, ending at the ring. Nothing is cut off at full, so the fade survives the
 * bloom.
 */
export const ROUTE_OLDEST = 0.12
const ROUTE_FALL = 2.2
/**
 * The brightest channel at the sprite. The world's bloom lifts every light over black (worldBloom.tsx), so this reads
 * as full there; any higher and the route's middle blooms up to the same white as its end.
 */
export const ROUTE_TOP = 0.5
/** The ring over the route's newest light: brighter, so it stands out at the end of the route. */
const RING_GAIN = 2
/** The ring's size on the screen, CSS pixels. */
export const ROUTE_RING_PX = 22

/** The route's colour: the sprite's own, as its trail is; a Stirring's is the colour it is drawn in (lib/sprites/stirring.ts). */
export function routeColour(s: Sprite): readonly [number, number, number] {
  return s.kind === 'trail' ? stirColourOf(s.digest[30]).rgb : trailColour(s)
}

const AXIS = { x: 0, y: 1, z: 2 } as const
/** The line and the ring move a vertex every frame by design: not the view moving (lib/frameGate). */
const AMBIENT = { ambientGeometry: true }
const noRaycast = (): void => {}
/** The route's turns, the mark in front of a watched one, and the sprite now. */
const VERTS = ROUTE_TURNS + 2

/** The view a buffer is written for: render cells per gibson, the axes, and the gibson at the render origin's corner. */
export interface RouteFrame { cell: number; axis: readonly [number, number, number]; dir: readonly [number, number, number]; at: Position }

/** A sprite's point (sprite units from its base, `base` gibsons from the frame's corner) in render cells, as the field places a light. */
export function routePlace(out: Float32Array, o: number, base: readonly [number, number, number], u: ArrayLike<number>, uo: number, f: RouteFrame): void {
  for (let k = 0; k < 3; k++) {
    const a = f.axis[k]
    out[o + k] = ((base[a] + u[uo + a] / 65536) / f.cell - 0.5) * f.dir[k]
  }
}

/** How light the route is `t` of the way along it (0 its oldest point, 1 the sprite). */
export const routeLight = (t: number): number => ROUTE_OLDEST + (1 - ROUTE_OLDEST) * Math.min(1, Math.max(0, t)) ** ROUTE_FALL

const RING_VERTEX = /* glsl */ `
uniform float uSize;
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = uSize;
}`
const RING_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float ring = smoothstep(0.62, 0.72, r) * (1.0 - smoothstep(0.86, 0.98, r));
  float dot = 1.0 - smoothstep(0.16, 0.26, r);
  float a = max(ring, dot);
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor, a);
}`

/**
 * ROUTE's line and ring. Reads only whether a route is shown, so with none (nearly always) a landing, a zoom or a move
 * of the view re-renders nothing here; the part that follows the view is mounted only while a route is shown.
 */
export function SpriteRoute({ axes }: { axes: ViewAxes }): JSX.Element | null {
  const route = useSpriteFollow((s) => s.route)
  return route ? <SpriteRouteDrawn axes={axes} route={route} /> : null
}

function SpriteRouteDrawn({ axes, route }: { axes: ViewAxes; route: SpriteRouteShown }): JSX.Element | null {
  const anchor = useCyberspace((s) => s.anchor)
  const scaleExp = useCyberspace((s) => s.scaleExp)
  const plane = useCyberspace((s) => s.anchorPlane)
  const shown = route !== null && route.plane === plane ? route : null

  const line = useMemo(() => {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(VERTS * 3), 3))
    g.setAttribute('color', new BufferAttribute(new Float32Array(VERTS * 3), 3))
    g.setDrawRange(0, 0)
    return g
  }, [])
  const ring = useMemo(() => {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(3), 3))
    return g
  }, [])
  const lineMaterial = useMemo(() => new LineBasicMaterial({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, depthTest: false, fog: false, toneMapped: false }), [])
  const ringMaterial = useMemo(() => new ShaderMaterial({
    uniforms: { uSize: { value: ROUTE_RING_PX }, uColor: { value: new Color(1, 1, 1) } },
    vertexShader: RING_VERTEX,
    fragmentShader: RING_FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
  }), [])
  const lineObject = useMemo(() => {
    const l = new Line(line, lineMaterial)
    l.frustumCulled = false
    l.raycast = noRaycast
    l.userData = AMBIENT
    l.renderOrder = 5
    return l
  }, [line, lineMaterial])
  useEffect(() => () => { line.dispose(); ring.dispose(); lineMaterial.dispose(); ringMaterial.dispose() }, [line, ring, lineMaterial, ringMaterial])

  const frame = useRef<RouteFrame | null>(null)
  const base = useRef<[number, number, number]>([0, 0, 0])
  const count = useRef(0)
  /** The buffer was written again since the last frame: that frame uploads all of it, not only the moving point. */
  const rewritten = useRef(false)
  /** The glide the sprite is in, for its place each frame; read again when it ends. */
  const glide = useRef<Glide | null>(null)
  const mtp = useRef<{ book: MtpBook; version: number } | null>(null)

  // The route, written again when it or the view changes: never per frame.
  useLayoutEffect(() => {
    if (!shown) { frame.current = null; line.setDrawRange(0, 0); return }
    const s = shown.sprite
    const at = { x: alignTo(anchor.x, scaleExp), y: alignTo(anchor.y, scaleExp), z: alignTo(anchor.z, scaleExp) }
    const f: RouteFrame = { cell: 2 ** scaleExp, axis: [AXIS[axes.right.axis], AXIS[axes.up.axis], AXIS[axes.out.axis]], dir: [axes.right.dir, axes.up.dir, axes.out.dir], at }
    base.current = [Number(s.bx - at.x), Number(s.by - at.y), Number(s.bz - at.z)]
    const position = line.getAttribute('position') as BufferAttribute
    const colour = line.getAttribute('color') as BufferAttribute
    const p = position.array as Float32Array
    const c = colour.array as Float32Array
    const n = Math.min(shown.points.length / 3, VERTS - 1)
    const [r0, g0, b0] = routeColour(s)
    const full = Math.max(r0, g0, b0, 1e-6)
    const r = (r0 / full) * ROUTE_TOP, g = (g0 / full) * ROUTE_TOP, b = (b0 / full) * ROUTE_TOP
    for (let i = 0; i < n; i++) routePlace(p, i * 3, base.current, shown.points, i * 3, f)
    for (let i = 0; i <= n; i++) {
      const light = routeLight(n === 0 ? 1 : i / n)
      c[i * 3] = r * light; c[i * 3 + 1] = g * light; c[i * 3 + 2] = b * light
    }
    // Until the first frame, the line ends at its last turn.
    p[n * 3] = p[(n - 1) * 3]; p[n * 3 + 1] = p[(n - 1) * 3 + 1]; p[n * 3 + 2] = p[(n - 1) * 3 + 2]
    count.current = n + 1
    line.setDrawRange(0, n + 1)
    position.clearUpdateRanges()
    rewritten.current = true
    position.needsUpdate = true
    colour.needsUpdate = true
    ;(ringMaterial.uniforms.uColor.value as Color).setRGB(r * RING_GAIN, g * RING_GAIN, b * RING_GAIN)
    frame.current = f
    glide.current = null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, anchor.x, anchor.y, anchor.z, scaleExp, axes, line, ringMaterial])

  useFrame(() => {
    const f = frame.current
    if (!f || !shown) return
    const sMs = worldNow() * 1000 - 1000 * LAG
    const at = glideNow(shown, sMs, glide, mtp)
    if (!at) return
    const position = line.getAttribute('position') as BufferAttribute
    routePlace(position.array as Float32Array, (count.current - 1) * 3, base.current, at, 0, f)
    // Only the moving point goes to the GPU, but all of it the frame after the route was written again.
    position.clearUpdateRanges()
    if (!rewritten.current) position.addUpdateRange((count.current - 1) * 3, 3)
    rewritten.current = false
    position.needsUpdate = true
    const rp = ring.getAttribute('position') as BufferAttribute
    routePlace(rp.array as Float32Array, 0, base.current, at, 0, f)
    rp.needsUpdate = true
  })

  if (!shown) return null
  return (
    <group name="sprite-route">
      <primitive object={lineObject} />
      <points geometry={ring} material={ringMaterial} frustumCulled={false} raycast={noRaycast} userData={AMBIENT} renderOrder={6} />
    </group>
  )
}

/** The glide the route's sprite is in, and the sprite time it was read at. */
interface Glide { A: ArrayLike<number>; B: ArrayLike<number> | null; m0: number; m1: number; straight: boolean; read: number }
/** A resting sprite's glide is read again this often, ms: a new block can start the next one. */
const REREAD_MS = 1000

/** Where the route's sprite is at sprite time `sMs` (sprite units from its base): from the glide it is in, read again from the blocks when it is over. */
export function glideNow(
  shown: SpriteRouteShown,
  sMs: number,
  glide: { current: Glide | null },
  mtp: { current: { book: MtpBook; version: number } | null },
): [number, number, number] | null {
  // A Stirring keeps the wall clock, not the chain's (lib/sprites/trailFollower.ts trailPointAt): where it is now.
  if (shown.sprite.kind === 'trail') return trailPointAt(shown.sprite, sMs + 1000 * LAG)
  const g = glide.current
  if (!g || sMs > g.m1 || sMs - g.read > REREAD_MS) {
    const b = pageBlocks()
    const clock = b.clock()
    if (clock === null) return g ? headAt(g, sMs) : null
    const v = b.version()
    if (!mtp.current || mtp.current.version !== v) mtp.current = { book: new MtpBook(b.time), version: v }
    const now = pathNow(shown.sprite, sMs + 1000 * LAG, { clock, time: b.time, hash: b.hash, mtp: mtp.current.book })
    if (!now || isMissing(now)) return g ? headAt(g, sMs) : null
    glide.current = { A: now.A, B: now.B, m0: now.m0, m1: now.m1, straight: shown.sprite.kind === 'traveller', read: sMs }
  }
  return headAt(glide.current!, sMs)
}
