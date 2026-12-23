/**
 * strum.ts: a finger, or the mouse held down, on the Voidsiren's own tines as it is played.
 *
 * | | What sounds |
 * |---|---|
 * | pressed on a tine | the one nearest, over its whole length; a sharp only where there is a sharp |
 * | drawn across them | each one as it is crossed, in order, at whatever height; every one on the way from one place to the next, however far apart the two are |
 * | drawn back | each again |
 * | resting | nothing more |
 *
 * Each finger is on its own. A sweep may begin beside the tines, or end there.
 */

/** One tine as it is seen: from under the bridge to its point, px. */
export interface TineLine { sharp: boolean; x0: number; y0: number; x1: number; y1: number }
export interface Point { x: number; y: number }
/** A note of a sweep: the tine, and how far along the way it was crossed (0 to 1). */
export interface Crossed { index: number; at: number }

/** The room beside the outer tines, and over and under them, px. */
const ROOM = 14, PAST = 18
/** How far a finger goes past the border of two tines before it is on the other one, in tines: resting on it is one note. */
const LEAN = 0.18

const xAt = (t: TineLine, y: number): number => t.x0 + ((t.x1 - t.x0) * (y - t.y0)) / (t.y1 - t.y0)

/** Where a point is among the tines, counted in tines: 0 on the first, 18 on the last, past -0.5 and 18.5 beside them. */
export function along(lines: readonly TineLine[], p: Point): number {
  const last = lines.length - 1, first = xAt(lines[0], p.y), end = xAt(lines[last], p.y)
  if (p.x <= first) return (p.x - first) / (2 * ROOM)
  if (p.x >= end) return last + (p.x - end) / (2 * ROOM)
  let i = 0
  while (i < last - 1 && xAt(lines[i + 1], p.y) < p.x) i++
  const a = xAt(lines[i], p.y)
  return i + (p.x - a) / (xAt(lines[i + 1], p.y) - a)
}

/** Whether tine `i` can be crossed at height `y`: a sharp's place goes on to its neighbours' points, so a sweep down there misses none. */
function reaches(lines: readonly TineLine[], i: number, y: number): boolean {
  const foot = lines[i].sharp ? Math.max(lines[i - 1].y1, lines[i + 1].y1) : lines[i].y1
  return y >= lines[i].y0 - PAST && y <= foot + PAST
}

/** The tine a press is on, or -1. */
export function tineUnder(lines: readonly TineLine[], p: Point): number {
  const u = along(lines, p)
  if (u < -0.5 || u > lines.length - 0.5) return -1
  let best = -1, off = Infinity
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i], d = Math.abs(xAt(t, p.y) - p.x)
    if (d < off && p.y >= t.y0 - PAST && p.y <= t.y1 + (t.sharp ? 4 : PAST)) { off = d; best = i }
  }
  return best
}

interface Finger { u: number; y: number; on: number; low: number; high: number }

/** The fingers on the tines now. `lines` are asked for as each goes down. */
export class Strum {
  private fingers = new Map<number, Finger>()

  /** A finger down: the tine it plays, or -1. */
  down(id: number, lines: readonly TineLine[], p: Point): number {
    const hit = tineUnder(lines, p), u = along(lines, p)
    // Between two tines, or under a sharp's point, it is on the one it played till it is drawn away.
    const on = hit >= 0 ? hit : Math.max(-1, Math.min(lines.length, Math.round(u)))
    this.fingers.set(id, { u, y: p.y, on, low: Math.min(on - 0.5, u) - LEAN, high: Math.max(on + 0.5, u) + LEAN })
    return hit
  }

  /** It moved: every tine crossed on the way, in order. */
  move(id: number, lines: readonly TineLine[], p: Point): Crossed[] {
    const f = this.fingers.get(id)
    if (!f) return []
    const u = along(lines, p), from = f.u, y0 = f.y, out: Crossed[] = []
    f.u = u; f.y = p.y
    if (u >= f.low && u <= f.high) return out
    const step = u > f.high ? 1 : -1, to = Math.max(-1, Math.min(lines.length, Math.round(u)))
    for (let i = f.on + step; step > 0 ? i <= to : i >= to; i += step) {
      f.on = i
      if (i < 0 || i >= lines.length) continue
      const at = u === from ? 1 : Math.max(0, Math.min(1, (i - step * 0.5 - from) / (u - from)))
      if (reaches(lines, i, y0 + (p.y - y0) * at)) out.push({ index: i, at })
    }
    f.low = f.on - 0.5 - LEAN; f.high = f.on + 0.5 + LEAN
    return out
  }

  up(id: number): void { this.fingers.delete(id) }
  has(id: number): boolean { return this.fingers.has(id) }
}
