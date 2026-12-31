/**
 * viewer.ts - somebody else, as you see them: their chain and their live
 * messages in, one drawn body out, every frame.
 *
 * The chain is the truth and live state is a picture. A live message never
 * makes anybody appear, and is used only within LEASH of where their chain
 * puts them, in the same plane. This class says so of every message it is
 * handed; the relay's, the seal's and the signature's checks come before it.
 *
 * What is drawn comes from one of three places at a time:
 *
 *  - LIVE    their own path, a fixed delay behind (playhead.ts, track.ts)
 *  - HELD    live has ended: their last live place, until the chain catches up
 *  - CHAIN   the glide between movement actions everybody has today
 *
 * and changing from one to another is never seen as a jump: the difference is
 * shrunk away while the new one plays, or, when they are far apart or a wall
 * is between them, the body fades out where it was and in where it is. A
 * respawn, a hyperjump and the like are real jumps and look like one.
 *
 * Places are gibsons, never render cells, counted from `drawn.origin`. A
 * place is where the feet are, and a gibson's middle is a half past its
 * corner. No store, no scene and no clock in here: `now` is always handed in.
 */

import { AvatarLerp, glideMsFor, stepOf, walkStepsBetween } from '../avatarLerp'
import type { Position } from '../space'
import { ABOARD, IN_AIR, ON_FOOT, samePosition, type LiveMessage, type ShipState } from './message'
import { Playhead } from './playhead'
import { AWAY_MS, BOARD_MS, FADE_IN_MS, FADE_OUT_MS, GAP_MS, GHOST_GIBSONS, GHOST_MS, GROW_MS, HOLD_MS, HOP_GLIDE_MAX, HOP_GLIDE_MS, ITEM_DOWN_MS, ITEM_UP_MS, LEASH, PASS_MS, PER_GIBSON, SILENT_GAPS, SLIDE_MAX, SLIDE_MAX_MS, SLIDE_MIN_MS, SLIDE_SPEED, SPEED_MAX, SPEED_MAX_AIR, STALE_MS, TURN_BLEND_MS } from './tuning'
import { BREAK, CUT, FLOW, HOP, LiveTrack, newMoment, type ClearHere, type Moment, type Taken } from './track'
import { apart, clamp, copyQuat, facing, slerp, smooth, turnBetween, turned, type Quat, type Vec3 } from './turn'
import type { ClearLine } from './writer'

/** A movement action of theirs, as the chain has it. */
export interface ChainStand {
  position: Position
  /** When it was signed, Unix seconds. */
  at: number
  /** The action (lib/events.ts ActionType). */
  kind: string
  plane: 0 | 1
}

export type Source = 'chain' | 'live' | 'held'

/** What to draw. One object for as long as the viewer lives, filled in place. */
export interface Drawn {
  origin: Position
  x: number
  y: number
  z: number
  /** The turn that takes the body's front, +Z, and top, +Y, to where they point, in Cyberspace axes. */
  turn: Quat
  /**
   * Their up, unit, in Cyberspace axes: what their feet stand away from, the way their body is lifted onto its feet
   * (scene/live/livePlace.ts). +Y, but live on a Mossweave wall or ceiling or a gravity well's surface.
   */
  up: Vec3
  mode: number
  /** What the hand holds and how much of it is up: it drops away and the next comes up. */
  item: string
  itemSize: number
  /** The ship they are in or getting out of, and its size and the body's own, 0 to 1: one grows as the other shrinks. */
  ship: ShipState | null
  shipSize: number
  size: number
  opacity: number
  /** 1 where the height is the live feet's, 0 where it is the chain's gibson, between the two as one becomes the other. */
  live: number
  source: Source
  /** This frame is not a step on from the last: they were put somewhere else, unseen. */
  cut: boolean
  /** A blend is under way. */
  blending: boolean
}

export interface ViewerOptions {
  /** Whether your own walls are clear between two places. */
  clear?: ClearLine
  /** Whether you know how to draw an item: one you do not is an empty hand. */
  knows?: (item: string) => boolean
  /** The way they are drawn facing already, when they are. */
  turn?: Quat
}

/** Moves that are never drawn as travel. */
const JUMPS: ReadonlySet<string> = new Set(['spawn', 'hyperjump', 'enter-hyperspace'])
/** Farther from the origin than this, a new one is taken, so a place keeps its sixteenths. */
const ORIGIN_REACH = 2 ** 24
/** Two draws nearer than this are the same place. */
const NOTHING = 0.02
/** And two turns nearer than this, degrees, the same turn. */
const NOTHING_TURNED = 2
const NO_TURN: Quat = [0, 0, 0, 1]

export class LiveViewer {
  readonly drawn: Drawn
  private readonly track: LiveTrack
  private readonly head = new Playhead()
  private readonly clear: ClearHere
  private readonly knows: (item: string) => boolean
  private readonly moment: Moment = newMoment()
  private readonly beforeTurn: Quat = [0, 0, 0, 1]
  private readonly raw = { x: 0, y: 0, z: 0, turn: [0, 0, 0, 1] as Quat, up: [0, 1, 0] as Vec3 }
  private readonly goneUp: Vec3 = [0, 1, 0]
  /** The up drawn when a slide began: blended onto the source's over the slide, as the place is. */
  private readonly slideUp: Vec3 = [0, 1, 0]

  // The chain.
  private stand: ChainStand
  /** Where the chain puts their feet, gibsons from the origin. */
  private readonly feet: Vec3 = [0.5, 0, 0.5]
  private readonly glide = new AvatarLerp()
  private readonly glided: Vec3 = [0, 0, 0]
  private readonly chainTurn: Quat = [0, 0, 0, 1]
  private chainStep: number | null = null

  // Live.
  private source: Source = 'chain'
  /** When something that could be used was last heard. */
  private heardAt = 0
  /** Since then only messages of moments already drawn have come: from when, and the last one's moment. */
  private staleAt = Number.NaN
  private staleT = 0
  private promised = 0
  private passingSince = Number.NEGATIVE_INFINITY
  private failed = false
  private strayedAt: number | null = null
  private ghost = false
  /** Live says they jumped away; the chain has not said so yet. */
  private jumping = false
  /** The chain says they jumped, not far: live should show it by then. */
  private jumpBy = Infinity
  private heldAt = 0
  private heldTime = 0
  private lastAt = Number.NaN

  // The blends: a shrinking offset, a turn, a fade, a growth.
  private slideAt = 0
  private slideMs = 0
  private readonly slide: Vec3 = [0, 0, 0]
  private feetFrom = 0
  private turnAt = Number.NEGATIVE_INFINITY
  /** What is left of the turn between what was drawn and what the source says: it shrinks away while the source goes on turning. */
  private readonly turnOff: Quat = [0, 0, 0, 1]
  private readonly turnLeft: Quat = [0, 0, 0, 1]
  private fadeAt = 0
  private fade: 'none' | 'out' | 'in' = 'none'
  private fadeFrom = 1
  private readonly gone: Vec3 = [0, 0, 0]
  private readonly goneTurn: Quat = [0, 0, 0, 1]
  private grownAt = Number.NEGATIVE_INFINITY
  /** They jumped since the last frame: the next is the first of the new place. */
  private jumped = false
  private aboard = 0
  private itemUp = 1

  constructor(stand: ChainStand, opts: ViewerOptions = {}) {
    const ask = opts.clear
    this.clear = ask ? (ax, ay, az, bx, by, bz) => ask(this.drawn.origin, ax, ay, az, bx, by, bz) : () => true
    this.knows = opts.knows ?? (() => true)
    this.track = new LiveTrack(this.clear)
    this.stand = stand
    this.drawn = { origin: stand.position, x: 0.5, y: 0, z: 0.5, turn: [0, 0, 0, 1], up: [0, 1, 0], mode: ON_FOOT, item: '', itemSize: 1, ship: null, shipSize: 0, size: 1, opacity: 1, live: 0, source: 'chain', cut: false, blending: false }
    if (opts.turn) { copyQuat(opts.turn, this.chainTurn); copyQuat(opts.turn, this.drawn.turn) }
    this.track.addChain({ t: stand.at * 1_000, x: 0.5, y: 0, z: 0.5, jump: JUMPS.has(stand.kind) })
  }

  /** How it is playing: for the preview and for tests. */
  get playing(): { time: number; speed: number; delay: number } { return { time: this.head.time, speed: this.head.speed, delay: this.head.delay } }

  // ---------- What is heard ----------

  /** A movement action of theirs came. One older than the last is only a place they passed. */
  chain(next: ChainStand, now: number): void {
    const was = this.stand
    const jumps = JUMPS.has(next.kind) || next.plane !== was.plane
    if (next.at < was.at) { this.passed(next, jumps); return }
    this.stand = next
    const far = Math.max(...(['x', 'y', 'z'] as const).map((k) => Math.abs(Number(next.position[k] - this.drawn.origin[k]))))
    if (far > ORIGIN_REACH) this.rebase(next.position)
    const ox = this.feet[0], oy = this.feet[1], oz = this.feet[2]
    this.toFeet(next.position, this.feet)
    this.passed(next, jumps)
    this.strayedAt = null
    this.ghost = false
    this.jumping = false
    const dx = this.feet[0] - ox, dy = this.feet[1] - oy, dz = this.feet[2] - oz
    const went = Math.hypot(dx, dy, dz)
    if (went > 0 && !jumps) facing([dx, dy, dz], [0, 1, 0], this.chainTurn, this.chainTurn)

    const px = next.position.x - was.position.x, py = next.position.y - was.position.y, pz = next.position.z - was.position.z
    const steps = walkStepsBetween(px, py, pz, this.chainStep ?? undefined)
    if (went > 0) this.chainStep = stepOf(px, py, pz)

    // A real jump they can only have made by leaving the live path too: at once, unless live is about to show it.
    const leashed = this.source === 'live' && next.plane === was.plane && this.near(this.drawn.x, this.drawn.y, this.drawn.z)
    if (jumps && !leashed) { this.track.clearAll(); this.glide.clear(); this.source = 'chain'; this.failed = false; this.passingSince = Number.NEGATIVE_INFINITY; this.jumpTo(); return }
    if (this.source === 'live') {
      this.glide.clear()
      // The message that shows it covers up to a gap more, and may be late.
      if (jumps) this.jumpBy = now + this.head.delay + GAP_MS
      // It moves the leash, not the picture; the picture only when the leash no longer reaches.
      if (!leashed) this.fail(now)
      return
    }
    if (this.source === 'held') { this.glide.clear(); if (next.at * 1_000 >= this.heldTime - 1_000 || Math.hypot(this.drawn.x - this.feet[0], this.drawn.y - this.feet[1], this.drawn.z - this.feet[2]) <= GHOST_GIBSONS) this.toChain(now, went > 0); return }
    if (went === 0) return
    if (went > HOP_GLIDE_MAX) { this.glide.clear(); this.jumpTo(); return }
    this.glide.move([-dx, -dy, -dz], now, now, glideMsFor((next.at - was.at) * 1_000, steps, next.kind))
    apart(this.drawn.turn, this.chainTurn, this.turnOff)
    this.turnAt = now
  }

  /** A live message came; `base` is the corner of its room. */
  live(msg: LiveMessage, base: Position, now: number): Taken | 'refused' {
    // Another plane than the chain's: nothing is drawn of it until the chain says the same.
    if (msg.p !== this.stand.plane) return 'refused'
    const o = this.drawn.origin
    const ox = Number(base.x - o.x), oy = Number(base.y - o.y), oz = Number(base.z - o.z)
    const within = msg.m.every((p) => this.near(ox + p[1] / PER_GIBSON, oy + p[2] / PER_GIBSON, oz + p[3] / PER_GIBSON))
    // A jump heard before the chain says it: they stay as they are until it does.
    if (!within && (msg.j || this.jumping)) { this.jumping = true; return 'refused' }
    if (!within || tooFast(msg)) { this.fail(now); return 'refused' }
    if (this.failed) { this.failed = false; this.passingSince = now }
    const time = this.head.time
    const back = this.setBack(msg, now)
    const first = this.track.empty || this.over(now) || back
    if (first) { this.track.clearAll(); this.staleAt = Number.NaN }
    // What was measured by the old clock says nothing of the new one.
    if (back) this.head.forget()
    // Live had ended, and no frame has passed since to say so.
    if (first && this.source === 'live') this.hold(now)
    const drawing = this.source === 'live' && !first
    const before = drawing && this.track.at(time, this.moment)
    const bx = this.moment.x, by = this.moment.y, bz = this.moment.z
    copyQuat(this.moment.turn, this.beforeTurn)
    const taken = this.track.add(msg, ox, oy, oz, drawing ? time : Number.NEGATIVE_INFINITY)
    if (taken === 'repeat') return taken
    this.head.heard(now, msg.t + msg.g, msg.g, msg.w)
    if (taken === 'used') { this.heardAt = now; this.staleAt = Number.NaN } else {
      if (Number.isNaN(this.staleAt)) this.staleAt = now
      this.staleT = msg.t
    }
    if (this.track.end <= msg.t + msg.g) this.promised = msg.w
    if (first) this.head.snap(now)
    if (this.ghost && this.atChain(msg, ox, oy, oz)) this.ghost = false
    if (taken !== 'used') return taken
    // They set off while their rest was being played, and it was heard late: nothing of it has been drawn.
    if (drawing && msg.g > 0 && this.track.end === msg.t + msg.g) this.head.rewind(this.track.setsOff)
    // It changed what is being drawn this moment (a gap filled in after all): that is joined, never jumped.
    if (before && this.track.at(this.head.time, this.moment) && (Math.hypot(this.moment.x - bx, this.moment.y - by, this.moment.z - bz) > NOTHING || turnBetween(this.moment.turn, this.beforeTurn) > NOTHING_TURNED)) this.join(now)
    return taken
  }

  // ---------- What is drawn ----------

  /** One frame. `now` is any steady clock, ms, the one `chain` and `live` were told by. */
  at(now: number): Drawn {
    const d = this.drawn
    const dt = Number.isNaN(this.lastAt) ? 0 : now - this.lastAt
    const away = dt > AWAY_MS
    this.lastAt = now
    d.cut = false
    if (away) this.settle()

    if (this.head.started && !this.track.empty) {
      const before = this.head.time
      const horizon = this.track.horizon
      if (away || this.head.lost(now, horizon)) {
        this.head.snap(now, horizon)
        if (this.source === 'live' && !away) this.join(now)
      } else this.head.step(now, horizon)
      const time = this.head.time
      const join = this.source === 'live' && !away ? this.track.joinBetween(before, time) : FLOW
      this.follow(now, time)
      if (away) this.settle()
      if (join !== FLOW && this.source === 'live') {
        if (join !== BREAK) this.jumpBy = Infinity
        if (join === CUT) this.jumpTo()
        else if (join === BREAK) this.join(now)
        else if (join === HOP) this.hop(now)
      }
    } else if (this.source === 'held') this.follow(now, this.head.time)

    this.read(now)
    this.blend(now, away)
    this.body(dt, away)
    d.source = this.source
    return d
  }

  /** Live, held or the chain: what `now` calls for. */
  private follow(now: number, time: number): void {
    const known = !this.track.empty && time >= this.track.start
    if (this.source === 'live') {
      if (this.over(now)) { this.hold(now); return }
      if (now > this.jumpBy) {
        this.jumpBy = Infinity
        // Live never showed the jump (its message was lost): the chain does.
        if (Math.hypot(this.drawn.x - this.feet[0], this.drawn.y - this.feet[1], this.drawn.z - this.feet[2]) > GHOST_GIBSONS) { this.track.clearAll(); this.source = 'chain'; this.jumpTo(); return }
      }
      if (!this.track.at(time, this.moment)) return
      const far = Math.hypot(this.moment.x - this.feet[0], this.moment.y - this.feet[1], this.moment.z - this.feet[2])
      if (far <= GHOST_GIBSONS) this.strayedAt = null
      else this.strayedAt ??= now
      if (this.strayedAt !== null && now - this.strayedAt > GHOST_MS) { this.ghost = true; this.toChain(now) }
      return
    }
    if (known && !this.over(now) && !this.failed && !this.ghost && now - this.passingSince >= PASS_MS) {
      this.source = 'live'
      this.strayedAt = null
      this.join(now)
      return
    }
    if (this.source === 'held' && now - this.heldAt > HOLD_MS) this.toChain(now)
  }

  private hold(now: number): void {
    this.source = 'held'
    this.heldAt = now
    this.heldTime = this.head.time
  }

  /** Live has ended: nothing came for long enough. */
  private over(now: number): boolean {
    if (this.track.empty) return true
    return now - this.heardAt > SILENT_GAPS * this.promised
  }

  /** Their clock was put back: for STALE_MS all that comes, one after the other, is of moments already drawn. Waited for, they would stand still for as long as the clock had been fast. */
  private setBack(msg: LiveMessage, now: number): boolean {
    return now - this.staleAt >= STALE_MS && msg.t > this.staleT && msg.t + msg.g <= this.track.end
  }

  /** A check failed: the chain, and live again only after it has passed every one for PASS_MS. */
  private fail(now: number): void {
    this.failed = true
    this.track.clearAll()
    if (this.source !== 'chain') this.toChain(now)
  }

  /** `moved`: it is a movement action that ends it, and they face the way it went; else they keep the way they face. */
  private toChain(now: number, moved = false): void {
    this.source = 'chain'
    this.glide.clear()
    if (!moved) copyQuat(this.drawn.turn, this.chainTurn)
    this.join(now)
  }

  /** The place and turn of the source on show, before any blend. */
  private read(now: number): void {
    const r = this.raw
    if (this.source === 'chain') {
      const g = this.glide.offset(now, this.glided)
      r.x = this.feet[0] + g[0]; r.y = this.feet[1] + g[1]; r.z = this.feet[2] + g[2]
      copyQuat(this.chainTurn, r.turn)
      r.up[0] = 0; r.up[1] = 1; r.up[2] = 0
      this.moment.mode = ON_FOOT
      this.moment.item = ''
      this.moment.ship = null
      return
    }
    const m = this.moment
    this.track.at(this.head.time, m)
    r.x = m.x; r.y = m.y; r.z = m.z
    copyQuat(m.turn, r.turn)
    r.up[0] = m.up[0]; r.up[1] = m.up[1]; r.up[2] = m.up[2]
  }

  /** From what is drawn onto what the source says now: slid together when near and clear, faded when not. */
  private join(now: number, hop = false): void {
    if (this.fade === 'out') return
    const d = this.drawn, r = this.raw
    this.read(now)
    const dx = d.x - r.x, dy = d.y - r.y, dz = d.z - r.z
    const far = Math.hypot(dx, dy, dz)
    apart(d.turn, r.turn, this.turnOff)
    this.turnAt = now
    this.feetFrom = d.live
    if (far > (hop ? HOP_GLIDE_MAX : SLIDE_MAX) || !this.clear(d.x, d.y, d.z, r.x, r.y, r.z)) { this.crossfade(now); return }
    this.slide[0] = dx; this.slide[1] = dy; this.slide[2] = dz
    this.slideUp[0] = d.up[0]; this.slideUp[1] = d.up[1]; this.slideUp[2] = d.up[2]
    this.slideAt = now
    this.slideMs = hop ? HOP_GLIDE_MS : clamp((far / SLIDE_SPEED) * 1_000, SLIDE_MIN_MS, SLIDE_MAX_MS)
  }

  private crossfade(now: number): void {
    if (this.fade === 'out') return
    const d = this.drawn
    this.gone[0] = d.x; this.gone[1] = d.y; this.gone[2] = d.z
    copyQuat(d.turn, this.goneTurn)
    this.goneUp[0] = d.up[0]; this.goneUp[1] = d.up[1]; this.goneUp[2] = d.up[2]
    this.fade = 'out'
    this.fadeAt = now
    this.fadeFrom = d.opacity
    this.slideMs = 0
  }

  /** A short hop glides as it does today; a long one is a jump. */
  private hop(now: number): void {
    this.read(now)
    if (Math.hypot(this.drawn.x - this.raw.x, this.drawn.y - this.raw.y, this.drawn.z - this.raw.z) > HOP_GLIDE_MAX) this.jumpTo()
    else this.join(now, true)
  }

  /** A real jump: gone from the old place at once, and grown from a point at the new one. */
  private jumpTo(): void {
    this.settle()
    this.jumped = true
  }

  /** Every blend done with. */
  private settle(): void {
    this.slideMs = 0
    this.turnAt = Number.NEGATIVE_INFINITY
    this.fade = 'none'
    this.grownAt = Number.NEGATIVE_INFINITY
  }

  private blend(now: number, away: boolean): void {
    const d = this.drawn, r = this.raw
    const lx = d.x, ly = d.y, lz = d.z, was = d.live
    const live = this.source === 'chain' ? 0 : 1
    const jumped = away || this.jumped
    if (this.jumped) this.grownAt = now
    this.jumped = false
    d.cut = jumped
    let x = r.x, y = r.y, z = r.z
    d.live = live
    if (this.slideMs > 0) {
      const t = (now - this.slideAt) / this.slideMs
      if (t >= 1) this.slideMs = 0
      else {
        const k = smooth(t)
        x += this.slide[0] * (1 - k); y += this.slide[1] * (1 - k); z += this.slide[2] * (1 - k)
        d.live = this.feetFrom + (live - this.feetFrom) * k
      }
    }
    const turning = (now - this.turnAt) / TURN_BLEND_MS
    if (turning < 1) turned(slerp(this.turnOff, NO_TURN, smooth(turning), this.turnLeft), r.turn, d.turn)
    else copyQuat(r.turn, d.turn)
    d.up[0] = r.up[0]; d.up[1] = r.up[1]; d.up[2] = r.up[2]
    if (this.slideMs > 0) {
      const k = smooth((now - this.slideAt) / this.slideMs), u = this.slideUp
      const x = u[0] + (d.up[0] - u[0]) * k, y = u[1] + (d.up[1] - u[1]) * k, z = u[2] + (d.up[2] - u[2]) * k, n = Math.hypot(x, y, z)
      if (n > 1e-6) { d.up[0] = x / n; d.up[1] = y / n; d.up[2] = z / n }
    }

    // Drawn off anybody's true path, by a blend or by the chain's own glide: never through a wall.
    if (!jumped && this.fade !== 'out' && (this.slideMs > 0 || this.source === 'chain') && (x !== lx || y !== ly || z !== lz) && !this.clear(lx, ly, lz, x, y, z)) { this.feetFrom = was; this.crossfade(now) }

    let opacity = 1
    if (this.fade === 'out') {
      const t = (now - this.fadeAt) / FADE_OUT_MS
      if (t < 1) {
        x = this.gone[0]; y = this.gone[1]; z = this.gone[2]
        copyQuat(this.goneTurn, d.turn)
        d.up[0] = this.goneUp[0]; d.up[1] = this.goneUp[1]; d.up[2] = this.goneUp[2]
        d.live = this.feetFrom
        opacity = this.fadeFrom * (1 - t)
      } else {
        this.fade = 'in'
        this.fadeAt = now
        this.slideMs = 0
        this.turnAt = Number.NEGATIVE_INFINITY
        x = r.x; y = r.y; z = r.z
        copyQuat(r.turn, d.turn)
        d.live = live
        d.cut = true
        opacity = 0
      }
    } else if (this.fade === 'in') {
      const t = (now - this.fadeAt) / FADE_IN_MS
      if (t >= 1) this.fade = 'none'
      else opacity = t
    }
    d.opacity = opacity
    d.x = x; d.y = y; d.z = z
    d.blending = this.slideMs > 0 || this.fade !== 'none' || turning < 1
  }

  /** What they are in and what they hold, eased whatever the source. */
  private body(dt: number, away: boolean): void {
    const d = this.drawn, m = this.moment
    d.mode = m.mode
    const wants = m.mode === ABOARD ? 1 : 0
    if (m.ship) d.ship = m.ship
    if (d.cut || away) this.aboard = wants
    else this.aboard = clamp(this.aboard + (wants ? dt : -dt) / BOARD_MS, 0, 1)
    if (this.aboard === 0) d.ship = null
    const grown = clamp((this.lastAt - this.grownAt) / GROW_MS, 0, 1)
    // From a point, and settling: a body lands, it does not stop dead.
    const size = 1 - (1 - grown) * (1 - grown)
    d.shipSize = smooth(this.aboard) * size
    d.size = (1 - smooth(this.aboard)) * size

    const item = this.knows(m.item) ? m.item : ''
    if (d.cut || away) { d.item = item; this.itemUp = 1 }
    else if (d.item !== item) {
      this.itemUp -= dt / ITEM_DOWN_MS
      if (this.itemUp <= 0 || d.item === '') { d.item = item; this.itemUp = 0 }
    } else this.itemUp = Math.min(1, this.itemUp + dt / ITEM_UP_MS)
    d.itemSize = smooth(clamp(this.itemUp, 0, 1))
  }

  // ---------- Places ----------

  private near(x: number, y: number, z: number): boolean {
    return Math.hypot(x - this.feet[0], y - this.feet[1], z - this.feet[2]) <= LEASH
  }

  /** Whether a message ends where the chain puts them. */
  private atChain(msg: LiveMessage, ox: number, oy: number, oz: number): boolean {
    const p = msg.m[msg.m.length - 1]
    return Math.hypot(ox + p[1] / PER_GIBSON - this.feet[0], oy + p[2] / PER_GIBSON - this.feet[1], oz + p[3] / PER_GIBSON - this.feet[2]) <= GHOST_GIBSONS
  }

  private toFeet(p: Position, out: Vec3): Vec3 {
    const o = this.drawn.origin
    out[0] = Number(p.x - o.x) + 0.5; out[1] = Number(p.y - o.y); out[2] = Number(p.z - o.z) + 0.5
    return out
  }

  private passed(c: ChainStand, jump: boolean): void {
    const [x, y, z] = this.toFeet(c.position, [0, 0, 0])
    this.track.addChain({ t: c.at * 1_000, x, y, z, jump })
  }

  private rebase(to: Position): void {
    const o = this.drawn.origin
    if (samePosition(o, to)) return
    const dx = Number(o.x - to.x), dy = Number(o.y - to.y), dz = Number(o.z - to.z)
    this.drawn.origin = to
    for (const p of [this.drawn, this.moment]) { p.x += dx; p.y += dy; p.z += dz }
    for (const v of [this.feet, this.gone]) { v[0] += dx; v[1] += dy; v[2] += dz }
    this.track.shift(dx, dy, dz)
  }
}

/** Whether a message says they went faster than anybody goes. How they went is the earlier point's: a landing is the end of a fall. */
function tooFast(msg: LiveMessage): boolean {
  for (let i = 1; i < msg.m.length; i++) {
    const a = msg.m[i - 1], b = msg.m[i]
    const far = Math.hypot(b[1] - a[1], b[2] - a[2], b[3] - a[3]) / PER_GIBSON
    // A sixteenth either way is only rounding.
    if (far - 0.2 > ((a[4] === IN_AIR ? SPEED_MAX_AIR : SPEED_MAX) * (b[0] - a[0])) / 1_000) return true
  }
  return false
}
