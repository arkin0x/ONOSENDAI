/**
 * Rooms.tsx — the aligned-subtree lattice, drawn as the building you are in.
 *
 * Per §4.5 an aligned subtree of height h has base `(v >> h) << h` and owns 2^h
 * leaves per axis, so the blocks are fixed and universal: everyone standing in
 * one computes the same root without communicating. They are a property of the
 * SPACE, not of you.
 *
 * This used to draw only the nest containing the avatar, six boxes deep,
 * recomputed on every move. That was egocentric and it read wrong: the boxes
 * looked attached to you, so moving felt like the rooms teleported rather than
 * like you walked into the next one. Worse, it hid the structure that generates
 * them. A cube is three per-axis rulers crossing, and everything you actually
 * want to know (which way is cheap, what leaving costs) lives in the rulers.
 *
 * So the lattice is drawn instead, at two heights, across the whole view whether
 * or not you are inside any given cell. Nothing appears or vanishes when you
 * move. You are simply in a different cell of a grid that was already there.
 *
 * Two heights rather than six because wall density halves with each height, so
 * the fine grid carries the texture and the coarse one carries the structure.
 * Both are measured from the scale floor: at scaleExp s the cheapest possible
 * crossing is already height s+1, so anything below that is sub-cell and cannot
 * be drawn.
 *
 * In WALK the boxes are walls as well as edges (arkinox, 2026-10-13): you are
 * inside them in first person, so the six faces of one box carry a grid in
 * its own ramp color, as dense as the wall is hard, in the look of the h84
 * cyberspace lattice. A box of height h has h lines in every 10 cells along
 * each direction of each face (10 gibsons at 2^0), evenly spaced, so an h5
 * wall is visibly five times as busy as an h1 wall. Faint, never above 20%
 * opacity. The grid sits still: diagonal stripes that scrolled down the
 * walls came first, and they did not hold a place on the floor or ceiling,
 * which a grid on all six faces does (arkinox, 2026-10-13).
 *
 * Only one box is drawn at a time, the one most relevant to where you are
 * walking (lib/walkWall.ts pickWall): you are inside every box of the nest at
 * once, and three sets of walls on top of each other said nothing. The wall
 * breathes, fading to nothing and back to its ceiling on a slow cycle, so it
 * never settles into a fixed screen in front of the room; WALL_BREATHES turns
 * that off.
 *
 * Drawn after the shards (WALL_RENDER_ORDER): shard faces are transparent
 * too, so both are sorted in the same list, and a wall drawn before them,
 * writing no depth, was painted over by every shard whatever its depth. Every
 * shard looked in front of every wall, which is the opposite of what a wall
 * is for.
 */

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useNewcomerView } from '../newcomer/useNewcomer'
import { useFrame } from '@react-three/fiber'
import { BoxGeometry, BufferAttribute, BufferGeometry, Color, DoubleSide, type Mesh, ShaderMaterial, Vector3 } from 'three'
import { formatOps, stepFor, type Position, type ViewAxes } from '../lib/space'
import { subtreeCantorOps } from 'cyberspace-core'
import { AXIS_BITS } from 'cyberspace-core'
import { latticeShade } from '../lib/palette'
import { pickWall } from '../lib/walkWall'
import { walkEye } from '../lib/walkEye'

import { WorldLabel } from './WorldLabel'
import { NEAR_FADE_LINES } from './nearFade'
import { NO_BLOOM_BLEND } from './shardFaces'
import { alignedOrigin, useCyberspace, type CyberspaceState } from '../store/useCyberspace'
import { useMarkerSurvey } from '../store/markerSurvey'

/**
 * The heights drawn, as an excess above the current scale floor, and how many
 * lattice cells either side of the one you occupy each of them reaches.
 *
 * Three consecutive levels rather than two spaced apart. With only h+3 and h+5
 * the intervening level is missing, so the relationship between them has to be
 * taken on trust; with h+3, h+4 and h+5 each box is visibly twice the last and
 * each costs visibly twice as much to leave. The doubling is the protocol's
 * whole shape, and consecutive levels are what put it on screen rather than in
 * a footnote.
 *
 * `span` is how many lattice cells either side of the one you occupy a level
 * reaches. All are 0, so each level draws exactly the cell you are in and the
 * three nest: the room, the room that room is in, and so on outward. "You" is
 * the cursor or the avatar the camera frames, not the last published move
 * (nestCentre, below; owner, 2027-01-02).
 *
 * It has come down twice. The lattice first ran the full width of the view at
 * two heights, 147 lines each 48 cells long, which under perspective turns into
 * a web of diagonal streaks rather than a building. Bounding the fine level to
 * its immediate neighbours cut that to 60 segments, but 27 cells of grid still
 * competes with the two things that matter, the cell you are in and the box you
 * are about to pay for. Now 24 segments and 480 cells of ink, against 7056 at
 * the start.
 *
 * The cost of drawing only the containing cell is that it jumps to the adjacent
 * one when you cross a boundary, which is the egocentric reading this moved away
 * from. That is survivable now in a way it was not before: the crossing flash
 * marks the moment, the covering box shows the move ahead of time, and the
 * avatar visibly travels, so a box changing is explained by three other things
 * on screen rather than being an unexplained jump.
 */
const LEVELS: Array<{ d: number; span: number; opacity: number; wall: number }> = [
  { d: 3, span: 0, opacity: 0.22, wall: 0.08 },
  { d: 4, span: 0, opacity: 0.28, wall: 0.1 },
  { d: 5, span: 0, opacity: 0.36, wall: 0.12 },
]

/** How many cells the line count is given per: h lines in every this many. */
export const GRID_SPAN_CELLS = 10

/**
 * The grid pitch for a wall of height `height`, in cells along a face:
 * `height` lines in every GRID_SPAN_CELLS, evenly spaced.
 */
export function gridPeriod(height: number): number {
  return GRID_SPAN_CELLS / Math.max(1, height)
}

/** Closer than this many pixels, a wall's lines thin out instead of filling in. */
export const GRID_MIN_PX = 3

/**
 * How a grid of `spacingPx` pixels between lines is drawn: lines every
 * `every` pitches at full strength, and the lines halfway between those at
 * `between`. At GRID_MIN_PX or wider every line is drawn. Closer, every other
 * line fades out as the spacing halves, then every other of the rest, so a
 * hard wall seen from far off stays a grid rather than a solid sheet. The
 * fragment shader computes exactly this.
 */
export function gridLod(spacingPx: number): { every: number; between: number } {
  if (!(spacingPx > 0)) return { every: Infinity, between: 0 }
  const level = Math.log2(GRID_MIN_PX / spacingPx)
  if (level <= 0) return { every: 1, between: 1 }
  const k = 2 ** Math.floor(level)
  return { every: 2 * k, between: 1 - (level - Math.floor(level)) }
}

/** Whether a wall breathes (fades to nothing and back). False holds it at its ceiling. */
export const WALL_BREATHES = true
/** Seconds for one breath of a wall: from nothing up to its ceiling and back. */
export const WALL_BREATH_SECONDS = 7

/**
 * Walls draw after everything at the default order, the shards included,
 * which are transparent and so sorted in the same list. Depth-tested and
 * writing no depth: a shard in front of a wall hides it, a wall in front of
 * a shard tints over it, and walls never hide each other.
 */
export const WALL_RENDER_ORDER = 10

/**
 * One shader for every wall. On each face the two coordinates in its plane
 * are measured from the box's own corner, so a wall's lines sit still on it
 * and meet at its edges. Lines are about a pixel wide whatever the distance
 * (the derivative sizes them) and thin out by gridLod's rule where they
 * crowd. `time` drives only the breath, a raised cosine: 0 at the start of a
 * cycle and the full ceiling at its middle.
 */
const GRID_VERTEX = `
varying vec3 vLocal;
varying vec3 vNormal;
uniform vec3 corner;
void main() {
  // The box is one unit cube scaled and placed by its mesh, so the lines
  // are measured in the render frame, from the box's own corner.
  vLocal = (modelMatrix * vec4(position, 1.0)).xyz - corner;
  vNormal = normal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`
const GRID_FRAGMENT = `
varying vec3 vLocal;
varying vec3 vNormal;
uniform vec3 color;
uniform float opacity;
uniform float period;
uniform float time;
// One pixel-wide line at every multiple of p along u, or 0.
float lineAt(float u, float p, float px) {
  float f = fract(u / p);
  float d = min(f, 1.0 - f) * p / px;
  return 1.0 - smoothstep(0.5, 1.5, d);
}
// The lines along one in-plane coordinate, thinned as gridLod says.
float axisLines(float u) {
  float px = max(fwidth(u), 1e-6);
  float level = log2(${GRID_MIN_PX.toFixed(1)} * px / period);
  if (level <= 0.0) return lineAt(u, period, px);
  float k = exp2(floor(level));
  float between = 1.0 - fract(level);
  return max(lineAt(u, period * 2.0 * k, px), between * lineAt(u, period * k, px));
}
void main() {
  vec3 n = abs(vNormal);
  vec2 uv = n.x > 0.5 ? vLocal.yz : (n.y > 0.5 ? vLocal.xz : vLocal.xy);
  float a = max(axisLines(uv.x), axisLines(uv.y));
  if (a <= 0.0) discard;
  float breath = ${WALL_BREATHES ? `0.5 - 0.5 * cos(6.2831853 * time / ${WALL_BREATH_SECONDS.toFixed(4)})` : '1.0'};
  gl_FragColor = vec4(color, opacity * breath * a);
}`

/**
 * The walls' clock, in seconds, written once a frame while walking. It wraps
 * at a whole number of breaths, so the breath stays continuous across the
 * wrap and the float never grows past what a phone's shader holds precisely.
 */
const WALL_CLOCK_WRAP = WALL_BREATH_SECONDS * 5
const WALL_TIME = { value: 0 }

/**
 * Write the walls' clock for this frame. Every grid material shares it, so
 * whatever draws a grid this frame (the WALK walls, the deploy region box)
 * calls this, and two callers in one frame write the same value.
 */
export function tickWallClock(): void {
  WALL_TIME.value = (performance.now() / 1000) % WALL_CLOCK_WRAP
}

/**
 * One wall's material, made once per walk and kept: a landing moves the box
 * and changes its numbers, and both are written in place (setGrid). Built
 * fresh on every landing, the old one's disposal released the program and
 * the new one compiled it again, a shader link on the main thread at every
 * step of a walk, which is what the walk's hitch at each landing measured
 * as (2026-10-13).
 *
 * Every grid is kept out of the bloom (shardFaces.ts NO_BLOOM_BLEND): its
 * lines tint what is behind them and write no alpha. Blended ordinarily, each
 * line wrote its faint breathing alpha over what was behind it and erased the
 * bloom's tag there. TERRAIN's chunk edges lie on the WALK walls' lines (a
 * chunk is an aligned h5 box), so an edge kept only that faint alpha: a
 * compositor that clamps colour to alpha (arkinox's) drew it dark as the wall
 * breathed out, and the bloom read it as light as the wall breathed in, a
 * webbed glow round the grid's lines (owner, 2026-12-01). Rock and shard faces
 * behind a wall lost their tag the same way, and a deploy box's grid washed a
 * castle courtyard white-green (owner, 2026-11-16), which is why the deploy
 * box and door rooms already drew their grids so.
 */
export function gridMaterial(): ShaderMaterial {
  return Object.assign(new ShaderMaterial({
    vertexShader: GRID_VERTEX,
    fragmentShader: GRID_FRAGMENT,
    uniforms: {
      color: { value: new Color() },
      opacity: { value: 0 },
      period: { value: 1 },
      corner: { value: new Vector3() },
      // Shared by every wall, so one write a frame moves them all.
      time: WALL_TIME,
    },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    // One pass, not three's back-then-front pair (see ShardMesh).
    forceSinglePass: true,
    toneMapped: false,
    // The breath's clock is the only uniform that moves on its own, and slowly (a breath is 7 s): the main view's
    // frame gate leaves it out (lib/frameGate.ts), so a breathing wall moves at the idle rate rather than holding
    // every frame of a still WALK. A landing moves the box, which the gate still sees.
    userData: { ambient: true },
  }), NO_BLOOM_BLEND)
}

/** A wall's numbers for its box: its ramp color, ceiling and grid pitch. */
export function setGrid(m: ShaderMaterial, color: string, opacity: number, height: number, corner: [number, number, number]): void {
  ;(m.uniforms.color.value as Color).set(color)
  m.uniforms.opacity.value = Math.min(0.2, opacity)
  m.uniforms.period.value = gridPeriod(height)
  ;(m.uniforms.corner.value as Vector3).set(corner[0], corner[1], corner[2])
}

/** The one box every wall is drawn from, scaled and placed by its mesh. */
export const UNIT_BOX = new BoxGeometry(1, 1, 1)

interface Props {
  axes: ViewAxes
  /**
   * Surround the scene's anchor rather than the cursor: Cyberspace TV, whose tape is another time and whose subject the
   * scene is anchored on, while your own cursor steps aside.
   */
  onAnchor?: boolean
}

/**
 * The place the nest surrounds: what the camera frames (useCyberspace cursorOffset). The cursor whenever it can be
 * driven, which is the walker in WALK and MAIN (a ship's seat flies the same walker), VIEW's cursor, and the cursor of
 * a hop being lined up; the anchor otherwise, when the scene shows someone else's chain, your own history or a plain
 * look at a thing, where no cursor of yours is on show.
 *
 * The anchor alone is where your chain was last published, which is not where you are (owner, 2027-01-02: "the hX
 * boxes don't seem to follow the cursor/avatar anymore ... I need the cursor/avatar to always be within the
 * appropriate hx boxes so you can see where boundaries are going to be"). Fluid WALK publishes on a stop, every 10 s
 * or at a wall (lib/walkAnchor.ts, #1343), and VIEW's cursor roams a whole field before the view re-anchors
 * (useCyberspace rideView), so boxes drawn round the anchor were left behind by both.
 */
export function nestCentre(s: Pick<CyberspaceState, 'cursor' | 'anchor' | 'canDrive'>): Position {
  return s.canDrive() ? s.cursor : s.anchor
}

/**
 * Offsets, in cells, of the lattice planes bounding a neighbourhood of cells around `here`, written into `out`
 * (length 2 * span + 2).
 *
 * The planes sit at world multiples of 2^h. Both those and the render origin are multiples of the cell step, so the
 * division is exact and offsets land on whole cells. One plane is found in bigints; the rest are whole multiples of
 * 2^(height - scaleExp) cells (at most 2^5) past it.
 */
function latticeOffsets(
  out: number[], here: bigint, origin: bigint, scaleExp: number, height: number, span: number,
): void {
  const h = BigInt(height)
  const stride = 1n << h
  const base = (here >> h) << h
  // Half a cell back: a cell drawn at integer index i spans [i - 0.5, i + 0.5]
  // (pointCentre in lib/space.ts is the convention's statement), so a block
  // boundary, which is the FACE between two cells, sits on a half-integer.
  // The sector cage, the covering box and the markers already draw it there;
  // these walls used to sit on the integers, half a cell into the block,
  // cutting through the cell they should have bounded.
  const first = Number((base - BigInt(span) * stride - origin) / stepFor(scaleExp)) - 0.5
  const cells = 2 ** (height - scaleExp)
  for (let i = 0; i < out.length; i++) out[i] = first + i * cells
}

/** How many floats a grid of `n` planes per axis takes: n * n lines along each of the three axes, two ends of three. */
function gridFloats(n: number): number {
  return n * n * 3 * 2 * 3
}

/**
 * A 3D grid of lines at the given lattice offsets, written into `v` in place.
 *
 * Each line runs only between the first and last plane of its own axis, so the
 * whole thing is a closed block of cells rather than an infinite grid.
 */
function writeGrid(
  v: Float32Array, right: readonly number[], up: readonly number[], out: readonly number[], axes: ViewAxes,
): void {
  const rd = axes.right.dir, ud = axes.up.dir, od = axes.out.dir
  const r0 = right[0], r1 = right[right.length - 1]
  const u0 = up[0], u1 = up[up.length - 1]
  const o0 = out[0], o1 = out[out.length - 1]
  let k = 0
  const put = (r: number, u: number, o: number): void => { v[k++] = r * rd; v[k++] = u * ud; v[k++] = o * od }
  for (const u of up) for (const o of out) { put(r0, u, o); put(r1, u, o) }
  for (const r of right) for (const o of out) { put(r, u0, o); put(r, u1, o) }
  for (const r of right) for (const u of up) { put(r, u, o0); put(r, u, o1) }
}

/** One level of the nest at one zoom: made once per zoom, placed in place whenever what it surrounds changes cell. */
interface Level {
  scaleExp: number
  height: number
  span: number
  geometry: BufferGeometry
  positions: BufferAttribute
  /** The planes on each render slot (right, up, out), in cells from the render origin. */
  offs: [number[], number[], number[]]
  /** The same box as a solid, for WALK's walls: its extent on each render axis, signs applied as writeGrid applies them. */
  box: { height: number; min: [number, number, number]; size: [number, number, number] }
  /** Dead centre of the cell, where its caption sits (read each frame by the label, never made again). */
  labelAt: [number, number, number]
  follow: () => [number, number, number]
  wall: number
  color: string
  opacity: number
  label: string | null
}

export function Rooms({ axes, onAnchor = false }: Props): JSX.Element {
  // The newcomer view hides movement proof terms (newcomer/reveal.ts 'proof-labels'): the boxes stay, their ops to leave labels go.
  const plain = useNewcomerView()
  const anchor = useCyberspace((s) => s.anchor)
  const scaleExp = useCyberspace((s) => s.scaleExp)
  const walking = useCyberspace((s) => s.walking)
  // The render origin: everything in the scene is drawn from the anchor's aligned cell.
  const origin = useMemo(() => alignedOrigin(anchor, scaleExp), [anchor, scaleExp])

  const levels = useMemo<Level[]>(() => {
    // Nothing above the axis width exists to be drawn. At scaleExp 84 the three
    // levels would be h87, h88 and h89, which are not boundaries of an 85-bit
    // axis; the whole space is one cell by then and the nest has run out.
    return LEVELS.filter(({ d }) => scaleExp + d <= AXIS_BITS).map(({ d, span, opacity, wall }, i) => {
      const height = scaleExp + d
      const n = 2 * span + 2
      const positions = new BufferAttribute(new Float32Array(gridFloats(n)), 3)
      const geometry = new BufferGeometry()
      geometry.setAttribute('position', positions)
      const labelAt: [number, number, number] = [0, 0, 0]
      return {
        scaleExp,
        height,
        span,
        geometry,
        positions,
        offs: [new Array<number>(n).fill(0), new Array<number>(n).fill(0), new Array<number>(n).fill(0)],
        box: { height, min: [0, 0, 0], size: [0, 0, 0] },
        labelAt,
        follow: () => labelAt,
        wall,
        // Hue from the crossing height, lightness from the level. The walls of
        // this grid ARE crossings, so the grid climbs the same ramp the legend
        // documents as you zoom out.
        color: latticeShade(height, i),
        opacity,
        // Named, once, on the cell holding the cursor or avatar. An 8-cell box is
        // meaningless until you know it is a height-27 wall costing 134M to
        // cross, and that number changes with zoom while the box does not.
        //
        // What it costs to LEAVE this cell, on one axis, at the cheapest wall.
        //
        // This used to quote subtreeCantorOps(height), which is a different
        // quantity entirely: the priciest move that stays INSIDE the cell. You
        // cannot leave a height-h box without an LCA height above h, since two
        // positions share that box exactly when their crossing height is h or
        // less, so the floor to get out is subtreeCantorOps(h + 1). For the fine
        // grid the label read 7 when the real minimum is 15.
        //
        // A floor rather than a figure, because walls are not all the same
        // height. Every boundary of the height-3 lattice is at least height 4,
        // but the one at a multiple of 128 is height 8, and the ruler of
        // nested walls means a cell's six faces can each cost differently.
        //
        // Except the h85 box, which is the whole of cyberspace: there is no
        // outside to leave to, so a price for leaving it is nonsense, and at
        // the CYBERSPACE view it hung in the middle of the scene saying so.
        label: height === AXIS_BITS ? null : `h${height}  ${formatOps(subtreeCantorOps(height + 1))}+ ops to leave`,
      }
    })
  }, [scaleExp])
  // The geometries are made once per zoom and written in place; a BufferGeometry's
  // GL buffers live until dispose() or context loss, so the old zoom's go here.
  useEffect(() => () => { for (const l of levels) l.geometry.dispose() }, [levels])

  // WALK's walls: one material per level slot, made when the walk starts and
  // disposed when it ends. A crossing re-places the boxes and rewrites their
  // numbers in place below; nothing is built or compiled per step.
  const materials = useMemo(() => (walking ? LEVELS.map(() => gridMaterial()) : []), [walking])
  useEffect(() => () => { for (const m of materials) m.dispose() }, [materials])
  const wallMeshes = useRef<Array<Mesh | null>>([])

  /**
   * FOLLOWING (owner, 2027-01-02). The boxes are placed round nestCentre's cell straight from the store, inside the
   * very change that moves it: a crossing lands inside a frame (the walk's, a ship's), often several in one frame at
   * speed, and a React render of the new place would come after that frame was drawn, a frame late at every crossing.
   * Only a change of cell writes anything: the finest level's cell decides, since every coarser box follows from it.
   * Then each level's lines are rewritten in place (at most 72 floats), its wall moved and its caption's place set.
   * Nothing is made: no geometry, no array, no material.
   *
   * What React draws from (the levels, the origin, the axes, the wall materials) is read from `live`, kept current on
   * every render, and a change to any of it places the boxes again before the frame is drawn (the layout effect).
   */
  const live = useRef({ levels, origin, axes, materials, onAnchor })
  live.current = { levels, origin, axes, materials, onAnchor }
  const placed = useRef<{ at: Position | null; x: bigint; y: bigint; z: bigint }>({ at: null, x: -1n, y: -1n, z: -1n })
  const place = useRef((force: boolean): void => {
    const { levels: ls, origin: o, axes: ax, materials: ms, onAnchor: still } = live.current
    if (ls.length === 0) return
    const s = useCyberspace.getState()
    const at = still ? s.anchor : nestCentre(s)
    const p = placed.current
    if (!force && at === p.at) return
    p.at = at
    const fine = BigInt(ls[0].height)
    const x = at.x >> fine, y = at.y >> fine, z = at.z >> fine
    if (!force && x === p.x && y === p.y && z === p.z) return
    p.x = x; p.y = y; p.z = z
    const slots = [ax.right, ax.up, ax.out] as const
    ls.forEach((l, i) => {
      for (let k = 0; k < 3; k++) latticeOffsets(l.offs[k], at[slots[k].axis], o[slots[k].axis], l.scaleExp, l.height, l.span)
      writeGrid(l.positions.array as Float32Array, l.offs[0], l.offs[1], l.offs[2], ax)
      l.positions.needsUpdate = true
      for (let k = 0; k < 3; k++) {
        const arr = l.offs[k], dir = slots[k].dir
        const a = arr[0] * dir, b = arr[arr.length - 1] * dir
        const lo = Math.min(a, b)
        l.box.min[k] = lo
        l.box.size[k] = Math.max(a, b) - lo
        // Dead centre of the cell. Each level captions its own box rather than
        // the three stacking into one block: a caption sitting inside the volume
        // it describes needs no reading order to connect it to its cell.
        //
        // Centres cannot coincide the way top corners could. A cell sits in one
        // half of its parent on every axis, so its centre is always offset from
        // the parent's by a quarter of the parent's width, whereas their top
        // faces are flush whenever the child is in the upper half.
        l.labelAt[k] = lo + l.box.size[k] / 2
      }
      const m = ms[i]
      const mesh = wallMeshes.current[i]
      if (!m || !mesh) return
      const { min, size } = l.box
      mesh.scale.set(size[0], size[1], size[2])
      mesh.position.set(min[0] + size[0] / 2, min[1] + size[1] / 2, min[2] + size[2] / 2)
      setGrid(m, l.color, l.wall, l.height, min)
    })
  })
  useLayoutEffect(() => { place.current(true) }, [levels, origin, axes, materials, onAnchor])
  useEffect(() => useCyberspace.subscribe(() => place.current(false)), [])

  // One wall at a time (lib/walkWall.ts), chosen against the eye every frame
  // and shown by visibility alone, so walking re-renders nothing.
  const shownWall = useRef<number | null>(null)
  const boxes = useMemo(() => levels.map((l) => l.box), [levels])
  const eye = useMemo<[number, number, number]>(() => [0, 0, 0], [])
  useFrame(() => {
    if (materials.length === 0) { shownWall.current = null; return }
    // The Region Marker's size survey walls the chosen tier's region itself (MarkerSurveyBox.tsx): the nest's walls,
    // which follow the 2^x zoom and not the tier, stand down under it, or a box twice or four times the region's
    // size glowed round the outline.
    if (useMarkerSurvey.getState().active) {
      shownWall.current = null
      for (const m of wallMeshes.current) if (m) m.visible = false
      return
    }
    tickWallClock()
    eye[0] = walkEye.x; eye[1] = walkEye.y; eye[2] = walkEye.z
    const pick = pickWall(boxes, eye, shownWall.current)
    shownWall.current = pick
    levels.forEach((l, i) => { const m = wallMeshes.current[i]; if (m) m.visible = l.height === pick })
  })

  return (
    // Named so the browser harness can tell the boxes are mounted.
    <group name="rooms">
      {materials.length > 0 && levels.map((_, i) => (
        <mesh key={`wall-${i}`} ref={(m) => { wallMeshes.current[i] = m }} visible={false} geometry={UNIT_BOX} material={materials[i]} frustumCulled={false} renderOrder={WALL_RENDER_ORDER} />
      ))}
      {/* The nest's outlines and captions stand down in WALK, where the one
          walled box is the one on show and the outlines around it clashed
          with it (arkinox, 2026-10-13). HOP and VIEW keep them. */}
      {!walking && levels.map((l) => (
        <group key={l.height}>
          <lineSegments geometry={l.geometry} frustumCulled={false}>
            {/* Faded out right at the eye, as the world's lines are (scene/nearFade.ts). */}
            <lineBasicMaterial color={l.color} toneMapped={false} transparent opacity={l.opacity} {...NEAR_FADE_LINES} />
          </lineSegments>
          {l.label !== null && !plain && (
            <WorldLabel
              text={l.label}
              color={l.color}
              follow={l.follow}
              align="center"
              px={9}
              opacity={0.75}
            />
          )}
        </group>
      ))}
    </group>
  )
}
