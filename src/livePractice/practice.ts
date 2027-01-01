/**
 * practice.ts - the whole practice without a picture: two people half a loop
 * apart, so one is on foot while the other flies, each with a chain, live
 * messages and a network of their own, and a LiveViewer that is told what
 * arrives. The page draws it; the tests run it.
 *
 * TODAY and NEW are both kept going all the time, from the same course, the
 * same clock and the same network, so the button only changes what is shown.
 */

import { readLive } from '../lib/live/message'
import { LiveViewer, type ChainStand } from '../lib/live/viewer'
import type { LiveOut } from '../lib/live/writer'
import type { ShipState } from '../lib/live/message'
import { LOOP_MS, stageClear, type CoursePlace } from './course'
import { PracticePerson } from './feeds'
import { PracticeLink, type Quality } from './link'

/** A chain event as TODAY draws it, and, since the ship is drawn on both sides, whether they were in it then. */
export interface TodayStand extends ChainStand { ship: ShipState | null }

type Sent = { live: LiveOut } | { chain: TodayStand }

const FRAME_MS = 1_000 / 60
/** Unix ms at the practice's start, by each person's own clock: neither agrees with yours, as nobody's does. */
const EPOCHS = [1_798_000_000_000, 1_798_000_041_300]
/** The first one is just setting off, the second is flying. */
const PHASES = [LOOP_MS - 12_000, LOOP_MS / 2 - 12_000]
/** The practice has been going this long when it is first seen. */
const WARM_MS = 14_000

export class Practised {
  readonly person: PracticePerson
  readonly viewer: LiveViewer
  readonly link: PracticeLink<Sent>
  today: TodayStand
  /** Counts up with each chain event that arrives. */
  todays = 0
  bytes = 0

  constructor(n: number, seed: number, knows: (item: string) => boolean) {
    this.link = new PracticeLink<Sent>(seed)
    let at = 0
    this.tick = (ms) => { at = ms }
    this.person = new PracticePerson({
      phase: PHASES[n],
      epoch: EPOCHS[n],
      onLive: (live) => { this.bytes += live.text.length; this.link.send(at, { live }) },
      // A relay keeps chain events: one can be late, never lost.
      onChain: (e) => this.link.send(at, { chain: { ...e, ship: this.person.now(at).ship } }, true),
    })
    this.today = { ...this.person.first(), ship: this.person.now(0).ship }
    this.viewer = new LiveViewer(this.today, { clear: stageClear, knows })
  }

  private readonly tick: (ms: number) => void

  frame(ms: number): void {
    this.tick(ms)
    this.person.frame(ms)
  }

  arrive(ms: number): void {
    this.link.deliver(ms, (what, at) => {
      if ('live' in what) {
        const msg = readLive(what.live.text)
        if (msg) this.viewer.live(msg, what.live.room, at)
        return
      }
      this.viewer.chain(what.chain, at)
      if (what.chain.at >= this.today.at) { this.today = what.chain; this.todays++ }
    })
  }
}

export class Practice {
  readonly people: readonly Practised[]
  private ms = 0
  private made = 0

  constructor(opts: { seed?: number; quality?: Quality; knows?: (item: string) => boolean; warm?: boolean } = {}) {
    const seed = opts.seed ?? 7
    this.people = PHASES.map((_, n) => new Practised(n, seed * 31 + n, opts.knows ?? (() => true)))
    if (opts.quality) this.setQuality(opts.quality)
    if (opts.warm !== false) for (let t = 0; t < WARM_MS; t += FRAME_MS) this.step(FRAME_MS)
  }

  get time(): number { return this.ms }

  setQuality(q: Quality): void { for (const p of this.people) p.link.quality = q }

  /** `dt` ms on: the people move at 60 frames a second whatever yours are, what has arrived is taken, and each viewer draws its frame. */
  step(dt: number): void {
    this.ms += dt
    while (this.made + FRAME_MS <= this.ms) {
      this.made += FRAME_MS
      for (const p of this.people) p.frame(this.made)
    }
    for (const p of this.people) { p.arrive(this.ms); p.viewer.at(this.ms) }
  }

  /** What each is doing in what NEW shows now. */
  doing(n: number): CoursePlace {
    const p = this.people[n], behind = p.viewer.playing.delay + 90
    return p.person.now(this.ms - behind)
  }
}
