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
 */

/** How near a light a tap must land, in CSS pixels beyond the light itself: a fingertip, and a mouse's smaller one. */
export const PICK_PAD_TOUCH = 22
export const PICK_PAD_MOUSE = 14
/**
 * In MAIN a tap is mining: a sprite takes one only when the tap is on the light itself, a smaller allowance and no
 * more of its halo than HALO_MAX_MAIN pixels (sprites/spriteTap.ts).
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
