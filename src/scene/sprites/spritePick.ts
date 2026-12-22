/**
 * spritePick.ts - which sprite a tap is on (owner, 2026-12-19: "i want to be
 * able to tap on sprites to see something"). No three, no React and no store
 * here, so a test can hold the rule.
 *
 * A sprite is lights, and a light is a few pixels: the tap is judged on
 * screen, against every light the last frame drew (spriteField's instances),
 * with a fingertip's allowance round each. Asked only when a pointer event
 * casts a ray (scene/Sprites.tsx SpriteTap), never per frame; with no sprite
 * drawn there is no instance and the loop is not entered. Nothing is
 * allocated: the answer goes into `out`.
 *
 * Measured from the ray itself, so the pointer's own pixels are never needed
 * (a captured mouse has none): a light `t` along the ray and `d` off it is
 * d x pxPerUnit / t pixels from the tap.
 *
 * A finger is judged by pickLight. A mouse (sprites/spritePress.ts) is judged
 * by pickSprite: the same allowance, and besides it the whole of what is seen
 * of the sprite (its trail, and the space between its lights), and where it
 * was a moment ago, since a hand presses where it saw it.
 */

/** How near a light a tap must land, in CSS pixels beyond the light itself: a fingertip, and as much for a mouse. */
export const PICK_PAD_TOUCH = 22
export const PICK_PAD_MOUSE = 22
/**
 * In MAIN a tap is mining: a sprite takes one only when the tap is on the light itself, a smaller allowance and no
 * more of its halo than HALO_MAX_MAIN pixels (sprites/spriteTap.ts). A mouse's click that would mine nothing (no block
 * it can take, or a click that only takes the mouse back) has the whole of PICK_PAD_MOUSE (sprites/spritePress.ts).
 */
export const PICK_PAD_MAIN_TOUCH = 10
export const PICK_PAD_MAIN_MOUSE = 5
export const PICK_HALO_MAX_MAIN = 6
/** How much of a light's own halo counts as the light, and the most that adds, in pixels. */
export const PICK_HALO_SHARE = 0.5
export const PICK_HALO_MAX = 18
/**
 * Nearer the eye than this a light is going out and takes no tap. World (render) units along the tap's ray, the units
 * the shader's own depth is in (spriteLights PASS_FADE: out at 0.06 of a unit of view depth, whole at 0.3, as the
 * camera passes through; a light's distance along the ray is never less than its view depth). Inside that fade, where
 * the light still shows about a third of itself: a light that can be seen can be tapped, nearly down to where it goes out.
 */
export const PICK_NEAR = 0.15

/**
 * A light dimmer than this share of its own light takes no tap: one fading in or out (spriteField level), or at the
 * far edge of its reach, is still written as an instance, and a tap on what looks like empty space would open its
 * card. `tail`'s fourth float, what the shader multiplies the light by; a whole light is 0.25 or more (the smallest
 * body, at the low of its breath, is about 0.14).
 */
export const PICK_LIGHT_MIN = 0.1
/** The same for a mouse, which aims at what it sees: a light at this share is still plain on the dark (about a fifth of white on screen). */
export const PICK_LIGHT_MIN_MOUSE = 0.03

/**
 * How far back along its way a moving sprite may still be clicked, and how far ahead, in seconds. A traveller at 18
 * gibsons a second crosses its own width in a few frames, so by the press it has left the place the hand aimed at; a
 * hand that leads it lands ahead. Its drawn tail counts whole, however long.
 */
export const PICK_BACK_S = 0.2
export const PICK_AHEAD_S = 0.1
/**
 * The fastest a sprite counts as moving for that, in gibsons a second: a little over the fastest traveller. One put
 * somewhere else between two frames reads as far faster for a moment, and must not be clickable all the way back.
 */
export const PICK_SPEED_MAX = 24
/**
 * The widest a sprite's lights may stand from their middle, in pixels, for a click between them to be on it. Past this
 * the sprite is all round the view, and only its lights and tails are.
 */
export const PICK_BODY_MAX = 200

/** The light a tap is on: its instance, how far along the ray it lies (world units), and how many pixels off the tap. */
export interface LightPick {
  instance: number
  distance: number
  px: number
}

export const newLightPick = (): LightPick => ({ instance: -1, distance: 0, px: 0 })

/**
 * The drawn light nearest the tap on screen, within its allowance; false (and `out.instance` -1) for none.
 *
 * - `head`, `look`: the instance arrays the last frame wrote (FieldOut): each light's place in the field's own cells
 *   (3 floats) and its halo radius in cells (the fourth float of `look`'s four);
 * - `n`: how many instances it wrote;
 * - `m`: the matrix that takes the field's cells to the world (the lights mesh's matrixWorld elements);
 * - `o`, `d`: the tap's ray in the world, `d` of length one;
 * - `pxPerUnit`: CSS pixels a world unit covers at a depth of one;
 * - `pad`: the allowance (PICK_PAD_TOUCH or PICK_PAD_MOUSE);
 * - `haloMax`: the most of its halo that counts, in pixels;
 * - `tail`: the instance array whose fourth float is each light's brightness (FieldOut tail); without it every light counts.
 */
export function pickLight(
  head: ArrayLike<number>, look: ArrayLike<number>, n: number, m: ArrayLike<number>,
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
  pxPerUnit: number, pad: number, out: LightPick, haloMax: number = PICK_HALO_MAX, tail?: ArrayLike<number>,
): boolean {
  out.instance = -1
  out.distance = 0
  out.px = Infinity
  if (!(n > 0)) return false
  const scale = Math.hypot(m[0], m[1], m[2])
  for (let k = 0; k < n; k++) {
    const k3 = k * 3
    if (tail && !(tail[k * 4 + 3] >= PICK_LIGHT_MIN)) continue
    const lx = head[k3], ly = head[k3 + 1], lz = head[k3 + 2]
    const wx = m[0] * lx + m[4] * ly + m[8] * lz + m[12] - ox
    const wy = m[1] * lx + m[5] * ly + m[9] * lz + m[13] - oy
    const wz = m[2] * lx + m[6] * ly + m[10] * lz + m[14] - oz
    const t = wx * dx + wy * dy + wz * dz
    if (!(t > PICK_NEAR)) continue
    const off = Math.sqrt(Math.max(0, wx * wx + wy * wy + wz * wz - t * t))
    const perPx = pxPerUnit / t
    const px = off * perPx
    const reach = pad + Math.min(haloMax, look[k * 4 + 3] * scale * perPx * PICK_HALO_SHARE)
    if (px > reach) continue
    // The nearest on screen; of two as near, the one in front.
    if (px < out.px || (px === out.px && t < out.distance)) { out.instance = k; out.distance = t; out.px = px }
  }
  return out.instance >= 0
}

/** What a mouse's press is judged against: the last frame's lights, and whose they are. */
export interface SpriteLights {
  head: ArrayLike<number>
  look: ArrayLike<number>
  /** Each light's tail end (its own place when it has none), and its brightness in the fourth float. */
  tail: ArrayLike<number>
  n: number
  /** The matrix that takes the field's cells to the world. */
  m: ArrayLike<number>
  /** Whose light an instance is: one sprite's stand together. */
  spriteOf: (instance: number) => unknown
  /** An instance's own movement, in the field's cells a second, written into `out`. */
  velocityOf?: (instance: number, out: Float64Array) => void
}

const velocity = new Float64Array(3)
const P = new Float64Array(3)
const A = new Float64Array(3)
const B = new Float64Array(3)

/**
 * The sprite a mouse's press is on: the one with a light nearest it on screen, among those it is within
 * PICK_PAD_MOUSE (and the light's halo) of, measured to the light, to its drawn tail and to its way a moment back and
 * ahead (PICK_BACK_S, PICK_AHEAD_S), or whose lights it stands between. `out` is that light. False for none.
 *
 * The ray's origin `o` and direction `d` (length one), and `pxPerUnit`, are pickLight's.
 */
export function pickSprite(l: SpriteLights, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, pxPerUnit: number, out: LightPick): boolean {
  out.instance = -1
  out.distance = 0
  out.px = Infinity
  const { head, look, tail, m } = l
  const scale = Math.hypot(m[0], m[1], m[2])
  /** A place in the field's cells, as pixels off the ray on the plane square to it, into `q`; its distance along the ray. */
  const project = (x: number, y: number, z: number, q: Float64Array): number => {
    const wx = m[0] * x + m[4] * y + m[8] * z + m[12] - ox
    const wy = m[1] * x + m[5] * y + m[9] * z + m[13] - oy
    const wz = m[2] * x + m[6] * y + m[10] * z + m[14] - oz
    const t = wx * dx + wy * dy + wz * dz
    const k = t > PICK_NEAR ? pxPerUnit / t : 0
    q[0] = (wx - t * dx) * k; q[1] = (wy - t * dy) * k; q[2] = (wz - t * dz) * k
    return t
  }
  let k = 0
  while (k < l.n) {
    // One sprite's lights, together: the nearest of them, and the disc they stand in.
    const whose = l.spriteOf(k)
    const from = k
    let best = -1, bestPx = Infinity, bestT = 0, on = false
    let lit = 0, mx = 0, my = 0, mz = 0
    for (; k < l.n && (k === from || l.spriteOf(k) === whose); k++) {
      if (!(tail[k * 4 + 3] >= PICK_LIGHT_MIN_MOUSE)) continue
      const x = head[k * 3], y = head[k * 3 + 1], z = head[k * 3 + 2]
      const t = project(x, y, z, P)
      if (!(t > PICK_NEAR)) continue
      lit++; mx += P[0]; my += P[1]; mz += P[2]
      let px = Math.hypot(P[0], P[1], P[2])
      if (project(tail[k * 4], tail[k * 4 + 1], tail[k * 4 + 2], A) > PICK_NEAR) px = Math.min(px, offSegment(P, A))
      if (l.velocityOf) {
        l.velocityOf(k, velocity)
        const back = project(x - velocity[0] * PICK_BACK_S, y - velocity[1] * PICK_BACK_S, z - velocity[2] * PICK_BACK_S, A)
        const ahead = project(x + velocity[0] * PICK_AHEAD_S, y + velocity[1] * PICK_AHEAD_S, z + velocity[2] * PICK_AHEAD_S, B)
        if (back > PICK_NEAR) px = Math.min(px, offSegment(P, A))
        if (ahead > PICK_NEAR) px = Math.min(px, offSegment(P, B))
      }
      if (px <= PICK_PAD_MOUSE + Math.min(PICK_HALO_MAX, look[k * 4 + 3] * scale * (pxPerUnit / t) * PICK_HALO_SHARE)) on = true
      if (px < bestPx) { best = k; bestPx = px; bestT = t }
    }
    if (best < 0 || bestPx > out.px || (bestPx === out.px && bestT >= out.distance)) continue
    if (!on) {
      // Between its lights: nearer their middle than the farthest of them.
      const off = Math.hypot(mx / lit, my / lit, mz / lit)
      if (off > PICK_BODY_MAX) continue
      let wide = 0
      for (let j = from; j < k; j++) {
        if (!(tail[j * 4 + 3] >= PICK_LIGHT_MIN_MOUSE) || !(project(head[j * 3], head[j * 3 + 1], head[j * 3 + 2], P) > PICK_NEAR)) continue
        wide = Math.max(wide, Math.hypot(P[0] - mx / lit, P[1] - my / lit, P[2] - mz / lit))
      }
      if (off > wide || wide > PICK_BODY_MAX) continue
    }
    out.instance = best; out.distance = bestT; out.px = bestPx
  }
  return out.instance >= 0
}

/** How far the ray (the origin here) passes from the line between two places, in pixels. */
function offSegment(a: Float64Array, b: Float64Array): number {
  const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2]
  const len = x * x + y * y + z * z
  const s = len > 0 ? Math.min(1, Math.max(0, -(a[0] * x + a[1] * y + a[2] * z) / len)) : 0
  return Math.hypot(a[0] + x * s, a[1] + y * s, a[2] + z * s)
}
