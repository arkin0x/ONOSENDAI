/**
 * wellField.ts - the wells' pull, every frame, with nothing allocated (DECK-0010 §8.12.5 to §8.12.7).
 *
 * The store (store/useGravityWells.ts) hands the field the wells it applies, for the room you stand in, whenever they
 * change (set). The walk (store/walkFluid.ts) then asks, each frame and each substep, for the total gravity at the
 * walker's point (gravityAt), the solid cores' hold on it (holdOutOfCores) and its up (easeUp).
 *
 * Numbers, not bigints. A well's C and the walker's gibson are both in one room, so on each axis their difference is
 * under 4,096 and exact as a float (§8.12.5, Distance). Each well's centre is kept relative to the middle of the
 * walker's anchor gibson, and worked out again only when the anchor changes (setAnchor): a frame does arithmetic on
 * Float64Arrays and writes into the caller's own vectors.
 *
 * Ramps (§8.12.6). Each well slot has a factor moving in a straight line between 0 and 1 over RAMP_MS: in when a well
 * is first applied, placed, its strength changed, unmuted or turned back on; out when it is picked up, muted or
 * turned off. A strength change is the old well going out while the new one comes in, so W stays whole through it and
 * the pull moves smoothly from one strength to the other. A well already held in a room you walk back into is applied
 * at once (`instant`). The walker's own movement never starts a ramp.
 *
 * World gravity. The spec's world gravity is -Y. ONOSENDAI's walk takes its down from the view (lib/walkDown.ts;
 * arkinox, 2026-11-10), -Y in the default view, so the field fades the walk's own down: the same thing in the default
 * view, and in a turned view the world gravity you were already walking in.
 */

import type { Plane } from 'cyberspace-core'
import type { Position } from '../space'
import { stateAt, type Orbit } from '../wildWells/wildWells'
import { coreRadiusOf, radiusOf, UP_HOLD } from './wellRules'

/** A ramp's length, ms (§8.12.6). */
export const RAMP_MS = 2000
/** How long the walker's up takes to follow its target: a time constant, so it is about 98% there in 0.4 s (§8.12.7). */
export const UP_TAU_S = 0.1
/** Under reduced motion the up eases more slowly (§8.12.7 MAY). */
export const UP_TAU_REDUCED_S = 0.25
/** The most well slots the field holds: 64 others, your own, and those still ramping out. */
export const FIELD_SLOTS = 256
/** How far above a core's surface the walker's point is held, gibsons: 0, the point is its feet, on the surface, where W is whole at 1x (§8.12.6). */
export const STAND = 0

/** A well as the store applies it. `key` is its placement and strength: a new key is a new well to ramp in. */
export interface AppliedWell {
  key: string
  at: Position
  plane: Plane
  cores: number
  strength: number
  /** Applied at once, no ramp: a well of a room whose wells the reader already held, entered again (§8.12.6). */
  instant?: boolean
  /**
   * A wild well (lib/wildWells, behind `?wildwells=1`): its centre moves along `orbit`, member `member` of it, from
   * `at`, its region's base corner, by the clock tick gives. No room holds it: its pull is a plain sphere that crosses
   * rooms (WILD-WELLS-PLAN.md §4).
   */
  move?: WildMove
}

/** How a wild well's centre moves: its orbit, and which of a pair (0 for one alone). */
export interface WildMove { orbit: Orbit; member: 0 | 1 }

/** Further than this from the anchor on any axis, gibsons, a wild well's region base is too far for its well to reach the walker. */
const WILD_NEAR = 1n << 17n
/** A tick this long after the last, ms, or longer, is a gap (a hidden tab): what the centre moved over it is not a frame's. */
export const WILD_GAP_MS = 100

/**
 * A small vector, written in place: x, y, z at 0, 1, 2. A Float64Array, not an object: V8 stores a double written to
 * an object's field in a box of its own, a few bytes of garbage a write, and a typed array's element in place.
 */
export type V3 = Float64Array
/** A new V3. Not for a frame: made once and kept. */
export const vec3 = (x = 0, y = 0, z = 0): V3 => Float64Array.of(x, y, z)

/** The field's numbers in and out, in `WellField.io`: the frame's clock (ms), W as gravityAt left it, onCore's skin. */
export const NOW = 0
export const W_OUT = 1
export const SKIN = 2
/** How far above a core's surface a walker standing on it is drawn back down to it (snapToCore), gibsons. */
export const SNAP = 3

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)

export class WellField {
  /** Wells in the field (ramping out ones included). */
  n = 0
  private readonly keys: string[] = new Array<string>(FIELD_SLOTS).fill('')
  private readonly gx = new Array<bigint>(FIELD_SLOTS).fill(0n)
  private readonly gy = new Array<bigint>(FIELD_SLOTS).fill(0n)
  private readonly gz = new Array<bigint>(FIELD_SLOTS).fill(0n)
  /** Each well's centre less the middle of the anchor gibson, gibsons (setAnchor). */
  private readonly cx = new Float64Array(FIELD_SLOTS)
  private readonly cy = new Float64Array(FIELD_SLOTS)
  private readonly cz = new Float64Array(FIELD_SLOTS)
  /** Whether the well is in the anchor's room (rule 2), as of setAnchor. */
  private readonly near = new Uint8Array(FIELD_SLOTS)
  private readonly plane = new Uint8Array(FIELD_SLOTS)
  private readonly R = new Float64Array(FIELD_SLOTS)
  private readonly rc = new Float64Array(FIELD_SLOTS)
  private readonly s = new Float64Array(FIELD_SLOTS)
  private readonly from = new Float64Array(FIELD_SLOTS)
  private readonly to = new Float64Array(FIELD_SLOTS)
  private readonly t0 = new Float64Array(FIELD_SLOTS)
  /**
   * How hard each slot pulled the walker in the walker's own last step, in g (0: not at all): written by that step's
   * gravityAt, or by pullsAlone while a core holds it. What says "you are being pulled" is this, never a second reckoning
   * (store/wellPull.ts, scene/WellCurrent.tsx).
   */
  readonly pulls = new Float64Array(FIELD_SLOTS)
  /** A wild well's motion, null for a placed well (still). */
  private readonly mv = new Array<WildMove | null>(FIELD_SLOTS).fill(null)
  /** A wild well's centre from its region's base corner, gibsons, as of the last tick; how far it moved in that tick; its velocity, gibsons a second. */
  private readonly ox = new Float64Array(FIELD_SLOTS)
  private readonly oy = new Float64Array(FIELD_SLOTS)
  private readonly oz = new Float64Array(FIELD_SLOTS)
  private readonly mx = new Float64Array(FIELD_SLOTS)
  private readonly my = new Float64Array(FIELD_SLOTS)
  private readonly mz = new Float64Array(FIELD_SLOTS)
  private readonly wvx = new Float64Array(FIELD_SLOTS)
  private readonly wvy = new Float64Array(FIELD_SLOTS)
  private readonly wvz = new Float64Array(FIELD_SLOTS)
  /** A wild well's region base less the anchor gibson, gibsons (setAnchor), when near. */
  private readonly bx = new Float64Array(FIELD_SLOTS)
  private readonly by = new Float64Array(FIELD_SLOTS)
  private readonly bz = new Float64Array(FIELD_SLOTS)
  /** Whether a wild well's centre has been placed once: its first placing moves it nowhere. */
  private readonly placed = new Uint8Array(FIELD_SLOTS)
  /** How many slots hold a wild well: none, and tick costs nothing. */
  private moving = 0
  /** The wild clock's last tick, Unix ms (NaN before the first), and how long since the one before. */
  tickAt = NaN
  tickGap = Infinity
  /** The placed wells as last set, and the wild wells as last setWild: the field holds both. */
  private placedList: readonly AppliedWell[] = []
  private wildList: readonly AppliedWell[] = []
  /** The `?wellbuild=1` sandbox's own wells (store/wellBuilds.ts): this device's alone, never read from or sent to a relay. */
  private sandboxList: readonly AppliedWell[] = []
  private anchor: Position | null = null
  private ax = 0n
  private ay = 0n
  private az = 0n
  private roomX = 0n
  private roomY = 0n
  private roomZ = 0n

  /**
   * The frame's clock in (io[NOW], ms, set once a frame before gravityAt), W out (io[W_OUT]), and how near a core's
   * held sphere counts as standing on it (io[SKIN], gibsons). Numbers in a typed array, not fields or arguments: a
   * frame boxes no double.
   */
  readonly io = Float64Array.of(0, 0, 0.05, 0.4)

  /** The factor of slot `i` at `now` (ms). Not for a frame: gravityAt works it out inline. */
  factor(i: number, now: number): number {
    const t = clamp01((now - this.t0[i]) / RAMP_MS)
    return this.from[i] + (this.to[i] - this.from[i]) * t
  }

  /**
   * The wells applied now. Those already in the field keep their ramp; new ones ramp in (at once when `instant`);
   * those gone ramp out from where they are. Not a frame's work: called when the store's wells change.
   */
  set(wells: readonly AppliedWell[], now: number, instant = false): void {
    this.placedList = wells
    this.applyAll(this.others(wells, this.wildList, this.sandboxList), now, instant)
  }

  /** The wild wells applied now (lib/wildWells): ramped in and out as set's are, the placed wells kept as they are. */
  setWild(wells: readonly AppliedWell[], now: number): void {
    this.wildList = wells
    this.applyAll(this.others(this.placedList, wells, this.sandboxList), now, false)
  }

  /** The `?wellbuild=1` sandbox's wells (store/wellBuilds.ts): applied as the others are, at once. */
  setSandbox(wells: readonly AppliedWell[], now: number): void {
    this.sandboxList = wells
    this.applyAll(this.others(this.placedList, this.wildList, wells), now, false)
  }

  private others(placed: readonly AppliedWell[], wild: readonly AppliedWell[], sandbox: readonly AppliedWell[]): readonly AppliedWell[] {
    if (wild.length === 0 && sandbox.length === 0) return placed
    return placed.concat(wild, sandbox)
  }

  private applyAll(wells: readonly AppliedWell[], now: number, instant: boolean): void {
    // The slots may move: a walker's lock on one is found again by its key (keyOf, slotOf).
    this.gen++
    const want = new Map<string, AppliedWell>()
    for (const w of wells) if (!want.has(w.key)) want.set(w.key, w)
    // Keep what is still wanted or still ramping out.
    const keep: number[] = []
    for (let i = 0; i < this.n; i++) {
      const k = this.keys[i]
      const f = this.factor(i, now)
      const w = want.get(k)
      if (w) {
        if (this.to[i] !== 1) { this.from[i] = f; this.to[i] = 1; this.t0[i] = instant || w.instant ? now - RAMP_MS : now }
        want.delete(k)
        keep.push(i)
      } else if (f > 0) {
        if (this.to[i] !== 0) { this.from[i] = f; this.to[i] = 0; this.t0[i] = instant ? now - RAMP_MS : now }
        keep.push(i)
      }
    }
    // Compact in place, oldest first (a kept slot only ever moves down).
    let j = 0
    for (const i of keep) { if (i !== j) this.copy(i, j); j++ }
    this.n = j
    for (const w of want.values()) {
      if (this.n >= FIELD_SLOTS) break
      const i = this.n++
      this.keys[i] = w.key
      this.gx[i] = w.at.x
      this.gy[i] = w.at.y
      this.gz[i] = w.at.z
      this.plane[i] = w.plane
      this.R[i] = radiusOf(w.cores)
      this.rc[i] = coreRadiusOf(w.cores)
      this.s[i] = w.strength
      this.from[i] = 0
      this.to[i] = 1
      this.t0[i] = instant || w.instant ? now - RAMP_MS : now
      this.pulls[i] = 0
      this.mv[i] = w.move ?? null
      this.mx[i] = 0; this.my[i] = 0; this.mz[i] = 0
      this.wvx[i] = 0; this.wvy[i] = 0; this.wvz[i] = 0
      this.placed[i] = 0
      // Where it is as of the last tick; before the first, the first tick places it (useWildWells ticks as it sets).
      if (w.move && !Number.isNaN(this.tickAt)) this.place(i, this.tickAt, false)
    }
    this.moving = 0
    for (let i = 0; i < this.n; i++) if (this.mv[i] !== null) this.moving++
    // Every centre again against the anchor held.
    const a = this.anchor
    this.anchor = null
    if (a) this.setAnchor(a)
  }

  /** The ramp factor of the well `key` at `now` (ms), 0 when the field does not hold it: what its look fades by. */
  rampOf(key: string, now: number): number {
    for (let i = 0; i < this.n; i++) if (this.keys[i] === key) return this.factor(i, now)
    return 0
  }

  /** Counted up each time the slots may have moved (set, clear): a lock on a slot older than this is found again by key. */
  gen = 0

  /** Whether the well in slot `i` is on its way out (taken away, ramping down to nothing). */
  going(i: number): boolean {
    return i >= 0 && i < this.n && this.to[i] === 0
  }

  /** The well key in slot `i` ('' for none). */
  keyOf(i: number): string {
    return i >= 0 && i < this.n ? this.keys[i] : ''
  }

  /** The slot holding the well `key` now, -1 when the field no longer holds it. Nothing allocated. */
  slotOf(key: string): number {
    if (key === '') return -1
    for (let i = 0; i < this.n; i++) if (this.keys[i] === key) return i
    return -1
  }

  /** Everything let go at once: no field. */
  clear(): void {
    this.gen++
    this.n = 0
    this.moving = 0
    this.placedList = []
    this.wildList = []
    this.sandboxList = []
    this.tickAt = NaN
    this.tickGap = Infinity
    this.anchor = null
    this.pulls.fill(0)
  }

  /** Whether anything is in the field (standing or still ramping out). */
  any(): boolean {
    return this.n > 0
  }

  /** Whether a well of this room is still easing in at `now` (ms): not yet as strong as it will be. */
  easing(now: number): boolean {
    for (let i = 0; i < this.n; i++) if (this.near[i] === 1 && this.to[i] === 1 && this.factor(i, now) < 1) return true
    return false
  }

  /** Whether slot `i` stands (is not ramping out): its core is solid and drawn. */
  standing(i: number): boolean {
    return this.to[i] === 1
  }

  /** Slot `i`'s core radius, gibsons: 0 when there is no such slot. For a ground vehicle's turn (store/groundWell.ts). */
  coreRadius(i: number): number {
    return i >= 0 && i < this.n ? this.rc[i] : 0
  }

  /**
   * Slot `i`'s centre less the cell `p`, in gibsons, into `out`, and in out[3] its core's radius: false, and nothing
   * written, when it is ramping out, or in another plane or room. For the compass (scene/compassGravity.ts wellChunk):
   * it leaves the walker's anchor alone, and is asked only when the walker's cell changes.
   */
  coreFrom(i: number, p: Position, plane: number, out: Float64Array): boolean {
    if (i < 0 || i >= this.n || this.to[i] !== 1 || this.plane[i] !== plane) return false
    if (this.mv[i] !== null) {
      const dx = this.gx[i] - p.x, dy = this.gy[i] - p.y, dz = this.gz[i] - p.z
      if (dx > WILD_NEAR || dx < -WILD_NEAR || dy > WILD_NEAR || dy < -WILD_NEAR || dz > WILD_NEAR || dz < -WILD_NEAR) return false
      out[0] = Number(dx) + this.ox[i] - 0.5
      out[1] = Number(dy) + this.oy[i] - 0.5
      out[2] = Number(dz) + this.oz[i] - 0.5
      out[3] = this.rc[i]
      return true
    }
    if ((this.gx[i] >> 12n) !== (p.x >> 12n) || (this.gy[i] >> 12n) !== (p.y >> 12n) || (this.gz[i] >> 12n) !== (p.z >> 12n)) return false
    out[0] = Number(this.gx[i] - p.x)
    out[1] = Number(this.gy[i] - p.y)
    out[2] = Number(this.gz[i] - p.z)
    out[3] = this.rc[i]
    return true
  }

  private copy(from: number, to: number): void {
    this.keys[to] = this.keys[from]
    this.gx[to] = this.gx[from]; this.gy[to] = this.gy[from]; this.gz[to] = this.gz[from]
    this.plane[to] = this.plane[from]
    this.R[to] = this.R[from]; this.rc[to] = this.rc[from]; this.s[to] = this.s[from]
    this.from[to] = this.from[from]; this.to[to] = this.to[from]; this.t0[to] = this.t0[from]
    this.pulls[to] = this.pulls[from]
    this.mv[to] = this.mv[from]
    this.placed[to] = this.placed[from]
    this.ox[to] = this.ox[from]; this.oy[to] = this.oy[from]; this.oz[to] = this.oz[from]
    this.mx[to] = this.mx[from]; this.my[to] = this.my[from]; this.mz[to] = this.mz[from]
    this.wvx[to] = this.wvx[from]; this.wvy[to] = this.wvy[from]; this.wvz[to] = this.wvz[from]
    this.bx[to] = this.bx[from]; this.by[to] = this.by[from]; this.bz[to] = this.bz[from]
  }

  /**
   * Wild well `i`'s centre at `t` (Unix ms) from its region's base, and its velocity; with `moved`, how far it went
   * since the centre held before. Its centre from the anchor too, when near. Nothing allocated.
   */
  private place(i: number, t: number, moved: boolean): void {
    const m = this.mv[i]
    if (!m) return
    stateAt(m.orbit, t, wildP, wildV)
    const o = 3 * m.member
    if (moved && this.placed[i] === 1) { this.mx[i] = wildP[o] - this.ox[i]; this.my[i] = wildP[o + 1] - this.oy[i]; this.mz[i] = wildP[o + 2] - this.oz[i] }
    else { this.mx[i] = 0; this.my[i] = 0; this.mz[i] = 0 }
    this.placed[i] = 1
    this.ox[i] = wildP[o]; this.oy[i] = wildP[o + 1]; this.oz[i] = wildP[o + 2]
    this.wvx[i] = wildV[o]; this.wvy[i] = wildV[o + 1]; this.wvz[i] = wildV[o + 2]
    if (this.near[i] === 1) {
      this.cx[i] = this.bx[i] + this.ox[i] - 0.5
      this.cy[i] = this.by[i] + this.oy[i] - 0.5
      this.cz[i] = this.bz[i] + this.oz[i] - 0.5
    }
  }

  /**
   * The wild wells' clock (Unix ms, the world clock): every moving centre to where it is at `t`, once a frame. The same
   * `t` again does nothing. Nothing allocated; with no wild well in the field, nothing at all.
   */
  tick(t: number): void {
    if (t === this.tickAt) return
    this.tickGap = Number.isNaN(this.tickAt) ? Infinity : t - this.tickAt
    this.tickAt = t
    if (this.moving === 0) return
    for (let i = 0; i < this.n; i++) if (this.mv[i] !== null) this.place(i, t, true)
  }

  /**
   * Slot `i`'s centre less the middle of the anchor gibson, gibsons, into `out` (as gravityAt measures it): false, and
   * nothing written, when it is not near the anchor (another room, or a wild well's region too far). For the builds on
   * a well's surface (store/wellBuilds.ts), measured in the well's own frame.
   */
  centreOf(i: number, out: V3): boolean {
    if (i < 0 || i >= this.n || this.near[i] === 0) return false
    out[0] = this.cx[i]; out[1] = this.cy[i]; out[2] = this.cz[i]
    return true
  }

  /** Slot `i`'s plane and its core's radius, gibsons (NaN for no such slot). */
  planeOf(i: number): number { return i >= 0 && i < this.n ? this.plane[i] : -1 }
  coreOf(i: number): number { return i >= 0 && i < this.n ? this.rc[i] : NaN }

  /** Whether slot `i` is a wild well, whose centre moves. */
  isMoving(i: number): boolean {
    return i >= 0 && i < this.n && this.mv[i] !== null
  }

  /** How far wild well `i`'s centre moved in the last tick, gibsons, into `out` (zero for a placed well). */
  movedBy(i: number, out: V3): void {
    const m = i >= 0 && i < this.n && this.mv[i] !== null
    out[0] = m ? this.mx[i] : 0; out[1] = m ? this.my[i] : 0; out[2] = m ? this.mz[i] : 0
  }

  /** Wild well `i`'s velocity, gibsons a second, into `out` (zero for a placed well). */
  velocityOf(i: number, out: V3): void {
    const m = i >= 0 && i < this.n && this.mv[i] !== null
    out[0] = m ? this.wvx[i] : 0; out[1] = m ? this.wvy[i] : 0; out[2] = m ? this.wvz[i] : 0
  }

  /**
   * The walker's anchor gibson: each well's centre is measured from its middle. Bigint work only when the anchor is
   * another gibson than the last; the same gibson costs three comparisons.
   */
  setAnchor(at: Position): void {
    if (at === this.anchor || (this.anchor && at.x === this.ax && at.y === this.ay && at.z === this.az)) return
    this.anchor = at
    this.ax = at.x; this.ay = at.y; this.az = at.z
    this.roomX = at.x >> 12n; this.roomY = at.y >> 12n; this.roomZ = at.z >> 12n
    for (let i = 0; i < this.n; i++) {
      if (this.mv[i] !== null) {
        // A wild well: no room holds it; near when its region is near enough to reach.
        const dx = this.gx[i] - at.x, dy = this.gy[i] - at.y, dz = this.gz[i] - at.z
        const near = dx <= WILD_NEAR && dx >= -WILD_NEAR && dy <= WILD_NEAR && dy >= -WILD_NEAR && dz <= WILD_NEAR && dz >= -WILD_NEAR
        this.near[i] = near ? 1 : 0
        if (!near) continue
        this.bx[i] = Number(dx); this.by[i] = Number(dy); this.bz[i] = Number(dz)
        this.cx[i] = this.bx[i] + this.ox[i] - 0.5
        this.cy[i] = this.by[i] + this.oy[i] - 0.5
        this.cz[i] = this.bz[i] + this.oz[i] - 0.5
        continue
      }
      const same = (this.gx[i] >> 12n) === this.roomX && (this.gy[i] >> 12n) === this.roomY && (this.gz[i] >> 12n) === this.roomZ
      this.near[i] = same ? 1 : 0
      if (!same) continue
      // Integers first, then floats: both in one room, so each difference is exact (§8.12.5).
      this.cx[i] = Number(this.gx[i] - at.x)
      this.cy[i] = Number(this.gy[i] - at.y)
      this.cz[i] = Number(this.gz[i] - at.z)
    }
  }

  /**
   * The total gravity at the point `p` (gibsons from the middle of the anchor gibson), in `plane`, at io[NOW], in g,
   * written into `out` (§8.12.6): each well's s x f toward its centre, and the world's `down` (a unit vector) faded by
   * 1 - min(1, sum f). W, the faded share, is left in io[W_OUT]. `pulls`, when given, gets each slot's own s x f (the
   * walker's step gives this field's `pulls`). Nothing allocated.
   */
  gravityAt(p: V3, plane: number, down: V3, out: V3, pulls: Float64Array | null = null): void {
    let W = 0
    let gx = 0
    let gy = 0
    let gz = 0
    const now = this.io[NOW]
    const px = p[0], py = p[1], pz = p[2]
    for (let i = 0; i < this.n; i++) {
      if (pulls) pulls[i] = 0
      if (this.near[i] === 0 || this.plane[i] !== plane) continue
      let t = (now - this.t0[i]) / RAMP_MS
      if (t > 1) t = 1
      else if (t < 0) t = 0
      const k = this.from[i] + (this.to[i] - this.from[i]) * t
      if (k <= 0) continue
      const vx = px - this.cx[i]
      const vy = py - this.cy[i]
      const vz = pz - this.cz[i]
      const d = Math.sqrt(vx * vx + vy * vy + vz * vz)
      const R = this.R[i]
      if (d >= R) continue
      const rc = this.rc[i]
      const f = (d <= rc ? 1 : (R - d) / (R - rc)) * k
      W += f
      if (pulls) pulls[i] = this.s[i] * f
      if (d > 0) {
        const a = (this.s[i] * f) / d
        gx -= vx * a
        gy -= vy * a
        gz -= vz * a
      }
    }
    if (W > 1) W = 1
    const world = 1 - W
    out[0] = gx + down[0] * world
    out[1] = gy + down[1] * world
    out[2] = gz + down[2] * world
    this.io[W_OUT] = W
  }

  /** Slot `i` alone pulls the walker, `g` hard: the core it stands on (pullOf). */
  pullsAlone(i: number, G: V3): void {
    for (let j = 0; j < this.n; j++) this.pulls[j] = 0
    this.pulls[i] = Math.sqrt(G[0] * G[0] + G[1] * G[1] + G[2] * G[2])
  }

  /** How far the point `p` is from the middle of the core it is nearest to for its size, in that core's radii (1: on its surface); Infinity with none in `plane`. */
  coresAway(p: V3, plane: number): number {
    let least = Infinity
    for (let i = 0; i < this.n; i++) {
      if (this.near[i] === 0 || this.plane[i] !== plane) continue
      const vx = p[0] - this.cx[i]
      const vy = p[1] - this.cy[i]
      const vz = p[2] - this.cz[i]
      const away = Math.sqrt(vx * vx + vy * vy + vz * vz) / this.rc[i]
      if (away < least) least = away
    }
    return least
  }

  /** The slot of the last core holdOutOfCores held the point on (-1: none), for the walker's lock (wellWalk). */
  heldCore = -1

  /**
   * The pull of well `i` alone at the point `p`, in g, written into `out`: its s x f toward its centre, the falloff law
   * unchanged, no other well and none of the world's gravity (§8.12.7: a walker standing on a core is held by that
   * core alone). W, its factor, is left in io[W_OUT]. False, `out` untouched, when the slot is not that well's any
   * more (gone, ramped out, another room or plane) or the point is out of its reach. Nothing allocated.
   */
  pullOf(i: number, p: V3, plane: number, out: V3): boolean {
    if (i < 0 || i >= this.n || this.near[i] === 0 || this.plane[i] !== plane) return false
    let t = (this.io[NOW] - this.t0[i]) / RAMP_MS
    if (t > 1) t = 1
    else if (t < 0) t = 0
    const k = this.from[i] + (this.to[i] - this.from[i]) * t
    if (k <= 0) return false
    const vx = p[0] - this.cx[i]
    const vy = p[1] - this.cy[i]
    const vz = p[2] - this.cz[i]
    const d = Math.sqrt(vx * vx + vy * vy + vz * vz)
    const R = this.R[i]
    if (d >= R || d < 1e-9) return false
    const rc = this.rc[i]
    const f = (d <= rc ? 1 : (R - d) / (R - rc)) * k
    const a = (this.s[i] * f) / d
    out[0] = -vx * a
    out[1] = -vy * a
    out[2] = -vz * a
    this.io[W_OUT] = f > 1 ? 1 : f
    return true
  }

  /**
   * The solid cores hold the walker's point (§8.12.7): a point closer than a core's radius plus STAND to its centre is
   * put back on that sphere along the line from the centre (straight along `up0`, the world's up, when exactly at the
   * centre). `p` is moved in place, and the return value is how many cores held it. Only standing wells in `plane` and
   * the anchor's room. Where cores overlap, the nearest core the point is in (the least deep in it) is held last, so the
   * point ends on its surface (review of #1345: not the last in slot order): heldCore is that core and `normal` its
   * outward normal at the point.
   */
  holdOutOfCores(p: V3, plane: number, up0: V3, normal: V3): number {
    this.heldCore = -1
    // The nearest core the point is in: the least deep in it, the surface it is closest to coming out of.
    let nearest = -1
    let least = Infinity
    for (let i = 0; i < this.n; i++) {
      if (this.near[i] === 0 || this.plane[i] !== plane || this.to[i] !== 1) continue
      const vx = p[0] - this.cx[i]
      const vy = p[1] - this.cy[i]
      const vz = p[2] - this.cz[i]
      const depth = this.rc[i] + STAND - Math.sqrt(vx * vx + vy * vy + vz * vz)
      if (depth > 0 && depth < least) { least = depth; nearest = i }
    }
    if (nearest < 0) return 0
    // Out of every other core first, the nearest last, so the point ends on the nearest's surface with its normal
    // wherever cores overlap (review of #1345: not the last in slot order).
    let held = 0
    for (let k = 0; k <= this.n; k++) {
      const i = k === this.n ? nearest : k
      if (k < this.n && i === nearest) continue
      if (this.near[i] === 0 || this.plane[i] !== plane || this.to[i] !== 1) continue
      const vx = p[0] - this.cx[i]
      const vy = p[1] - this.cy[i]
      const vz = p[2] - this.cz[i]
      const min = this.rc[i] + STAND
      const d2 = vx * vx + vy * vy + vz * vz
      if (d2 >= min * min) continue
      const d = Math.sqrt(d2)
      if (d > 1e-9) { normal[0] = vx / d; normal[1] = vy / d; normal[2] = vz / d }
      else { normal[0] = up0[0]; normal[1] = up0[1]; normal[2] = up0[2] }
      p[0] = this.cx[i] + normal[0] * min
      p[1] = this.cy[i] + normal[1] * min
      p[2] = this.cz[i] + normal[2] * min
      this.heldCore = i
      held++
    }
    return held
  }

  /**
   * A walker that stood on a core keeps to it as it walks (§8.12.7: the core holds it): a point within io[SNAP] above
   * the nearest standing core's surface is put back on it along the line from the centre, and `normal` is that line.
   * The index of the core, or -1 when none is that near. The caller takes the speed off the surface.
   */
  snapToCore(p: V3, plane: number, normal: V3): number {
    let best = -1
    let gap = this.io[SNAP]
    for (let i = 0; i < this.n; i++) {
      if (this.near[i] === 0 || this.plane[i] !== plane || this.to[i] !== 1) continue
      const vx = p[0] - this.cx[i]
      const vy = p[1] - this.cy[i]
      const vz = p[2] - this.cz[i]
      const d = Math.sqrt(vx * vx + vy * vy + vz * vz)
      const g = d - (this.rc[i] + STAND)
      if (g < 0 || g > gap || d < 1e-9) continue
      gap = g
      best = i
      normal[0] = vx / d; normal[1] = vy / d; normal[2] = vz / d
    }
    if (best < 0) return -1
    const r = this.rc[best] + STAND
    p[0] = this.cx[best] + normal[0] * r
    p[1] = this.cy[best] + normal[1] * r
    p[2] = this.cz[best] + normal[2] * r
    return best
  }

  /** Whether the point `p` stands on a core: within io[SKIN] of a standing core's held sphere. */
  onCore(p: V3, plane: number): boolean {
    const skin = this.io[SKIN]
    for (let i = 0; i < this.n; i++) {
      if (this.near[i] === 0 || this.plane[i] !== plane || this.to[i] !== 1) continue
      const vx = p[0] - this.cx[i]
      const vy = p[1] - this.cy[i]
      const vz = p[2] - this.cz[i]
      const r = this.rc[i] + STAND + skin
      if (vx * vx + vy * vy + vz * vz <= r * r) return true
    }
    return false
  }

  /**
   * Every well whose field reaches the point `p` in `plane` at io[NOW] (its factor above 0, closer than R), the nearest
   * `seen.cap` of them, nearest first, written into `seen` (the 3D compass's balls, owner 2026-12-18: "make sure the 3d
   * compass supports multiple wells"): each one's centre from the anchor gibson (at[3i..]), the unit way to it from `p`
   * (dir[3i..]), its pull on `p` in g (pull[i]) and its slot. Nothing allocated.
   */
  reachingWells(p: V3, plane: number, seen: WellsSeen): number {
    const now = this.io[NOW]
    let n = 0
    for (let i = 0; i < this.n; i++) {
      if (this.near[i] === 0 || this.plane[i] !== plane) continue
      let t = (now - this.t0[i]) / RAMP_MS
      if (t > 1) t = 1
      else if (t < 0) t = 0
      const k = this.from[i] + (this.to[i] - this.from[i]) * t
      if (k <= 0) continue
      const vx = this.cx[i] - p[0]
      const vy = this.cy[i] - p[1]
      const vz = this.cz[i] - p[2]
      const d = Math.sqrt(vx * vx + vy * vy + vz * vz)
      const R = this.R[i]
      if (d >= R) continue
      // Insertion by distance into the fixed arrays: the farthest drops off the end once full.
      let j = n < seen.cap ? n++ : seen.cap
      while (j > 0 && seen.dist[j - 1] > d) {
        if (j < seen.cap) seen.move(j - 1, j)
        j--
      }
      if (j >= seen.cap) continue
      const rc = this.rc[i]
      seen.dist[j] = d
      seen.slot[j] = i
      seen.pull[j] = this.s[i] * (d <= rc ? 1 : (R - d) / (R - rc)) * k
      seen.at[3 * j] = this.cx[i]; seen.at[3 * j + 1] = this.cy[i]; seen.at[3 * j + 2] = this.cz[i]
      if (d > 1e-9) { seen.dir[3 * j] = vx / d; seen.dir[3 * j + 1] = vy / d; seen.dir[3 * j + 2] = vz / d }
      else { seen.dir[3 * j] = 0; seen.dir[3 * j + 1] = 0; seen.dir[3 * j + 2] = 0 }
    }
    seen.n = n
    return n
  }

  /** Whether any well's field reaches the point `p` in `plane` at io[NOW] (its factor above 0): the walk is under the wells. */
  reaches(p: V3, plane: number): boolean {
    const now = this.io[NOW]
    for (let i = 0; i < this.n; i++) {
      if (this.near[i] === 0 || this.plane[i] !== plane) continue
      if (this.factor(i, now) <= 0) continue
      const vx = p[0] - this.cx[i]
      const vy = p[1] - this.cy[i]
      const vz = p[2] - this.cz[i]
      const R = this.R[i]
      if (vx * vx + vy * vy + vz * vz < R * R) return true
    }
    return false
  }
}

/** A wild well's state, written by place: both members of its pair. */
const wildP = new Float64Array(6)
const wildV = new Float64Array(6)

/** What easeUp reads besides the up and G: the frame's length and the time constant, seconds. */
export interface UpEase { dt: number; tau: number }

/**
 * The walker's up eased toward its target (§8.12.7): the target is -G / |G|, or the last up when |G| is under
 * UP_HOLD; the turn is along the shortest arc, by the share 1 - exp(-dt / tau) of the angle left. `up` is turned in
 * place, and stays a unit vector. Whether the target was held.
 */
export function easeUp(up: V3, G: V3, e: UpEase): boolean {
  const m = Math.sqrt(G[0] * G[0] + G[1] * G[1] + G[2] * G[2])
  if (m < UP_HOLD) return true
  target[0] = -G[0] / m
  target[1] = -G[1] / m
  target[2] = -G[2] / m
  target[3] = e.dt <= 0 ? 0 : 1 - Math.exp(-e.dt / e.tau)
  turnToward(up, target)
  return false
}
/** The target up, and at [3] the share of the turn. */
const target = new Float64Array(4)

/**
 * Turn unit vector `u` toward the unit vector at t[0..2] by share t[3] of the angle between them, along the shortest
 * arc.
 */
export function turnToward(u: V3, t: Float64Array): void {
  const k = t[3]
  const ux = u[0], uy = u[1], uz = u[2]
  const tx = t[0], ty = t[1], tz = t[2]
  const dot = ux * tx + uy * ty + uz * tz
  const c = dot > 1 ? 1 : dot < -1 ? -1 : dot
  const angle = Math.acos(c)
  if (angle < 1e-6 || k <= 0) return
  if (k >= 1) { u[0] = tx; u[1] = ty; u[2] = tz; return }
  // The axis of the turn: u x t, or any axis square to u when they are opposite.
  let ax = uy * tz - uz * ty
  let ay = uz * tx - ux * tz
  let az = ux * ty - uy * tx
  let al = Math.sqrt(ax * ax + ay * ay + az * az)
  if (al < 1e-9) {
    // Opposite: turn about whichever world axis is most square to u.
    if (Math.abs(ux) < 0.9) { ax = 0; ay = -uz; az = uy } else { ax = uz; ay = 0; az = -ux }
    al = Math.sqrt(ax * ax + ay * ay + az * az)
  }
  ax /= al; ay /= al; az /= al
  // Rodrigues: rotate u about the axis by k x angle (the axis is square to u, so the last term is 0).
  const th = angle * k
  const cs = Math.cos(th)
  const sn = Math.sin(th)
  const x = ux * cs + (ay * uz - az * uy) * sn
  const y = uy * cs + (az * ux - ax * uz) * sn
  const z = uz * cs + (ax * uy - ay * ux) * sn
  const l = Math.sqrt(x * x + y * y + z * z)
  u[0] = x / l; u[1] = y / l; u[2] = z / l
}

/** The wells reaching a point, nearest first, at most `cap` (WellField.reachingWells): fixed arrays, made once. */
export class WellsSeen {
  n = 0
  readonly dist: Float64Array
  readonly pull: Float64Array
  readonly slot: Int32Array
  readonly at: Float64Array
  readonly dir: Float64Array
  constructor(readonly cap: number) {
    this.dist = new Float64Array(cap)
    this.pull = new Float64Array(cap)
    this.slot = new Int32Array(cap)
    this.at = new Float64Array(cap * 3)
    this.dir = new Float64Array(cap * 3)
  }
  /** Entry `from` copied over entry `to`. */
  move(from: number, to: number): void {
    this.dist[to] = this.dist[from]
    this.pull[to] = this.pull[from]
    this.slot[to] = this.slot[from]
    for (let c = 0; c < 3; c++) { this.at[3 * to + c] = this.at[3 * from + c]; this.dir[3 * to + c] = this.dir[3 * from + c] }
  }
}
