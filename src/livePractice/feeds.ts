/**
 * feeds.ts - a practice person's two voices, both made from the same course:
 *
 *  - their chain, as WALK publishes it today (lib/walkAnchor.ts): a movement
 *    action when they stop, every ANCHOR_EVERY_MS while they move, and early
 *    when the straight line from the last one would cross a wall;
 *  - their live messages, from the real writer.
 *
 * Nothing is signed or published: what they say goes into a PracticeLink.
 */

import type { ChainStand } from '../lib/live/viewer'
import { LiveWriter, type LiveOut } from '../lib/live/writer'
import { IN_AIR } from '../lib/live/message'
import { GAP_MS } from '../lib/live/tuning'
import type { Position } from '../lib/space'
import { ANCHOR_EVERY_MS, anchorPath } from '../lib/walkAnchor'
import { BOXES, CROWD_FROM_MS, CROWD_TO_MS, LOOP_MS, PAUSE_FROM_MS, PAUSE_TO_MS, RESPAWN_MS, STAGE, clearOf, courseAt, stageClear, type CoursePlace } from './course'

/** Still for this long is a stop (store/useWalk.ts WALK_SETTLE_MS, not imported: it brings the whole store). */
const SETTLE_MS = 600

const gibson = (p: CoursePlace): Position => ({ x: STAGE.x + BigInt(Math.floor(p.x)), y: STAGE.y + BigInt(Math.floor(p.y + 1e-3)), z: STAGE.z + BigInt(Math.floor(p.z)) })
const same = (a: Position, b: Position): boolean => a.x === b.x && a.y === b.y && a.z === b.z
const middle = (p: Position): [number, number, number] => [Number(p.x - STAGE.x) + 0.5, Number(p.y - STAGE.y) + 0.1, Number(p.z - STAGE.z) + 0.5]
const clear = (a: Position, b: Position): boolean => clearOf(BOXES, ...middle(a), ...middle(b))

/** Today's chain events. */
export class ChainFeed {
  private last: Position
  private lastAt = 0
  private movedAt = 0
  private readonly trail: Position[] = []
  private readonly publish: (e: ChainStand) => void

  constructor(at: number, p: CoursePlace, publish: (e: ChainStand) => void) {
    this.publish = publish
    this.last = gibson(p)
    this.lastAt = at
  }

  /** One frame of the course at `at`, the sender's ms. */
  frame(at: number, p: CoursePlace, respawned: boolean): void {
    const here = gibson(p)
    if (respawned) { this.trail.length = 0; this.say(at, here, 'spawn'); return }
    // A jump or a fall is one move, made as they land.
    if (p.mode === IN_AIR) return
    const was = this.trail[this.trail.length - 1] ?? this.last
    if (!same(was, here)) {
      if (this.trail.length && !clear(this.last, here)) this.empty(at)
      if (!this.trail.length) this.lastAt = at
      this.trail.push(here)
      this.movedAt = at
    }
    if (this.trail.length && (at - this.movedAt >= SETTLE_MS || at - this.lastAt >= ANCHOR_EVERY_MS)) this.empty(at)
  }

  private empty(at: number): void {
    for (const p of anchorPath(this.last, this.trail, clear, 'y')) this.say(at, p, 'hop')
    this.trail.length = 0
  }

  private say(at: number, position: Position, kind: string): void {
    this.last = position
    this.lastAt = at
    this.movedAt = at
    this.publish({ position, at: Math.floor(at / 1_000), kind, plane: 0 })
  }
}

/** One practice person: the course, `phase` ms into it, told as both voices. */
export class PracticePerson {
  readonly writer: LiveWriter
  readonly chain: ChainFeed
  private readonly phase: number
  private readonly epoch: number
  private lap = -1
  private paused = false

  /** `epoch` is this person's clock, Unix ms, as the practice begins. */
  constructor(opts: { phase: number; epoch: number; onLive: (out: LiveOut) => void; onChain: (e: ChainStand) => void }) {
    this.phase = opts.phase
    this.epoch = opts.epoch
    this.writer = new LiveWriter({ send: opts.onLive, clear: stageClear })
    this.chain = new ChainFeed(opts.epoch, courseAt(opts.phase), opts.onChain)
    this.lap = this.lapAt(0)
  }

  /** Which respawn they are past. */
  private lapAt(ms: number): number { return Math.floor((ms + this.phase + LOOP_MS - RESPAWN_MS) / LOOP_MS) }

  /** What they are really doing, `ms` into the practice. */
  now(ms: number): CoursePlace { return courseAt(ms + this.phase) }

  /** Where they stand as the practice begins, as their chain has it. */
  first(): ChainStand { return { position: gibson(this.now(0)), at: Math.floor(this.epoch / 1_000), kind: 'hop', plane: 0 } }

  frame(ms: number): void {
    const p = this.now(ms), at = this.epoch + ms, inLoop = (ms + this.phase) % LOOP_MS
    const lap = this.lapAt(ms), respawned = lap !== this.lap
    this.lap = lap
    this.chain.frame(at, p, respawned)
    const paused = inLoop >= PAUSE_FROM_MS && inLoop < PAUSE_TO_MS
    if (paused !== this.paused) { this.paused = paused; if (paused) this.writer.stop(); else this.writer.resume() }
    this.writer.setGap(inLoop >= CROWD_FROM_MS && inLoop < CROWD_TO_MS ? 1_300 : GAP_MS)
    this.writer.frame({ t: at, origin: STAGE, x: p.x, y: p.y, z: p.z, mode: p.mode, plane: 0, look: p.look, up: [0, 1, 0], item: p.item, ship: p.ship, jump: respawned ? 2 : 0 })
  }
}
