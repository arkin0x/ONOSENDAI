/**
 * FollowDots.tsx: the terrain dots, following you (owner, 2026-12-22: "you leave them behind almost immediately. would it
 * be possible to make them persist?").
 *
 * The dots of ShaderPointField.tsx are the cells of a cube worked out where the cursor last came to rest, so at speed you
 * fly out of them. Here every cell round you has a dot at every moment. The points are a fixed buffer, one per slot of a
 * cube that wraps (lib/terrainRing.ts): the vertex shader finds each slot's place round the cell you are in from three
 * small whole numbers, so moving moves the dots with no geometry rebuilt, and they cannot be outrun. The CPU writes only
 * the slots that changed hands (a face of the cube per step) and the ones whose K has just arrived.
 *
 * A cell whose K is not known yet is drawn in the waiting look (dotLooks.ts). When it arrives the dot eases to its own
 * colour and size, or out if its K is 0 and it has no dot, each at a moment of its own (slotDelay), so they never turn
 * together. A cell that was already known when it came in is in its own colour from the start.
 *
 * The K is worked out for a cube centred up to LEAD_MAX cells ahead of you, nearest rows first, at most every ASK_MS,
 * by the same workers and the same cache as before; what was asked for a place you have left and nobody has begun is
 * dropped. It never waits for you to stop.
 *
 * In a ship they dim as it picks up speed, all by one number (lib/ships/dotDim.ts): at speed their rows line up and seem to
 * slide sideways.
 *
 * Every pow, division and smoothstep here is guarded: one pixel that is not a number is a black square on a phone.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Matrix4, ShaderMaterial, Vector3, type Points } from 'three'
import type { Plane } from 'cyberspace-core'
import type { AxisName, Position, ViewAxes } from '../lib/space'
import { committedAnchor, committedScale } from '../lib/renderFrame'
import { dropRunsOf, isKeyPending, onTerrainData, readKey, requestRun, type RunSpec } from '../lib/terrainCache'
import { leadCells, RING_RADIUS, RING_SIZE, slotDelay, TerrainRing } from '../lib/terrainRing'
import { DotDim } from '../lib/ships/dotDim'
import { shipFlight } from '../lib/ships/flight'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { useCyberspace } from '../store/useCyberspace'
import { FIELD_DOTS_ORDER, TERRAIN_COLOR_GLSL } from './ShaderPointField'
import type { DotLook } from './dotLooks'
import { discView } from './pointDisc'

/** Seconds a dot takes to ease from the waiting look to its own, and the most it may wait before it starts. */
const EASE_S = 0.9
const SPREAD_S = 1.4
/** The same for someone who asked for less motion: one short fade, all at once. */
const EASE_REDUCED_S = 0.25
/** Seconds the whole field takes to come up after a zoom or a change of plane, when every dot in it is another cell. */
const APPEAR_S = 0.25
/** At least this many ms between two looks at what has arrived, and between two rounds of asking. */
const TAKE_MS = 60
const ASK_MS = 100
/** While something round you still waits, ask again this often: another's drop, or a worker that threw, may have lost it. */
const RETRY_MS = 1000
/** Seconds your speed is averaged over, to know how far ahead to ask. */
const SPEED_TAU = 0.15
/** Cells a second past which a leap is a jump and not a slow frame of a flight (the Skiff's afterburner is 64). */
const JUMP_SPEED = 150
/** After the rig (0) and Cyberspace TV's camera (0.5) have moved what the view is about, before the frame is drawn (1). */
const PRIORITY = 0.8

const vertexShader = /* glsl */ `
  // position is the slot, 0 to RING - 1 on each cyberspace axis: small whole numbers, never a place. See main.
  // K (0 to 16, or 255 while it is worked out), and the second it became known.
  attribute vec2 aCell;
  attribute float aDelay;

  uniform vec3 uPhase;
  uniform vec3 uCentre;
  uniform vec3 uFocus;
  uniform float uNow;
  uniform float uEase;
  uniform float uSpread;
  uniform float uAppear;
  uniform float uTime;
  uniform float uDpr;
  uniform float uViewShare;
  uniform float uFarPx;
  uniform float uNearPx;
  uniform float uKSpread;
  uniform float uNearRadius;
  uniform float uFadeStart;
  uniform float uFadeRadius;
  uniform vec3 uWaitColour;
  uniform float uWaitAlpha;
  uniform float uWaitPx;
  uniform float uWaitNearPx;

  varying vec3 vColour;
  varying float vAlpha;
  varying float vPx;
  varying float vPulse;

${TERRAIN_COLOR_GLSL}
  void main() {
    // How many slots on from the cube's lowest cell this one is, wrapped: whole numbers under 64, exact.
    vec3 q = position - uPhase;
    q += RING * step(q, vec3(-0.5));
    vec3 cell = q - HALF;

    // A ball round you, nothing by the cube's nearest face (ShaderPointField says why a ball).
    float rim = distance(cell, uCentre);
    float fade = (1.0 - smoothstep(uFadeStart, uFadeRadius, rim)) * uAppear;

    // Compared, not clamped: what clamp makes of a not-a-number is up to the chip, but no comparison with one is true. So a
    // broken K or time only waits (scripts/dots-nan-check.mjs).
    float waiting = (aCell.x >= 0.0 && aCell.x <= 16.0) ? 0.0 : 1.0;
    float k = waiting > 0.5 ? 0.0 : aCell.x;
    float has = step(0.5, k);
    float t = (uNow - aCell.y - aDelay * uSpread) / max(uEase, 0.01);
    t = (t > 0.0 && waiting < 0.5) ? min(t, 1.0) : 0.0;
    float own = t * t * (3.0 - 2.0 * t);

    float prox = clamp(1.0 - distance(cell, uFocus) / max(uNearRadius, 0.001), 0.0, 1.0);
    float near = prox * prox;
    float kFactor = k / 16.0;
    float px = mix(uFarPx * (1.0 - uKSpread + uKSpread * 2.0 * kFactor), uNearPx, near);
    float strong = step(0.7, kFactor);
    // The slot's own phase, small whole numbers again.
    px *= 1.0 + strong * 0.06 * sin(uTime * 2.5 + dot(position, vec3(0.37, 7.03, 13.57)));
    float waitPx = mix(uWaitPx, uWaitNearPx, near);

    // A cell of K 0 has no dot: it keeps the waiting size and colour and only fades.
    px = mix(waitPx, px, own * has);
    vColour = mix(uWaitColour, terrainColor(k), own * has);
    vPulse = own * strong;
    vAlpha = clamp(mix(uWaitAlpha, has, own) * fade, 0.0, 1.0);
    vPx = px > 0.0 ? px * uDpr : 0.0;
    // In a picture smaller than the screen, smaller by as much, and fainter under a pixel, as ShaderPointField's.
    float seen = vPx * uViewShare;
    vPx = max(seen, min(vPx, 1.0));
    float share = seen / max(vPx, 0.0001);
    vAlpha *= share * share;

    // Nothing to see: off the screen, so it is never rasterised.
    if (!(vAlpha >= 0.02)) {
      gl_PointSize = 1.0;
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    gl_PointSize = vPx;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(cell, 1.0);
  }
`

const fragmentShader = /* glsl */ `
  uniform float uTime;
  // How much of the dots a ship's speed leaves: 1, down to a twenty-fifth.
  uniform float uShip;

  varying vec3 vColour;
  varying float vAlpha;
  varying float vPx;
  varying float vPulse;

  void main() {
    // The same disc as ShaderPointField: solid to its rim, a couple of feathered pixels.
    float dist = length(gl_PointCoord - vec2(0.5));
    float edge = clamp(2.0 / max(vPx, 1.0), 0.04, 0.5);
    float alpha = (1.0 - smoothstep(1.0 - edge, 1.0, dist * 2.0)) * clamp(vAlpha, 0.0, 1.0);
    if (!(alpha >= 0.02)) discard;
    vec3 colour = vColour + vPulse * 0.15 * (1.0 - dist * 2.0) * (0.5 + 0.5 * sin(uTime * 3.0));
    // Last, so what is drawn at all is the same at any speed: no dot drops out before the others.
    gl_FragColor = vec4(clamp(colour, 0.0, 64.0), alpha * clamp(uShip, 0.0, 1.0));
  }
`

/** The buffers, one vertex a slot, made once: `cells` is the ring's own array, written in place. */
export function ringGeometry(cells: Float32Array): BufferGeometry {
  const n = RING_SIZE
  const slots = new Float32Array(n ** 3 * 3)
  const delays = new Float32Array(n ** 3)
  for (let s = 0; s < n ** 3; s++) {
    slots[s * 3] = s % n
    slots[s * 3 + 1] = Math.floor(s / n) % n
    slots[s * 3 + 2] = Math.floor(s / (n * n))
    delays[s] = slotDelay(s)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(slots, 3))
  g.setAttribute('aDelay', new BufferAttribute(delays, 1))
  const cell = new BufferAttribute(cells, 2)
  cell.setUsage(DynamicDrawUsage)
  g.setAttribute('aCell', cell)
  return g
}

const AXES: readonly AxisName[] = ['x', 'y', 'z']

/** Each cyberspace axis on screen: which render component runs along it, and which way. */
export function axisPlaces(axes: ViewAxes): Array<{ at: 0 | 1 | 2; dir: 1 | -1 }> {
  const screen = [axes.right, axes.up, axes.out]
  return AXES.map((a) => {
    const at = screen.findIndex((s) => s.axis === a) as 0 | 1 | 2
    return { at, dir: screen[at].dir as 1 | -1 }
  })
}

/**
 * Where the dots stand, worked out each frame from where the view is about: the two cubes, their timing, and the few
 * numbers the shader reads. Apart from React and the canvas, so a test can fly it.
 */
export class DotFollower {
  /** The cube drawn, round you, and the cube asked for, ahead of you. */
  readonly drawn = new TerrainRing(true)
  readonly asked = new TerrainRing()
  /** You, off the middle cell, along cyberspace x, y and z; within half a cell. */
  readonly frac: [number, number, number] = [0, 0, 0]
  /** The middle cell in render cells. */
  readonly middle: [number, number, number] = [0, 0, 0]
  /** When every dot last became another cell, in seconds. */
  since = -Infinity
  /** Cells a second along cyberspace x, y and z. */
  readonly speed: [number, number, number] = [0, 0, 0]
  /** New K has arrived since each cube last looked. */
  private news = { drawn: false, asked: false }
  private tookAt = -Infinity
  private askedAt = -Infinity
  /** Cells of the ball asked for that still wait. */
  left = 0
  private from: Position | null = null
  private origin: [bigint, bigint, bigint] = [0n, 0n, 0n]
  private last: { at: number; cell: [bigint, bigint, bigint]; frac: [number, number, number] } | null = null
  /** The middle cell, in whole cells from the anchor's, along each cyberspace axis. */
  private off: [number, number, number] = [NaN, NaN, NaN]
  private to: [bigint, bigint, bigint] = [0n, 0n, 0n]

  constructor(
    private readonly read: (key: string) => number | undefined,
    private readonly request: (run: RunSpec, keys: readonly string[]) => void,
    private readonly pending: (key: string) => boolean,
    private readonly drop: () => void,
  ) {}

  /** New K is in the cache. */
  arrived(): void { this.news.drawn = true; this.news.asked = true }

  /**
   * One frame: you at (x, y, z) render cells from the cell of `anchor`, at `now` ms.
   */
  step(x: number, y: number, z: number, anchor: Position, scaleExp: number, plane: Plane, places: ReadonlyArray<{ at: 0 | 1 | 2; dir: 1 | -1 }>, now: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return
    const { drawn } = this
    // Another zoom or plane: every dot is another cell.
    const other = scaleExp !== drawn.scaleExp || plane !== drawn.plane
    let moved = other
    if (anchor !== this.from || other) {
      this.from = anchor
      const s = BigInt(scaleExp)
      this.origin = [anchor.x >> s, anchor.y >> s, anchor.z >> s]
      moved = true
    }
    for (let a = 0; a < 3; a++) {
      const { at, dir } = places[a]
      const v = at === 0 ? x : at === 1 ? y : z
      const cell = Math.round(v)
      this.middle[at] = cell
      this.frac[a] = (v - cell) * dir
      // -0 and 0 are the same cell.
      const d = cell * dir + 0
      if (d !== this.off[a]) { this.off[a] = d; moved = true }
    }
    if (moved) {
      for (let a = 0; a < 3; a++) this.to[a] = this.origin[a] + BigInt(this.off[a])
      drawn.moveTo(this.to[0], this.to[1], this.to[2], scaleExp, plane, this.read)
      if (other) this.since = now / 1000
    }
    this.measure(now, other)

    if (this.news.drawn && now - this.tookAt >= TAKE_MS) {
      this.news.drawn = false
      this.tookAt = now
      drawn.takeIn(this.read, now / 1000)
    }
    if (now - this.askedAt >= ASK_MS) this.ask(now)
  }

  private measure(now: number, other: boolean): void {
    const c = this.drawn.centre
    if (!this.last) { this.last = { at: now, cell: [c[0], c[1], c[2]], frac: [...this.frac] }; return }
    const l = this.last
    const dt = (now - l.at) / 1000
    if (dt <= 0) return
    const k = 1 - Math.exp(-dt / SPEED_TAU)
    let cut = other
    for (let a = 0; a < 3; a++) {
      // The bigints are the same objects while the middle stays, so this costs nothing at rest.
      const gone = (l.cell[a] === c[a] ? 0 : Number(c[a] - l.cell[a])) + this.frac[a] - l.frac[a]
      // Farther than the cube in one frame, and faster than anything flies: a jump, which tells nothing of what comes next.
      if (Math.abs(gone) >= RING_SIZE && Math.abs(gone) > JUMP_SPEED * dt) cut = true
      this.speed[a] += (gone / dt - this.speed[a]) * k
      l.cell[a] = c[a]
      l.frac[a] = this.frac[a]
    }
    if (cut) this.speed.fill(0)
    l.at = now
  }

  private ask(now: number): void {
    const { asked, drawn, speed } = this
    const x = leadCells(speed[0]), y = leadCells(speed[1]), z = leadCells(speed[2])
    const c = drawn.centre
    const moved = asked.moveTo(x === 0 ? c[0] : c[0] + BigInt(x), y === 0 ? c[1] : c[1] + BigInt(y), z === 0 ? c[2] : c[2] + BigInt(z), drawn.scaleExp, drawn.plane, this.read) !== 'still'
    if (!moved && !(this.left > 0 && (this.news.asked || now - this.askedAt >= RETRY_MS))) return
    this.askedAt = now
    if (this.news.asked) { this.news.asked = false; asked.takeIn(this.read, 0) }
    // What was asked for the last place and no worker has begun goes, so it never stands ahead of what is wanted now.
    if (moved) this.drop()
    this.left = asked.ask(this.request, this.pending)
  }
}

export function dotMaterial(look: DotLook): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader,
    fragmentShader,
    defines: { RING: RING_SIZE.toFixed(1), HALF: RING_RADIUS.toFixed(1) },
    uniforms: {
      uPhase: { value: new Vector3() },
      uCentre: { value: new Vector3() },
      uFocus: { value: new Vector3() },
      uNow: { value: 0 },
      uEase: { value: EASE_S },
      uSpread: { value: SPREAD_S },
      uAppear: { value: 0 },
      uTime: { value: 0 },
      uShip: { value: 1 },
      uDpr: { value: 1 },
      uViewShare: discView,
      // A known dot is ShaderPointField's, number for number.
      uFarPx: { value: 1.3 },
      uNearPx: { value: 7.5 },
      uKSpread: { value: 0.35 },
      uNearRadius: { value: 3 },
      uFadeStart: { value: RING_RADIUS * 0.45 },
      uFadeRadius: { value: RING_RADIUS },
      uWaitColour: { value: new Vector3(...look.colour) },
      uWaitAlpha: { value: look.alpha },
      uWaitPx: { value: look.px },
      uWaitNearPx: { value: look.nearPx },
    },
    transparent: true,
    depthWrite: false,
    // Its slow pulse never stops, so its uniforms do not count as the view moving (lib/frameGate.ts).
    userData: { ambient: true },
  })
}

/** Seconds after which both of the shader's pulses stand where they began. */
const PULSE_S = 4 * Math.PI

/** What the shader reads of the cube and the clocks: `now` in ms, `elapsed` in seconds. */
export function feedDots(u: ShaderMaterial['uniforms'], dots: DotFollower, now: number, elapsed: number): void {
  const { base, n, half } = dots.drawn
  ;(u.uPhase.value as Vector3).set((base[0] - half + n) % n, (base[1] - half + n) % n, (base[2] - half + n) % n)
  ;(u.uCentre.value as Vector3).set(dots.frac[0], dots.frac[1], dots.frac[2])
  // Both within what a float holds: a sine of an endless number is not a number. The pulses (2.5 and 3 a second) come round
  // together every 4 pi seconds, so the wrap is never seen, and on a page left open for days they stay smooth.
  u.uNow.value = now > 0 ? Math.min(now / 1000, 1e9) : 0
  u.uTime.value = Number.isFinite(elapsed) ? elapsed % PULSE_S : 0
  // Compared first: Math.min and Math.max hand a not-a-number on.
  const age = now / 1000 - dots.since
  const up = age > 0 ? Math.min(1, age / APPEAR_S) : 0
  u.uAppear.value = up * up * (3 - 2 * up)
}

interface Props { axes: ViewAxes; look: DotLook }

export function FollowDots({ axes, look }: Props): JSX.Element {
  const ref = useRef<Points>(null)
  const reduced = useReducedMotion()
  const plane = useCyberspace((s) => s.anchorPlane)
  const controls = useThree((s) => s.controls) as unknown as { target?: Vector3 } | null

  // Who asks, so a new place can drop the last one's asks.
  const owner = useRef({}).current
  const dots = useMemo(() => new DotFollower(readKey, (run, keys) => requestRun(run, keys, owner), isKeyPending, () => dropRunsOf(owner)), [owner])
  useEffect(() => {
    const off = onTerrainData(() => dots.arrived())
    return () => { off(); dropRunsOf(owner) }
  }, [dots, owner])

  const geometry = useMemo(() => ringGeometry(dots.drawn.cells!), [dots])
  useEffect(() => () => geometry.dispose(), [geometry])

  const places = useMemo(() => axisPlaces(axes), [axes])
  // Cyberspace's axes put on the screen's, so a turn of the view moves this and no dot changes its slot.
  const turn = useMemo(() => {
    const m = new Matrix4()
    m.elements.fill(0)
    m.elements[15] = 1
    places.forEach((p, a) => { m.elements[a * 4 + p.at] = p.dir })
    return m
  }, [places])

  const material = useMemo(() => dotMaterial(look), [look])
  const dim = useMemo(() => new DotDim(), [])
  useEffect(() => () => material.dispose(), [material])
  useEffect(() => {
    material.uniforms.uEase.value = reduced ? EASE_REDUCED_S : EASE_S
    material.uniforms.uSpread.value = reduced ? 0 : SPREAD_S
  }, [material, reduced])

  useFrame((state) => {
    const pts = ref.current
    if (!pts) return
    const s = useCyberspace.getState()
    const anchor = committedAnchor() ?? s.anchor
    const scaleExp = committedScale() ?? s.scaleExp
    // The store is a commit ahead of what is drawn (a zoom): the view's middle is already in the new cells.
    if (scaleExp !== s.scaleExp) return
    const cursor = s.cursorOffset()
    const you = controls?.target
    const now = performance.now()
    dots.step(you ? you.x : cursor[0], you ? you.y : cursor[1], you ? you.z : cursor[2], anchor, scaleExp, plane, places, now)

    const ring = dots.drawn
    const u = material.uniforms
    feedDots(u, dots, now, state.clock.elapsedTime)
    u.uShip.value = dim.step(shipFlight.seated ? shipFlight.speed : null, now)
    // At nothing they are not drawn at all (a ship at 15 gibsons a second and faster), seated or seen from behind.
    if (ref.current) ref.current.visible = (u.uShip.value as number) > 0
    // The dots swell round the cursor. In WALK that is you, taken where you are rather than cell by cell.
    if (s.walking) (u.uFocus.value as Vector3).copy(u.uCentre.value as Vector3)
    else {
      const f = u.uFocus.value as Vector3
      for (let a = 0; a < 3; a++) {
        const off = (cursor[places[a].at] - dots.middle[places[a].at]) * places[a].dir
        f.setComponent(a, Number.isFinite(off) ? off : 0)
      }
    }
    u.uDpr.value = state.gl.getPixelRatio()

    pts.matrix.copy(turn).setPosition(dots.middle[0], dots.middle[1], dots.middle[2])
    pts.matrixWorldNeedsUpdate = true

    if (ring.hi >= ring.lo) {
      const cell = geometry.getAttribute('aCell') as BufferAttribute
      cell.addUpdateRange(ring.lo * 2, (ring.hi - ring.lo + 1) * 2)
      cell.needsUpdate = true
      ring.clean()
    }
    if (import.meta.env.DEV) (window as unknown as { __dots?: unknown }).__dots = dots
  }, PRIORITY)

  return <points ref={ref} name="terrain-dots" geometry={geometry} material={material} matrixAutoUpdate={false} frustumCulled={false} renderOrder={FIELD_DOTS_ORDER} />
}
