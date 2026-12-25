/**
 * link.ts - the pretend network between the practice people and you: each
 * thing sent takes a while, and on a bad one some are lost and some arrive
 * after what was sent later. A fixed seed, so every run is the same run.
 * Nothing leaves the page: it is a list and a clock.
 */

export type Quality = 'good' | 'bad'

interface Net { from: number; to: number; lost: number; swapped: number }
const NETS: Readonly<Record<Quality, Net>> = {
  good: { from: 60, to: 120, lost: 0, swapped: 0 },
  bad: { from: 80, to: 900, lost: 1 / 20, swapped: 1 / 10 },
}
/** One sent out of turn is held this much longer than the next one's gap, ms: it arrives behind it. */
const SWAP_MS = 1_050

/** A small repeatable random (mulberry32), 0 to 1. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}

export class PracticeLink<T> {
  quality: Quality = 'good'
  sent = 0
  lost = 0
  private readonly random: () => number
  private readonly due: Array<{ at: number; n: number; what: T }> = []

  constructor(seed: number) { this.random = seeded(seed) }

  /** `kept`: something a relay stores, which is late like anything else but never lost. */
  send(now: number, what: T, kept = false): void {
    const net = NETS[this.quality]
    // The same three draws whatever happens, so a change of quality changes nothing else.
    const trip = this.random(), lose = this.random(), swap = this.random()
    this.sent++
    if (!kept && lose < net.lost) { this.lost++; return }
    const at = now + net.from + (net.to - net.from) * trip + (!kept && swap < net.swapped ? SWAP_MS : 0)
    this.due.push({ at, n: this.sent, what })
    this.due.sort((a, b) => a.at - b.at || a.n - b.n)
  }

  /** Hand over what has arrived by `now`, in the order it did, each with when. */
  deliver(now: number, take: (what: T, at: number) => void): void {
    while (this.due.length && this.due[0].at <= now) {
      const one = this.due.shift()!
      take(one.what, one.at)
    }
  }
}
