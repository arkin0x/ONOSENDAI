/**
 * spriteNotice.ts - which of the sprites drawn have been seen: drawn on the screen, bright enough to notice, with
 * nothing in front, for a moment (owner, 2026-12-22: the CODEX is of sprites you saw, not of those that were near).
 *
 * A few times a second, never per frame, the lights the last frame drew are gone through for those of sprites not yet
 * seen. A light counts when it is inside the screen, is LIGHT_LEAST of a full one after every fade there is (coming
 * in, distance, its breath, the fog, the eye itself: what the shader does, spriteLights.ts), is HALO_PX_LEAST across
 * its halo's radius, and `hidden` finds nothing before it. A sprite with one such light is in sight, and one in sight
 * for NOTICE_S without a break is seen. No three, no DOM and no store here, so a test can hold it.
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

export class SpriteNotice {
  private last = -Infinity
  /** Seconds each sprite in sight at the last check has been so. */
  private held = new Map<string, number>()

  /** Whether it is time to look again. */
  due(t: number): boolean { return t - this.last >= CHECK_S || t < this.last }

  /** Look at the lights drawn at `t` seconds: the ids seen now. `unseen` says whether a sprite is still to be. */
  step(t: number, f: NoticeFrame, unseen: (id: string) => boolean, hidden: Hidden): string[] {
    const gap = t - this.last
    this.last = t
    const before = this.held
    const now = new Map<string, number>()
    const asked = new Map<string, number>()
    const wanted = new Map<string, boolean>()
    const seen: string[] = []
    const m = f.matrix, c = f.toClip
    for (let k = 0; k < f.count; k++) {
      const id = f.idOf(k)
      if (id === null || now.has(id)) continue
      let want = wanted.get(id)
      if (want === undefined) wanted.set(id, want = unseen(id))
      if (!want) continue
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
      if ((f.look[k * 4 + 3] * Math.hypot(m[0], m[1], m[2]) * f.pxPerUnit) / depth < HALO_PX_LEAST) continue
      light *= smooth(PASS_FADE[0], PASS_FADE[1], depth) * (1 - smooth(f.fogNear, f.fogFar, Math.hypot(x - f.eye[0], y - f.eye[1], z - f.eye[2])))
      if (light < LIGHT_LEAST) continue
      const n = asked.get(id) ?? 0
      if (n >= ASKS_EACH) continue
      asked.set(id, n + 1)
      if (hidden(x, y, z, (u + 1) / 2, (1 - v) / 2)) continue
      const was = gap <= GAP_S ? before.get(id) : undefined
      const held = was === undefined ? 0 : was + gap
      if (held >= NOTICE_S) seen.push(id)
      now.set(id, held >= NOTICE_S ? -TOLD_S : held)
    }
    this.held = now
    return seen
  }
}
