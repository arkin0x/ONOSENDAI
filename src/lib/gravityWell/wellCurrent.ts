/**
 * wellCurrent.ts - the current you feel while a gravity well pulls you (owner, 2026-12-20: "some sort of visual effect to
 * indicate this - something subtle and something that makes you 'feel' the effect ... maybe a shimmer that goes from
 * behind me and falls rapidly into the gravity well").
 *
 * A few streaks, each let go behind you and carried by the very field that carries you (wellField.ts gravityAt): slow at
 * first, faster and faster, into the core. With several wells they part and go where each point is pulled.
 *
 * | What | How |
 * |---|---|
 * | how much of it | from nothing, in step with the pull on you as your last step had it (wellField.ts `pulls`), or with what the wells pull together at your eye where that is less (between two that pull against each other); only while you move: at rest it is gone |
 * | where a streak begins | up to BACK_MAX gibsons up the current from your eye, CLEAR to WIDE to the side of it; IN_VIEW of them where you look across the current, to either side of the middle of the view, so none crosses your aim and you see them on a narrow screen too |
 * | where it ends | at the core's surface, or after LIFE seconds, faded out |
 * | how many at a time | an even flow: as many begin each second as end in one, never all of them together, so the whole does not swell and fade |
 *
 * Numbers in typed arrays, made once; a frame allocates nothing but when you cross into another gibson.
 */

import type { Position } from '../space'
import { vec3, type V3, type WellField } from './wellField'

/** How fast the field speeds a streak up at 1 g, gibsons a second each second: a little under the walker's own fall. */
export const CURRENT_G = 46
/** How far behind you a streak begins, gibsons. */
const BACK_MIN = 1.5
const BACK_MAX = 7
/** How far to the side of your eye's line: never nearer than CLEAR. */
export const CLEAR = 1.6
const WIDE = 5.5
/** How near a core that is taken to be, gibsons. */
const NARROWS = 24
/** The longest a streak lives, and how long it takes to come in and go out, seconds. */
const LIFE = 2.4
const FADE_IN = 0.1
const FADE_OUT = 0.5
/** A streak is as long as it goes in TRAIL seconds, within these, gibsons. */
const TRAIL = 0.07
const SHORTEST = 0.2
const LONGEST = 3
/** And no two alike: each this share of that length or more. */
const SHARE = 0.3
/** The share of them that begin in view, and how near the middle of it, as a share of half its width. */
const IN_VIEW = 0.75
const AIM = 0.22
/** Within so many core radii of a core's middle a streak fades out, and is gone at its surface. */
const CORE_FADE = 2.2
/** The speed you count as moving at, gibsons a second, and how fast the whole of it comes and goes (a time constant, s). */
export const MOVING = 0.6
const EASE_S = 0.2
/** A pull this strong, in g, shows it whole; a weaker one, its share. */
const FULL_PULL = 0.7
/** A jump of the point it is measured from longer than this is not a step: every streak is let go. */
const TELEPORT = 48

/** How fast a streak's way turns into the pull, a share a second. */
const STEER = 9

/** Something in 0 to 1. */
export type Rand = () => number

export class WellCurrent {
  readonly cap: number
  /** How strongly it shows now, 0 to 1. */
  show = 0
  /** For the draw, `live` of them: each streak's head and tail (gibsons from the middle of `base`) and its strength. */
  live = 0
  readonly head: Float32Array
  readonly tail: Float32Array
  readonly alpha: Float32Array
  base: Position | null = null
  /** The way you look (a unit vector; none: all round you alike) and half the view's width, radians: set before `step`. */
  readonly look: V3 = vec3()
  half = 0.5
  private readonly p: Float64Array
  private readonly v: Float64Array
  /** Seconds lived; below 0, not begun. */
  private readonly age: Float64Array
  /** Its share of the length its speed gives it. */
  private readonly share: Float64Array
  /** How long they live here, seconds, as they have been doing, and how many are due to begin. */
  private lives = LIFE / 2
  private due = 0
  private readonly q: V3 = vec3()
  private readonly G: V3 = vec3()
  private readonly none: V3 = vec3()
  private readonly rand: Rand

  constructor(cap: number, rand: Rand = Math.random) {
    this.cap = cap
    this.rand = rand
    this.head = new Float32Array(cap * 3)
    this.tail = new Float32Array(cap * 3)
    this.alpha = new Float32Array(cap)
    this.p = new Float64Array(cap * 3)
    this.v = new Float64Array(cap * 3)
    this.age = new Float64Array(cap)
    this.share = new Float64Array(cap)
    this.clear()
  }

  clear(): void {
    this.show = 0
    this.live = 0
    this.rest()
  }

  /** Every streak let go: they begin again one after another. */
  private rest(): void {
    this.age.fill(-1)
    this.due = 0
  }

  /** Measured from the gibson `at` from now on: every streak stays where it is. */
  rebase(at: Position): void {
    const b = this.base
    if (b && b.x === at.x && b.y === at.y && b.z === at.z) return
    if (b) {
      const dx = Number(at.x - b.x), dy = Number(at.y - b.y), dz = Number(at.z - b.z)
      if (Math.abs(dx) > TELEPORT || Math.abs(dy) > TELEPORT || Math.abs(dz) > TELEPORT) this.rest()
      else for (let i = 0; i < this.cap; i++) { this.p[3 * i] -= dx; this.p[3 * i + 1] -= dy; this.p[3 * i + 2] -= dz }
    }
    this.base = at
  }

  /**
   * One frame of `dt` seconds. `pull` is how hard the wells pulled you in your last step, in g, and `speed` how fast you
   * go; `eye` is your eye, `field` measured from `base`. False when there is nothing to draw.
   */
  step(field: WellField, plane: number, eye: V3, pull: number, speed: number, dt: number): boolean {
    let want = 0
    if (pull > 0 && speed > MOVING) {
      field.gravityAt(eye, plane, this.none, this.G)
      want = Math.min(1, Math.min(pull, Math.sqrt(this.G[0] * this.G[0] + this.G[1] * this.G[1] + this.G[2] * this.G[2])) / FULL_PULL)
    }
    this.show += (want - this.show) * (1 - Math.exp(-dt / EASE_S))
    this.live = 0
    if (want === 0 && this.show < 0.01) { if (this.show !== 0) this.clear(); return false }
    const { p, v, q, G } = this
    this.due = want === 0 ? 0 : Math.min(1, this.due) + (dt * this.cap) / this.lives
    for (let i = 0; i < this.cap; i++) {
      const j = 3 * i
      if (this.age[i] < 0) {
        if (this.due < 1) continue
        this.due--
        if (!this.begin(i, field, plane, eye, speed)) continue
        this.age[i] = 0
      }
      q[0] = p[j]; q[1] = p[j + 1]; q[2] = p[j + 2]
      field.gravityAt(q, plane, this.none, G)
      for (let c = 0; c < 3; c++) v[j + c] += G[c] * CURRENT_G * dt
      this.steer(j, dt)
      for (let c = 0; c < 3; c++) { p[j + c] += v[j + c] * dt; q[c] = p[j + c] }
      const age = (this.age[i] += dt)
      const away = field.coresAway(q, plane)
      if (age >= LIFE || away <= 1) { this.age[i] = -1; this.lives += (Math.max(0.3, age) - this.lives) * 0.02; continue }
      let a = Math.min(1, age / FADE_IN) * Math.min(1, (LIFE - age) / FADE_OUT) * Math.min(1, (away - 1) / (CORE_FADE - 1))
      a *= this.show
      const s = Math.sqrt(v[j] * v[j] + v[j + 1] * v[j + 1] + v[j + 2] * v[j + 2])
      const long = s > 1e-6 ? (Math.min(LONGEST, Math.max(SHORTEST, s * TRAIL)) * this.share[i]) / s : 0
      const n = this.live++
      for (let c = 0; c < 3; c++) { this.head[3 * n + c] = p[j + c]; this.tail[3 * n + c] = p[j + c] - v[j + c] * long }
      this.alpha[n] = a
    }
    return this.live > 0
  }

  /** A streak's way turned into the pull (`G`), as fast as it went: it falls into the core, never swinging past it. */
  private steer(j: number, dt: number): void {
    const { v, G } = this
    const g = Math.sqrt(G[0] * G[0] + G[1] * G[1] + G[2] * G[2])
    const s = Math.sqrt(v[j] * v[j] + v[j + 1] * v[j + 1] + v[j + 2] * v[j + 2])
    if (g < 1e-4 || s < 1e-6) return
    const share = 1 - Math.exp(-dt * STEER)
    for (let c = 0; c < 3; c++) v[j + c] += ((G[c] / g) * s - v[j + c]) * share
    const now = Math.sqrt(v[j] * v[j] + v[j + 1] * v[j + 1] + v[j + 2] * v[j + 2])
    if (now > 1e-6) for (let c = 0; c < 3; c++) v[j + c] *= s / now
  }

  /** Streak `i` let go behind you: up the current from your eye, to one side of it, already going past you. */
  private begin(i: number, field: WellField, plane: number, eye: V3, speed: number): boolean {
    const G = this.G
    field.gravityAt(eye, plane, this.none, G)
    const g = Math.sqrt(G[0] * G[0] + G[1] * G[1] + G[2] * G[2])
    if (g < 1e-4) return false
    const x = G[0] / g, y = G[1] / g, z = G[2] / g
    // Two ways square to the current.
    const flat = Math.abs(y) < 0.9
    let ax = flat ? -z : 0, ay = flat ? 0 : z, az = flat ? x : -y
    const l = Math.sqrt(ax * ax + ay * ay + az * az)
    ax /= l; ay /= l; az /= l
    const bx = y * az - z * ay, by = z * ax - x * az, bz = x * ay - y * ax
    let turn = this.rand() * Math.PI * 2
    // In view: about the way you look, across the current, to one side of its middle or the other.
    const la = this.look[0] * ax + this.look[1] * ay + this.look[2] * az, lb = this.look[0] * bx + this.look[1] * by + this.look[2] * bz
    if (la * la + lb * lb > 0.12 && this.rand() < IN_VIEW) {
      const off = this.half * (AIM + (1 - AIM) * this.rand())
      turn = Math.atan2(lb, la) + (turn < Math.PI ? off : -off)
    }
    const back = BACK_MIN + (BACK_MAX - BACK_MIN) * this.rand()
    // They draw together on their way to the core: further out, the further back, so CLEAR is still clear beside you.
    const clear = CLEAR * (1 + back / NARROWS)
    const r = clear + (WIDE - clear) * Math.sqrt(this.rand())
    const c = Math.cos(turn) * r, s = Math.sin(turn) * r
    const j = 3 * i
    this.p[j] = eye[0] - x * back + ax * c + bx * s
    this.p[j + 1] = eye[1] - y * back + ay * c + by * s
    this.p[j + 2] = eye[2] - z * back + az * c + bz * s
    this.share[i] = SHARE + (1 - SHARE) * this.rand()
    const v0 = 8 + speed * (1.05 + 0.4 * this.rand())
    this.v[j] = x * v0; this.v[j + 1] = y * v0; this.v[j + 2] = z * v0
    return true
  }
}
