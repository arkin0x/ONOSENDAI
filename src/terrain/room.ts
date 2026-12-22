/**
 * room.ts - where in one long buffer each piece lies (scene/FarCopies.tsx): a piece let go leaves a gap, and the next
 * one goes into the smallest gap it fits, so the buffer is seldom written anew (a whole one is some 45,000 rectangles).
 */
export interface Gap { start: number; count: number }

export class Room {
  /** Written up to here. */
  used = 0
  /** The gaps before that, in order, none touching another or the end. */
  gaps: Gap[] = []

  /** How much of what is written is gaps. */
  get dead(): number {
    let n = 0
    for (const g of this.gaps) n += g.count
    return n
  }

  copy(): Room {
    const r = new Room()
    r.used = this.used
    r.gaps = this.gaps.map((g) => ({ ...g }))
    return r
  }

  /** Whether a piece this long goes in without passing `end`. */
  fits(count: number, end: number): boolean {
    return this.used + count <= end || this.gaps.some((g) => g.count >= count)
  }

  /** Where a piece this long goes. */
  take(count: number): number {
    let best = -1
    this.gaps.forEach((g, i) => { if (g.count >= count && (best < 0 || g.count < this.gaps[best].count)) best = i })
    if (best < 0) { const at = this.used; this.used += count; return at }
    const g = this.gaps[best], at = g.start
    if (g.count === count) this.gaps.splice(best, 1)
    else { g.start += count; g.count -= count }
    return at
  }

  /** A piece let go. */
  give(start: number, count: number): void {
    if (count <= 0) return
    let i = 0
    while (i < this.gaps.length && this.gaps[i].start < start) i++
    this.gaps.splice(i, 0, { start, count })
    for (const j of [i, i - 1]) {
      const a = this.gaps[j], b = this.gaps[j + 1]
      if (a && b && a.start + a.count === b.start) { a.count += b.count; this.gaps.splice(j + 1, 1) }
    }
    const last = this.gaps[this.gaps.length - 1]
    if (last && last.start + last.count === this.used) { this.used = last.start; this.gaps.pop() }
  }

  /** Written anew, end to end, this much. */
  reset(used = 0): void { this.used = used; this.gaps = [] }
}
