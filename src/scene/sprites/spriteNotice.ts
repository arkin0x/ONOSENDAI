/**
 * spriteNotice.ts - which of the sprites drawn have been seen: drawn on the screen, bright enough to notice, with
 * nothing in front, for a moment (owner, 2026-12-22: the CODEX is of sprites you saw, not of those that were near).
 *
 * A few times a second, never per frame, the lights the last frame drew are gone through for those of sprites not yet
 * seen. A light counts when it is inside the screen, is LIGHT_LEAST of a full one after every fade there is (coming
 * in, distance, its breath, the fog, the eye itself: what the shader does, spriteLights.ts), is HALO_PX_LEAST across
 * its halo's radius, and `hidden` finds nothing before it. A sprite with one such light is in sight, and one in sight
 * for NOTICE_S without a break is seen. No three, no DOM and no store here, so a test can hold it.
 *
 * In two halves: `look`, in the frame, only goes through its numbers and keeps the lights to be asked about; `judge`,
 * after the frame, asks what is hidden (a ray into the blocks, what the page has there) and says who was seen. At most
 * ASKS_MOST are asked a look, however many sprites there are: those in sight so far first, the others by turns.
 */

import { GLOW_LIGHT, KIND_GLOW, PASS_FADE } from './spriteLights'

/** How often the drawn lights are gone through, seconds. */
export const CHECK_S = 0.2
/** How long a sprite is in sight before it is seen, seconds. */
export const NOTICE_S = 0.6
/** The least light that is noticed, as a share of a full one. */
export const LIGHT_LEAST = 0.3
/** The least halo radius that is noticed, CSS pixels. */
export const HALO_PX_LEAST = 3
/** How many lights of one sprite are asked whether they are hidden, a check. */
const ASKS_EACH = 4
/** How many lights are asked in all, a check. */
export const ASKS_MOST = 8
/** A check this long after the last starts again: a page that slept saw nothing meanwhile. */
const GAP_S = 1
/** After a sprite is told, how long before it is told again if whoever was told did not keep it, seconds. */
const TOLD_S = 60

/** The lights of one frame and the view they were drawn for. */
export interface NoticeFrame {
  count: number
  head: ArrayLike<number>
  tail: ArrayLike<number>
  look: ArrayLike<number>
  seed: ArrayLike<number>
  /** The sprite an instance is a light of. */
  idOf: (k: number) => string | null
  /** The field's cells to the world, the world to the screen's clip space (both by columns), and the eye in the world. */
  matrix: ArrayLike<number>
  toClip: ArrayLike<number>
  eye: ArrayLike<number>
  /** CSS pixels a world unit covers at a depth of one. */
  pxPerUnit: number
  /** Where the fog begins and where it is whole, world units from the eye. */
  fogNear: number
  fogFar: number
}

/** Whether a light in the world at (x, y, z) has something in front of it, at (u, v) on the screen, each 0 to 1 from its top left. */
export type Hidden = (x: number, y: number, z: number, u: number, v: number) => boolean

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / Math.max(b - a, 1e-6)))
  return t * t * (3 - 2 * t)
}

/** A light to be asked about: where it is in the world, and on the screen. */
type Ask = readonly [x: number, y: number, z: number, u: number, v: number]

export class SpriteNotice {
  private last = -Infinity
  /** Seconds each sprite in sight at the last check has been so. */
  private held = new Map<string, number>()
  /** The last look's sprites not yet seen, each with its lights that could be, and the seconds since the look before it. */
  private found = new Map<string, Ask[]>()
  private gap = 0
  /** Whose turn it is among those not in sight so far. */
  private turn = 0

  /** Whether it is time to look again. */
  due(t: number): boolean { return t - this.last >= CHECK_S || t < this.last }

  /** Look at the lights drawn at `t` seconds, for `judge` to say who is seen. `unseen` says whether a sprite is still to be. False when there is nobody to ask about. */
  look(t: number, f: NoticeFrame, unseen: (id: string) => boolean): boolean {
    this.gap = t - this.last
    this.last = t
    const found = this.found = new Map<string, Ask[]>()
    const wanted = new Map<string, boolean>()
    const m = f.matrix, c = f.toClip
    const cell = Math.hypot(m[0], m[1], m[2])
    for (let k = 0; k < f.count; k++) {
      const id = f.idOf(k)
      if (id === null) continue
      let want = wanted.get(id)
      if (want === undefined) wanted.set(id, want = unseen(id))
      if (!want) continue
      const asks = found.get(id)
      if (asks && asks.length >= ASKS_EACH) continue
      let light = f.tail[k * 4 + 3]
      if (f.seed[k * 2 + 1] === KIND_GLOW) light /= GLOW_LIGHT
      if (!(light >= LIGHT_LEAST)) continue
      const hx = f.head[k * 3], hy = f.head[k * 3 + 1], hz = f.head[k * 3 + 2]
      const x = m[0] * hx + m[4] * hy + m[8] * hz + m[12]
      const y = m[1] * hx + m[5] * hy + m[9] * hz + m[13]
      const z = m[2] * hx + m[6] * hy + m[10] * hz + m[14]
      // For a perspective camera the clip w is the depth.
      const depth = c[3] * x + c[7] * y + c[11] * z + c[15]
      if (!(depth > PASS_FADE[0])) continue
      const u = (c[0] * x + c[4] * y + c[8] * z + c[12]) / depth, v = (c[1] * x + c[5] * y + c[9] * z + c[13]) / depth
      if (!(Math.abs(u) < 1 && Math.abs(v) < 1)) continue
      if ((f.look[k * 4 + 3] * cell * f.pxPerUnit) / depth < HALO_PX_LEAST) continue
      light *= smooth(PASS_FADE[0], PASS_FADE[1], depth) * (1 - smooth(f.fogNear, f.fogFar, Math.hypot(x - f.eye[0], y - f.eye[1], z - f.eye[2])))
      if (light < LIGHT_LEAST) continue
      const ask: Ask = [x, y, z, (u + 1) / 2, (1 - v) / 2]
      if (asks) asks.push(ask)
      else found.set(id, [ask])
    }
    if (found.size === 0) this.held.clear()
    return found.size > 0
  }

  /** The ids seen now, of the last look's: those with a light nothing hides, for long enough. */
  judge(hidden: Hidden): string[] {
    const { found, gap } = this
    if (found.size === 0) return []
    const before = gap <= GAP_S ? this.held : new Map<string, number>()
    const now = new Map<string, number>()
    const seen: string[] = []
    let left = ASKS_MOST
    const clear = (a: Ask): boolean => { left--; return !hidden(a[0], a[1], a[2], a[3], a[4]) }
    const others: [string, Ask[]][] = []
    for (const [id, asks] of found) {
      const was = before.get(id)
      if (was === undefined) { others.push([id, asks]); continue }
      // Told already and not kept (TOLD_S): nothing to ask yet.
      if (was < 0) { now.set(id, was + gap); continue }
      for (const a of asks) {
        // No asks left for it this time: neither seen longer nor lost sight of.
        if (left <= 0) { now.set(id, was); break }
        if (!clear(a)) continue
        const held = was + gap
        if (held >= NOTICE_S) seen.push(id)
        now.set(id, held >= NOTICE_S ? -TOLD_S : held)
        break
      }
    }
    // The rest: one light each from whose turn it is, then another each, a different one first every time round.
    const n = others.length
    const from = this.turn
    for (let i = 0; i < n * ASKS_EACH && left > 0; i++) {
      const at = from + i
      const [id, asks] = others[at % n]
      const round = Math.floor(i / n)
      if (round >= asks.length || now.has(id)) continue
      this.turn = at + 1
      if (clear(asks[Math.floor(at / n) % asks.length])) now.set(id, 0)
    }
    this.found = new Map()
    this.held = now
    return seen
  }

  /** Both halves at once. */
  step(t: number, f: NoticeFrame, unseen: (id: string) => boolean, hidden: Hidden): string[] {
    return this.look(t, f, unseen) ? this.judge(hidden) : []
  }
}
