/**
 * spriteField.ts - one frame of sprites, from the engine's SpriteFrame to the
 * instances spriteLights draws (DECK-0011 §6, §10). No three, no React and no
 * store here, so a test can hold the rules:
 *
 * - gibsons become render cells for the zoom, along the view's axes;
 * - one flock per sprite id, started from the shape its id hashes to and kept
 *   while the sprite stays in the engine's list (it starts again from the same
 *   shape when the sprite comes back, §6);
 * - a sprite whose body is under ONE_GLOW_PX pixels is one glow and its flock
 *   is not run (§10);
 * - at most MAX_SPRITES sprites and MAX_LIGHTS lights, nearest and largest
 *   first: the order is by the body's size on screen, which is both;
 * - nothing comes or goes at once: a sprite fades in and out over FADE_S, by
 *   its distance toward the end of its class's reach and by time, and one the
 *   budget swaps for another fades out as the other fades in;
 * - one the engine says is not to be seen (SpriteFrame show: outside
 *   cyberspace, or about to be elsewhere) goes out the same way;
 * - at most MAX_TAILS lights with a comet tail, in the same order.
 *
 * A frame allocates nothing. Lists are made again only when the engine hands
 * over a new list of sprites (a worker's answer: a new block, or a new place).
 */

import { sha256 } from '@noble/hashes/sha2.js'
import type { Sprite } from '../../lib/sprites/resident'
import { advanceFlock, breath, newFlock, shapeBytes, STIR, type Flock } from './spriteFlock'
import {
  GLOW_LIGHT, glowRadius, haloRadius, haloShare, KIND_GLOW, KIND_LIGHT, KIND_TAP, MAX_INSTANCES, MAX_LIGHTS, MAX_SPRITES, MAX_TAILS, STREAK_MAX, STREAK_S, TAIL_FROM, TAIL_MAX, TAIL_S,
} from './spriteLights'
import { kindById } from '../../lib/sprites/kinds'
import { bodyById, type SpriteBody } from './bodies'
import { BODY_DESIGNS, type BodyDesign } from './bodyDesigns'
import { LAMP_CELLS, LAMP_FRAMES, lampFrames, lampRung } from './lampFrames'
import { StirCells, stirColourOf, type StirPlan } from '../../lib/sprites/stirring'
import { STIR_HALO, STIR_LIGHT, stirRadiusCells } from './stirLook'

/**
 * A designed body (bodies.ts design) is drawn as its mesh from this many pixels of body radius on screen; under it,
 * as the lights every sprite has (DESIGNS.md: "Under about 14 px a body should fall back to today's single glow"), so
 * far off a kind costs what a sprite always has and its outline is never a smudge. It changes over FADE_S, as all else.
 */
export const BODY_MIN_PX = 14
/** Bodies kept a design: every sprite the budget draws, and room for those fading. */
export const BODY_CAP = MAX_SPRITES + 16
/** Floats a body instance: iPos 3, iFwd 4, iCol 4, iDna 4, iDna2 4, iState 4. */
export const BODY_FLOATS = { pos: 3, fwd: 4, col: 4, dna: 4, dna2: 4, state: 4 } as const
/** How fast a body's heading turns toward its way, a second. */
const HEADING_FOLLOW = 1.5
/** Slower than this many body radii a second, a body keeps the heading it had. */
const HEADING_SPEED = 0.05

/** One design's instances this frame (bodyMeshes.ts draws them). */
export interface BodyBatch {
  design: BodyDesign
  n: number
  pos: Float32Array
  fwd: Float32Array
  col: Float32Array
  dna: Float32Array
  dna2: Float32Array
  state: Float32Array
  /** A Lamp grid's frames, LAMP_FRAMES rows of LAMP_CELLS an instance, and whose they are now. */
  lamp?: { rows: Uint8Array; ids: (string | null)[]; dirty: boolean }
}

/** Empty batches for every design, BODY_CAP each. */
export function newBodyBatches(): Map<string, BodyBatch> {
  const out = new Map<string, BodyBatch>()
  for (const design of Object.values(BODY_DESIGNS)) {
    out.set(design.id, {
      design, n: 0,
      pos: new Float32Array(BODY_CAP * 3), fwd: new Float32Array(BODY_CAP * 4), col: new Float32Array(BODY_CAP * 4),
      dna: new Float32Array(BODY_CAP * 4), dna2: new Float32Array(BODY_CAP * 4), state: new Float32Array(BODY_CAP * 4),
      lamp: design.id === 'grid' ? { rows: new Uint8Array(BODY_CAP * LAMP_FRAMES * LAMP_CELLS), ids: new Array<string | null>(BODY_CAP).fill(null), dirty: true } : undefined,
    })
  }
  return out
}

/** Under this many pixels of body radius a sprite is one glow (§10: "less than a few pixels"). */
export const ONE_GLOW_PX = 4
/** A one-light sprite's brightness with reduced motion: the middle of its breath. */
export const STILL_LIGHT = 0.775
/** How fast a centre's measured velocity follows the glide, a second. */
const VELOCITY_FOLLOW = 6
/**
 * No sprite comes or goes at once (arkinox, 2026-12-19: "sprites keep popping into view as i move around. id like
 * to see them fade into view"): its light moves toward what it should be over this long, a second. That is a
 * sprite coming into reach or leaving it, one the budget lets in or drops (the other fades the other way, so the
 * two cross), and a sprite changing between its flock and one glow.
 */
export const FADE_S = 0.8
/**
 * A body under this many cells across its radius is smaller than any §10 draws (a homebody seen from a zoom
 * further out): its lights and its glow are smaller and fainter by the root of how far under, to SMALL_LEAST of
 * that at the least; and under ONE_GLOW_CELLS it is one glow however near, its lights being closer together than
 * any one of them is wide.
 */
export const SMALL_BODY = 0.2
export const SMALL_LEAST = 0.25
export const ONE_GLOW_CELLS = 0.1
/** How much smaller and fainter a body of this radius in cells is drawn (1 from SMALL_BODY up). */
export function smallShare(rhoCells: number): number {
  return rhoCells >= SMALL_BODY ? 1 : Math.sqrt(Math.max(SMALL_LEAST, rhoCells / SMALL_BODY))
}
/** A sprite goes out with distance from this share of its class's reach, to nothing at the reach (rangeFade). */
export const RANGE_FADE_FROM = 0.6

/** As much of a sprite as drawing reads: its id and the look bytes of its genome. */
export type FieldSprite = Pick<Sprite, 'id' | 'idBytes' | 'lights' | 'reachQ' | 'boidSeed' | 'side' | 'hardness' | 'hue'> & Partial<Pick<Sprite, 'kindId' | 'family' | 'digest'>> & {
  /** A wall dweller's wall: the world axis it faces along (wallDweller.ts). */
  axis?: number
  /** A Stirring's crawl (lib/sprites/stirring.ts): drawn as its lit gibsons, never as a flock, a glow or a body. */
  stir?: StirPlan
}

/** As much of the engine's SpriteFrame as drawing reads (lib/sprites/engine.ts). */
export interface FieldFrame {
  count: number
  sprites: readonly FieldSprite[]
  /** Centre, gibsons from the view's `at` gibson's low corner, x y z per slot. */
  centre: ArrayLike<number>
  /** Centre exactly, sprite units from its home's base: the same wherever the view is, so a centre's own movement is read from it (from `drawn`, where there is one). */
  units: ArrayLike<number>
  /** The centre as it is drawn, in the same units: a traveller's is not rounded to its glide's steps, which would tremble in its speed as in its place. */
  drawn?: ArrayLike<number>
  /** 0 for a sprite that is to go out where it is; every one is to be seen when absent. */
  show?: ArrayLike<number>
  /** Body radius, gibsons. */
  rho: ArrayLike<number>
  /** Class n per slot, for the reach it fades out by (FieldView reach); none when absent. */
  cls?: ArrayLike<number>
  /** How it feels about who watches it, -1 (shy, near) to 1 (curious, near, or following you), per slot (lib/sprites/reactions.ts); none, 0. */
  mood?: ArrayLike<number>
}

/** Where the frame is drawn from. */
export interface FieldView {
  /** Gibsons per render cell: 2^e. */
  cell: number
  /** The world axis (0 x, 1 y, 2 z) that runs right, up and out on screen, and which way (1 or -1). */
  axis: readonly [number, number, number]
  dir: readonly [number, number, number]
  /** The matrix that takes the field's own cells to the world (the lights mesh's matrixWorld). */
  matrix: ArrayLike<number>
  /** The camera, in the world. */
  eye: readonly [number, number, number]
  /** Pixels a world unit covers at a depth of one. */
  pxPerUnit: number
  /** By class n: how far from the middle of the view's cell that class is looked for, gibsons (lib/sprites classReach). A sprite goes out toward it; absent, none does. */
  reach?: ArrayLike<number>
}

export interface FieldOptions {
  /** prefers-reduced-motion: no flock, no stir, no breath, no tails and no streaks. Sprites glide only; a Stirring holds still, lit. */
  reduced: boolean
  /** The comet tail on fast lights. */
  tails: boolean
  /** Seconds a sprite takes to come or go (FADE_S when absent; 0: at once). */
  fadeS?: number
  /** No designed bodies: every sprite its lights (a browser that cannot draw them, or a test of the lights). */
  noBodies?: boolean
  /** Seconds since the newest block came (the Corona's burst); long ago when absent. */
  sinceBlockS?: number
  /** The wall clock the engine's frame is for, ms (a Stirring's cells); none: no Stirring is drawn. */
  wallMs?: number
}

/** The instance arrays a frame is written into (spriteLights spriteGeometry). */
export interface FieldOut {
  head: Float32Array
  tail: Float32Array
  look: Float32Array
  seed: Float32Array
  /** Each design's bodies (newBodyBatches); none: every sprite drawn as its lights. */
  bodies?: Map<string, BodyBatch>
}

interface Live {
  flock: Flock
  r: number
  g: number
  b: number
  /** Each light's tail end, gibsons from the centre along the world's axes. */
  tail: Float32Array
  /** The centre last frame, sprite units. */
  u0: number
  u1: number
  u2: number
  /** The centre's velocity, gibsons a second. */
  vx: number
  vy: number
  vz: number
  /** The frame it was last drawn in, and whether as one glow (what it is, or is changing to). */
  seen: number
  one: boolean
  /** How much of it shows, 0 to 1, and how much of that as one glow: each moves toward its end over FADE_S. */
  level: number
  glow: number
  /** The frame its flock was last drawn in with tails on: its tails are under way only from the frame after. */
  flockSeen: number
  /** Its designed body, if its kind has one; how much of it is drawn as that body (0 to 1, over FADE_S); its heading, world axes. */
  design: BodyDesign | undefined
  tone: [number, number, number, number]
  body: number
  fx: number
  fy: number
  fz: number
  /** A Lamp grid's frames, worked out once. */
  lamp: Uint8Array | null
  /** A Stirring's cells (lib/sprites/stirring.ts), and the colour it is lit in. */
  stir: StirCells | null
}

/** The body a sprite is drawn with: its kind's (lib/sprites/kinds.ts -> bodies.ts). */
export const bodyOf = (s: Pick<FieldSprite, 'kindId'>): SpriteBody => bodyById(s.kindId === undefined ? undefined : kindById(s.kindId)?.body)

function makeLive(s: FieldSprite): Live {
  const seed = ((s.boidSeed[0] << 24) | (s.boidSeed[1] << 16) | (s.boidSeed[2] << 8) | s.boidSeed[3]) >>> 0
  const body = bodyOf(s)
  const [r, g, b] = s.stir ? stirColourOf(s.digest?.[30] ?? 0).rgb : body.colour(s)
  const design = body.design !== undefined && s.digest && s.digest.length >= 32 ? BODY_DESIGNS[body.design] : undefined
  // A heading of its own until it moves: from its genome, so the same for everyone.
  const d = s.digest
  const yaw = d ? (d[27] / 256) * Math.PI * 2 : 0, pitch = d ? ((d[28] - 128) / 128) * 0.6 : 0
  return {
    flock: newFlock(s.lights, shapeBytes(s.idBytes, s.lights, sha256), s.reachQ, seed, STIR),
    r, g, b, tail: new Float32Array(s.lights * 3), u0: 0, u1: 0, u2: 0, vx: 0, vy: 0, vz: 0, seen: -2, one: false, level: 0, glow: 0, flockSeen: -2,
    design, tone: design && body.tone ? body.tone(s) : [r, g, b, 1], body: 0,
    fx: Math.cos(pitch) * Math.cos(yaw), fy: Math.sin(pitch), fz: Math.cos(pitch) * Math.sin(yaw), lamp: null,
    stir: s.stir ? new StirCells(s.stir) : null,
  }
}

export class SpriteField {
  /** What the last frame drew. */
  sprites = 0
  lights = 0
  instances = 0
  /** Lights drawn with a tail, and glows drawn out into a streak. */
  tails = 0
  streaks = 0
  /** Sprites drawn that are coming in or going out. */
  fading = 0
  /** Sprites drawn as a designed body, whole or part. */
  bodies = 0

  private source: readonly FieldSprite[] | null = null
  private lives = new Map<string, Live>()
  private list: Live[] = []
  private order = new Int32Array(64)
  private key = new Float32Array(64)
  private ordered = -1
  private frameNo = 0
  /** Which sprite (its slot in the engine's list) each instance of the last frame is a light of: what a tap reads (spritePick.ts). */
  private owner = new Int32Array(MAX_INSTANCES)

  /** How many flocks are kept. */
  get kept(): number { return this.lives.size }

  /** The sprite the last frame's instance `k` is a light of (a tap's pick, spritePick.ts), or null past what it drew. */
  spriteOf(k: number): FieldSprite | null {
    return k >= 0 && k < this.instances && this.source ? this.source[this.owner[k]] ?? null : null
  }

  /** How instance `k`'s sprite is moving, gibsons a second along the world's axes, into `out`: what a click leads and follows it by (spritePick.ts pickSprite). */
  velocityOf(k: number, out: Float64Array): void {
    const live = k >= 0 && k < this.instances ? this.list[this.owner[k]] : undefined
    out[0] = live?.vx ?? 0; out[1] = live?.vy ?? 0; out[2] = live?.vz ?? 0
  }

  /** The flock kept for a sprite id, if any (for tests). */
  flockOf(id: string): Flock | undefined { return this.lives.get(id)?.flock }

  /** A new list from the engine: each sprite's flock kept by its id, those gone dropped. */
  private adopt(sprites: readonly FieldSprite[]): void {
    const next = new Map<string, Live>()
    const list: Live[] = []
    for (const s of sprites) {
      const live = this.lives.get(s.id) ?? next.get(s.id) ?? makeLive(s)
      next.set(s.id, live)
      list.push(live)
    }
    this.lives = next
    this.list = list
    this.source = sprites
    this.ordered = -1
    if (this.order.length < list.length) {
      const cap = Math.max(list.length, this.order.length * 2)
      this.order = new Int32Array(cap)
      this.key = new Float32Array(cap)
    }
  }

  /**
   * Write the frame's instances into `out`; returns how many. `t` is wall time in seconds (the breath), `dt` the
   * seconds since the last frame (the flock, the tails).
   */
  fill(frame: FieldFrame, v: FieldView, t: number, dt: number, opts: FieldOptions, out: FieldOut): number {
    if (frame.sprites !== this.source) this.adopt(frame.sprites)
    const frameNo = ++this.frameNo
    const count = Math.min(frame.count, this.list.length)
    const { centre, rho, show } = frame
    const units = frame.drawn ?? frame.units
    const H = out.head, T = out.tail, L = out.look, S = out.seed
    const inv = 1 / v.cell
    const a0 = v.axis[0], a1 = v.axis[1], a2 = v.axis[2]
    const d0 = v.dir[0], d1 = v.dir[1], d2 = v.dir[2]
    const m = v.matrix
    const scale = Math.hypot(m[0], m[1], m[2])
    const ex = v.eye[0], ey = v.eye[1], ez = v.eye[2]
    const order = this.order, key = this.key, owner = this.owner

    // Each sprite's body on screen, in pixels: its radius over its distance. The order is by it, the largest first.
    for (let i = 0; i < count; i++) {
      const lx = (centre[i * 3 + a0] * inv - 0.5) * d0
      const ly = (centre[i * 3 + a1] * inv - 0.5) * d1
      const lz = (centre[i * 3 + a2] * inv - 0.5) * d2
      const wx = m[0] * lx + m[4] * ly + m[8] * lz + m[12] - ex
      const wy = m[1] * lx + m[5] * ly + m[9] * lz + m[13] - ey
      const wz = m[2] * lx + m[6] * ly + m[10] * lz + m[14] - ez
      const depth = Math.sqrt(wx * wx + wy * wy + wz * wz)
      key[i] = (rho[i] * inv * scale * v.pxPerUnit) / Math.max(depth, 0.05)
    }
    if (this.ordered !== count) {
      for (let i = 0; i < count; i++) order[i] = i
      this.ordered = count
    }
    // Nearly in order from the last frame, so an insertion sort moves little.
    for (let i = 1; i < count; i++) {
      const o = order[i]
      const k = key[o]
      let j = i - 1
      while (j >= 0 && key[order[j]] < k) { order[j + 1] = order[j]; j-- }
      order[j + 1] = o
    }

    const follow = dt > 0 ? 1 - Math.exp(-dt / TAIL_S) : 0
    const vFollow = Math.min(1, dt * VELOCITY_FOLLOW)
    const fadeS = opts.fadeS ?? FADE_S
    // The most a sprite's light may change this frame: all of it over fadeS.
    const step = fadeS > 0 ? dt / fadeS : 1
    const reach = v.reach
    const cls = frame.cls
    const half = v.cell / 2
    const room = H.length / 3
    const bodies = opts.noBodies ? undefined : out.bodies
    if (bodies) for (const b of bodies.values()) b.n = 0
    const sinceBlockS = opts.sinceBlockS ?? 1e6
    const source = this.source!
    let n = 0, lights = 0, budget = 0, shown = 0, drawn = 0, fading = 0, tails = 0, streaks = 0, bodied = 0
    for (let at = 0; at < count; at++) {
      const i = order[at]
      const live = this.list[i]
      const f = live.flock
      const i3 = i * 3
      const cx = centre[i3], cy = centre[i3 + 1], cz = centre[i3 + 2]

      // How much of it shows for where it is: all of it, going out toward the end of its class's reach.
      let want = 1
      if (reach && cls) {
        const R = reach[cls[i]]
        if (R > 0) {
          const ax = cx - half, ay = cy - half, az = cz - half
          want = rangeFade(Math.sqrt(ax * ax + ay * ay + az * az) / R)
        }
      }
      // In the budget: the nearest and largest that show at all.
      if (show && !show[i]) want = 0
      const fits = want > 0 && shown < MAX_SPRITES
      if (fits) shown++
      const target = fits ? want : 0
      if (target <= 0 && live.level <= 0) continue

      // Never at once: toward what it should be, over fadeS (in, out, and one sprite for another in the budget).
      const was = live.seen === frameNo - 1
      if (!was) { live.level = 0; live.vx = 0; live.vy = 0; live.vz = 0 }
      const gap = target - live.level
      live.level += gap > step ? step : gap < -step ? -step : gap
      if (live.level <= 0 && target <= 0) { live.level = 0; continue }

      if (live.stir) {
        // A Stirring (lib/sprites/stirring.ts): one light on each gibson it has lit, never moving, small at any
        // distance and smaller further off. Each comes on and goes off over its own quick fade, and the whole of it
        // comes and goes with the rest of the sprites (level). Never a glow, a flock or a body.
        live.seen = frameNo
        live.u0 = units[i3]; live.u1 = units[i3 + 1]; live.u2 = units[i3 + 2]
        live.vx = 0; live.vy = 0; live.vz = 0
        const wallMs = opts.wallMs
        if (wallMs === undefined) continue
        drawn++
        if (live.level < target || !fits) fading++
        const st = live.stir
        // Reduced motion: held still and lit at the busy end of its leg (no crawl, nothing coming or going).
        const cells = st.at(wallMs, opts.reduced)
        const vis = ease(live.level) * STIR_LIGHT
        const radius = stirRadiusCells(v.cell)
        // The leg's start, gibsons from the view's corner: the centre less its own way along.
        const ox = cx - units[i3] / 65536 + 0.5, oy = cy - units[i3 + 1] / 65536 + 0.5, oz = cz - units[i3 + 2] / 65536 + 0.5
        const xyz = st.xyz
        for (let c = 0; c < cells && n < room && budget < MAX_LIGHTS; c++) {
          const light = st.light(c, wallMs) * vis
          if (light <= 0) continue
          const hx = (ox + xyz[c * 3]) * inv - 0.5, hy = (oy + xyz[c * 3 + 1]) * inv - 0.5, hz = (oz + xyz[c * 3 + 2]) * inv - 0.5
          const h3 = n * 3, h4 = n * 4
          const px = pick(hx, hy, hz, a0) * d0, py = pick(hx, hy, hz, a1) * d1, pz = pick(hx, hy, hz, a2) * d2
          H[h3] = px; H[h3 + 1] = py; H[h3 + 2] = pz
          T[h4] = px; T[h4 + 1] = py; T[h4 + 2] = pz; T[h4 + 3] = light
          L[h4] = live.r; L[h4 + 1] = live.g; L[h4 + 2] = live.b; L[h4 + 3] = radius
          S[n * 2] = STIR_HALO; S[n * 2 + 1] = KIND_LIGHT
          owner[n] = i
          n++; lights++; budget++
        }
        continue
      }

      // One glow, or its flock: by its size on screen and the lights left; one going out stays as it was.
      const rhoG = rho[i]
      const rhoCells = rhoG * inv
      const one = fits ? key[i] < ONE_GLOW_PX || rhoCells < ONE_GLOW_CELLS || budget + f.n > MAX_LIGHTS : live.one
      live.one = one
      // Its designed body near to (BODY_MIN_PX), its lights far off; one going out stays as it was.
      const batch = bodies && live.design ? bodies.get(live.design.id) : undefined
      const wantBody = fits ? !!batch && key[i] >= BODY_MIN_PX : live.body > 0.5
      if (!batch) live.body = 0
      else if (!was) live.body = wantBody ? 1 : 0
      else { const g = (wantBody ? 1 : 0) - live.body; live.body += g > step ? step : g < -step ? -step : g }
      if (batch && batch.n >= BODY_CAP) live.body = 0
      const bm = ease(live.body)
      if (fits && !one && bm < 1) budget += f.n
      if (!was) live.glow = one ? 1 : 0
      else { const g = (one ? 1 : 0) - live.glow; live.glow += g > step ? step : g < -step ? -step : g }
      // Both while it changes, if there is room; else the one it is changing to.
      let glow = live.glow
      if (glow > 0 && glow < 1 && n + 1 + f.n > room) glow = live.glow = one ? 1 : 0
      if (n + (bm >= 1 ? 0 : (glow > 0 ? 1 : 0) + (glow < 1 ? f.n : 0)) + (bm > 0 ? 1 : 0) > room) { live.level = 0; continue }

      // The centre's own movement since the last frame, in gibsons: from its exact units, so a view that moved is not a sprite that did.
      const moved = was && dt > 0
      let dx = 0, dy = 0, dz = 0
      if (moved) {
        dx = (units[i3] - live.u0) / 65536; dy = (units[i3 + 1] - live.u1) / 65536; dz = (units[i3 + 2] - live.u2) / 65536
        live.vx += (dx / dt - live.vx) * vFollow; live.vy += (dy / dt - live.vy) * vFollow; live.vz += (dz / dt - live.vz) * vFollow
      } else if (dt <= 0) {
        live.vx = 0; live.vy = 0; live.vz = 0
      }
      live.u0 = units[i3]; live.u1 = units[i3 + 1]; live.u2 = units[i3 + 2]
      live.seen = frameNo
      const small = smallShare(rhoCells)
      const vis = ease(live.level) * small
      const asGlow = ease(glow)
      drawn++
      if (live.level < target || !fits) fading++

      if (bm > 0 && batch && live.design) {
        bodied++
        const sp = source[i]
        const dna = sp.digest!
        const design = live.design
        const k = batch.n++
        // Where: the field's own cells, then the world (the body's mesh is in the world, bodyMeshes.ts).
        const hx = cx * inv - 0.5, hy = cy * inv - 0.5, hz = cz * inv - 0.5
        const qx = pick(hx, hy, hz, a0) * d0, qy = pick(hx, hy, hz, a1) * d1, qz = pick(hx, hy, hz, a2) * d2
        const px = m[0] * qx + m[4] * qy + m[8] * qz + m[12], py = m[1] * qx + m[5] * qy + m[9] * qz + m[13], pz = m[2] * qx + m[6] * qy + m[10] * qz + m[14]
        batch.pos[k * 3] = px; batch.pos[k * 3 + 1] = py; batch.pos[k * 3 + 2] = pz
        // Its heading: a wall dweller faces out of its wall, toward you; anything else along its way, or as it was when it rests.
        let tx = live.fx, ty = live.fy, tz = live.fz
        if (sp.axis !== undefined && sp.axis >= 0 && sp.axis <= 2) {
          const j = v.axis[0] === sp.axis ? 0 : v.axis[1] === sp.axis ? 1 : 2
          tx = m[j * 4] * v.dir[j]; ty = m[j * 4 + 1] * v.dir[j]; tz = m[j * 4 + 2] * v.dir[j]
          if (tx * (ex - px) + ty * (ey - py) + tz * (ez - pz) < 0) { tx = -tx; ty = -ty; tz = -tz }
        } else {
          const lx = pick(live.vx, live.vy, live.vz, a0) * d0, ly = pick(live.vx, live.vy, live.vz, a1) * d1, lz = pick(live.vx, live.vy, live.vz, a2) * d2
          const wx = m[0] * lx + m[4] * ly + m[8] * lz, wy = m[1] * lx + m[5] * ly + m[9] * lz, wz = m[2] * lx + m[6] * ly + m[10] * lz
          const sp2 = Math.sqrt(wx * wx + wy * wy + wz * wz)
          if (sp2 > HEADING_SPEED * rhoG * scale) { tx = wx / sp2; ty = wy / sp2; tz = wz / sp2 }
        }
        const turn = !was ? 1 : Math.min(1, dt * HEADING_FOLLOW)
        let fx = live.fx + (tx - live.fx) * turn, fy = live.fy + (ty - live.fy) * turn, fz = live.fz + (tz - live.fz) * turn
        const fl = Math.sqrt(fx * fx + fy * fy + fz * fz)
        if (fl > 1e-6) { fx /= fl; fy /= fl; fz /= fl } else { fx = tx; fy = ty; fz = tz }
        live.fx = fx; live.fy = fy; live.fz = fz
        const k4 = k * 4
        batch.fwd[k4] = fx; batch.fwd[k4 + 1] = fy; batch.fwd[k4 + 2] = fz; batch.fwd[k4 + 3] = 0
        const tone = live.tone
        batch.col[k4] = tone[0]; batch.col[k4 + 1] = tone[1]; batch.col[k4 + 2] = tone[2]; batch.col[k4 + 3] = tone[3] * vis * bm
        batch.dna[k4] = dna[20] / 255; batch.dna[k4 + 1] = dna[21] / 255; batch.dna[k4 + 2] = dna[22] / 255; batch.dna[k4 + 3] = dna[23] / 255
        batch.dna2[k4] = dna[25] / 255; batch.dna2[k4 + 1] = dna[26] / 255; batch.dna2[k4 + 2] = dna[27] / 255; batch.dna2[k4 + 3] = dna[28] / 255
        batch.state[k4] = (dna[29] / 255) * Math.PI * 2
        batch.state[k4 + 1] = frame.mood ? Math.max(-1, Math.min(1, frame.mood[i] || 0)) : 0
        batch.state[k4 + 2] = rhoCells * scale * design.size * small
        batch.state[k4 + 3] = design.extra ? design.extra({ dna, lights: sp.lights, sinceBlockS }) : 0
        if (batch.lamp) {
          if (!live.lamp) live.lamp = lampFrames(dna, lampRung(dna[25]))
          if (batch.lamp.ids[k] !== sp.id) {
            batch.lamp.rows.set(live.lamp, k * LAMP_FRAMES * LAMP_CELLS)
            batch.lamp.ids[k] = sp.id
            batch.lamp.dirty = true
          }
        }
        // Its tap point: never drawn by the lights (KIND_TAP), as wide as the body.
        const t3 = n * 3, t4 = n * 4
        H[t3] = qx; H[t3 + 1] = qy; H[t3 + 2] = qz
        T[t4] = qx; T[t4 + 1] = qy; T[t4 + 2] = qz; T[t4 + 3] = vis
        L[t4] = live.r; L[t4 + 1] = live.g; L[t4 + 2] = live.b; L[t4 + 3] = rhoCells * design.size * small
        S[n * 2] = 1; S[n * 2 + 1] = KIND_TAP
        owner[n] = i
        n++
        if (bm >= 1) { live.flockSeen = -2; continue }
      }
      // What its lights show: all but what its body has taken.
      const visL = vis * (1 - bm)

      if (glow > 0) {
        // One glow, drawn out the way it came.
        const radius = glowRadius(rhoCells) * small
        const h3 = n * 3, h4 = n * 4
        const hx = (cx * inv - 0.5), hy = (cy * inv - 0.5), hz = (cz * inv - 0.5)
        let bx = 0, by = 0, bz = 0
        if (!opts.reduced) {
          const speed = Math.sqrt(live.vx * live.vx + live.vy * live.vy + live.vz * live.vz) * inv
          const k = Math.min(STREAK_S, (radius * STREAK_MAX) / Math.max(speed, 1e-6)) * inv
          bx = live.vx * k; by = live.vy * k; bz = live.vz * k
          if (speed * STREAK_S > radius * 0.5) streaks++
        }
        const p = h3
        H[p] = pick(hx, hy, hz, a0) * d0; H[p + 1] = pick(hx, hy, hz, a1) * d1; H[p + 2] = pick(hx, hy, hz, a2) * d2
        T[h4] = pick(hx - bx, hy - by, hz - bz, a0) * d0; T[h4 + 1] = pick(hx - bx, hy - by, hz - bz, a1) * d1; T[h4 + 2] = pick(hx - bx, hy - by, hz - bz, a2) * d2
        T[h4 + 3] = GLOW_LIGHT * visL * asGlow
        L[h4] = live.r; L[h4 + 1] = live.g; L[h4 + 2] = live.b; L[h4 + 3] = radius
        S[n * 2] = 1; S[n * 2 + 1] = KIND_GLOW
        owner[n] = i
        n++
      }
      if (glow >= 1) { live.flockSeen = -2; continue }

      let a = 1
      if (!opts.reduced) {
        f.stir = STIR
        a = advanceFlock(f, dt)
      }
      const radius = haloRadius(rhoCells) * small
      const light = (f.n === 1 ? (opts.reduced ? STILL_LIGHT : breath(t, f.phase[0])) : 1) * visL * (1 - asGlow)
      const share = haloShare(f.n)
      const trail = opts.tails && !opts.reduced
      // Its tails are under way only if its flock was drawn last frame: else they start at the lights.
      const trailing = trail && live.flockSeen === frameNo - 1 && moved
      // In gibsons: where a tail starts to show, and the most it may trail.
      const from = TAIL_FROM * radius * v.cell
      const most = TAIL_MAX * radius * v.cell
      const tl = live.tail
      for (let j = 0; j < f.n; j++, n++, lights++) {
        const j3 = j * 3
        // The light from the centre, in gibsons along the world's axes.
        const ox = (f.prev[j3] + (f.pos[j3] - f.prev[j3]) * a) * rhoG
        const oy = (f.prev[j3 + 1] + (f.pos[j3 + 1] - f.prev[j3 + 1]) * a) * rhoG
        const oz = (f.prev[j3 + 2] + (f.pos[j3 + 2] - f.prev[j3 + 2]) * a) * rhoG
        let tx = ox, ty = oy, tz = oz
        if (trailing) {
          // The tail end follows the light, and is left behind by the centre's own movement.
          const px = tl[j3] - dx, py = tl[j3 + 1] - dy, pz = tl[j3 + 2] - dz
          tx = px + (ox - px) * follow; ty = py + (oy - py) * follow; tz = pz + (oz - pz) * follow
          const lx = tx - ox, ly = ty - oy, lz = tz - oz
          const lag = Math.sqrt(lx * lx + ly * ly + lz * lz)
          if (lag > most) { const s = most / lag; tx = ox + lx * s; ty = oy + ly * s; tz = oz + lz * s }
          tl[j3] = tx; tl[j3 + 1] = ty; tl[j3 + 2] = tz
          // Under the tail's start, and past the most tails drawn at once, the quad stays the light's own size.
          if (lag < from || tails >= MAX_TAILS) { tx = ox; ty = oy; tz = oz } else tails++
        } else {
          tl[j3] = ox; tl[j3 + 1] = oy; tl[j3 + 2] = oz
        }
        const hx = (cx + ox) * inv - 0.5, hy = (cy + oy) * inv - 0.5, hz = (cz + oz) * inv - 0.5
        const ux = (cx + tx) * inv - 0.5, uy = (cy + ty) * inv - 0.5, uz = (cz + tz) * inv - 0.5
        const h3 = n * 3, h4 = n * 4
        H[h3] = pick(hx, hy, hz, a0) * d0; H[h3 + 1] = pick(hx, hy, hz, a1) * d1; H[h3 + 2] = pick(hx, hy, hz, a2) * d2
        T[h4] = pick(ux, uy, uz, a0) * d0; T[h4 + 1] = pick(ux, uy, uz, a1) * d1; T[h4 + 2] = pick(ux, uy, uz, a2) * d2
        T[h4 + 3] = light
        L[h4] = live.r; L[h4 + 1] = live.g; L[h4 + 2] = live.b; L[h4 + 3] = radius
        S[n * 2] = share; S[n * 2 + 1] = KIND_LIGHT
        owner[n] = i
      }
      live.flockSeen = trail ? frameNo : -2
    }
    this.sprites = drawn
    this.lights = lights
    this.instances = n
    this.tails = tails
    this.streaks = streaks
    this.fading = fading
    this.bodies = bodied
    return n
  }

  /** How much of a listed sprite shows now, 0 to 1 (for tests): its fade, before the ease. */
  levelOf(id: string): number { return this.lives.get(id)?.level ?? 0 }
}

/** A fade's ease: slow out of nothing and into all of it. */
export function ease(x: number): number {
  const t = x <= 0 ? 0 : x >= 1 ? 1 : x
  return t * t * (3 - 2 * t)
}

/** How much of a sprite shows at a distance, as a share of its class's reach: all of it to RANGE_FADE_FROM, none at the reach. */
export function rangeFade(share: number): number {
  return 1 - ease((share - RANGE_FADE_FROM) / (1 - RANGE_FADE_FROM))
}

/** The x, y or z of three, by axis number. */
function pick(x: number, y: number, z: number, axis: number): number {
  return axis === 0 ? x : axis === 1 ? y : z
}
