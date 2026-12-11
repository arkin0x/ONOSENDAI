/**
 * compilerFlare.ts - the held Compiler's two big soft lights, the halo round
 * its head while it charges and the flash where the blow lands, as pictures
 * on the page blended plus-lighter: light truly added to the scene behind.
 *
 * Drawn in the hammer's own canvas they could only be laid over the page as
 * a colour with an alpha (terrain/compilerGlow.ts), which dims the world
 * under them by their brightest channel: over bright blocks the flash's
 * orange fringe tinted white blocks salmon. A box of its own on the page,
 * blended plus-lighter, adds its colour to whatever is behind it instead, as
 * the glowing block in hand already does (terrain/HeldGlow.tsx).
 *
 * Each is a 2D canvas (no WebGL context) painted once with the shader's own
 * picture (HALO_FRAGMENT at its brightest), then moved, sized and faded every
 * frame to the head: the halo is drawn under the hammer's canvas, so the
 * hammer's body covers it, and the flash over it. Each pixel painted is a
 * valid premultiplied colour, so a box that ever ended up blended in a group of
 * its own would look as #1243's glow does, never a dark square.
 *
 * Where plus-lighter is not known (before Safari 15.4 and Chrome 100) the halo
 * and the flash stay in the hammer's canvas, as #1243 draws them.
 */

import { Vector3, type PerspectiveCamera } from 'three'

/**
 * The pictures' side, in pixels. The flash is drawn up to some 1300 CSS pixels across, so there its thin rays are a
 * little softer than the shader drew them; a bigger picture would cost a phone tens of milliseconds to paint when the
 * Compiler is first in hand, for a light that lasts a fifth of a second.
 */
export const FLARE_PX = 512

/** The brightest each is drawn (its uLevel in HeldCompiler.tsx): the picture is painted at this, and faded down from it. */
export const HALO_MAX = 1.5
export const FLASH_MAX = 1.6

/** Whether the page can add light (mix-blend-mode: plus-lighter). */
export function flareSupported(): boolean {
  try { return typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('mix-blend-mode', 'plus-lighter') } catch { return false }
}

/**
 * HALO_FRAGMENT's picture (terrain/compilerGlow.ts), `px` by `px`, at `level`: a round glow with a white-hot core and,
 * with `star`, the four thin rays of a flash. Clamped as the canvas clamps it, and written as the glow writes it (alpha
 * its brightest channel), unpremultiplied for putImageData.
 */
export function bakeFlare(px: number, color: readonly [number, number, number], star: number, level: number): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(px * px * 4)
  for (let j = 0; j < px; j++) {
    // The quad's own coordinates, -1 to 1 across, y up.
    const v = 1 - (2 * (j + 0.5)) / px
    for (let i = 0; i < px; i++) {
      const u = (2 * (i + 0.5)) / px - 1
      const r2 = u * u + v * v
      if (r2 > 1) continue
      const edge = 1 - r2
      const core = Math.exp(-r2 * 34)
      const rays = (Math.exp(-Math.abs(v) * 60) * Math.exp(-Math.abs(u) * 2.6) + Math.exp(-Math.abs(u) * 60) * Math.exp(-Math.abs(v) * 3.4)) * star
      const s = (Math.exp(-r2 * 7) * 0.55 + core * 1.1 + rays) * edge * level
      const k = Math.min(1, core + rays)
      const r = Math.min(1, Math.max(0, (color[0] + (1 - color[0]) * k) * s))
      const g = Math.min(1, Math.max(0, (color[1] + (0.97 - color[1]) * k) * s))
      const b = Math.min(1, Math.max(0, (color[2] + (0.9 - color[2]) * k) * s))
      const a = Math.max(r, g, b)
      if (a <= 0) continue
      const o = (j * px + i) * 4
      out[o] = Math.round((r / a) * 255); out[o + 1] = Math.round((g / a) * 255); out[o + 2] = Math.round((b / a) * 255); out[o + 3] = Math.round(a * 255)
    }
  }
  return out
}

/** The pictures worked out so far: each once a page, however often its box is made. */
const baked = new Map<string, Uint8ClampedArray<ArrayBuffer>>()

/** Paint a flare's picture into its canvas (a 2D canvas: no WebGL context). */
export function paintFlare(canvas: HTMLCanvasElement, color: readonly [number, number, number], star: number, level: number): void {
  const key = `${color.join(',')}|${star}|${level}`
  let px = baked.get(key)
  if (!px) { px = bakeFlare(FLARE_PX, color, star, level); baked.set(key, px) }
  canvas.width = FLARE_PX
  canvas.height = FLARE_PX
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.putImageData(new ImageData(px, FLARE_PX, FLARE_PX), 0, 0)
}

/** A box on the page, in CSS pixels. */
export interface PageBox { left: number; top: number; width: number; height: number }

/**
 * The hammer canvas's box on the page, read as seldom as it can be. Only a resize, a turn of the phone, or the hold's
 * breathing pausing or going on moves it, and the breathing and the walk's bob while it runs (a few pixels): so it is
 * read again when told it went stale, and every frame only while `moving`, the breathing running under a lit flare
 * (the swing and the way home). Asked first thing in a frame, before that frame writes to the page, so a read never
 * forces the page to lay out what the frame just wrote.
 */
export class FlareBox {
  private box: PageBox | null = null
  private stale = true
  /** How often the page was asked, for tests. */
  reads = 0
  constructor(private readonly el: { getBoundingClientRect: () => PageBox }) {}
  /** Something moved the canvas: read it again next time. */
  markStale = (): void => { this.stale = true }
  get(moving: boolean): PageBox {
    if (moving || this.stale || !this.box) {
      const r = this.el.getBoundingClientRect()
      this.box = { left: r.left, top: r.top, width: r.width, height: r.height }
      this.stale = false
      this.reads++
    }
    return this.box
  }
}

/** How long a lit flare stays on the page with no frame to move it before it is put out. */
export const FLARE_STALE_MS = 200

/**
 * Puts the flares out if the frames stop while one is lit: a lost WebGL context, a frame loop that stopped, a page
 * hidden mid-swing. Never a halo or a flash left hanging on the page with no hammer under it. One timer, not one per
 * frame: each frame only notes the time.
 */
export class FlareWatch {
  private last = 0
  private timer: ReturnType<typeof setTimeout> | null = null
  constructor(private readonly out: () => void, private readonly now: () => number = () => performance.now(), private readonly ms = FLARE_STALE_MS) {}
  /** A frame placed a lit flare. */
  lit(): void {
    this.last = this.now()
    if (!this.timer) this.arm()
  }
  private arm(): void {
    this.timer = setTimeout(() => {
      this.timer = null
      if (this.now() - this.last >= this.ms) this.out()
      else this.arm()
    }, this.ms)
  }
  stop(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }
}

/** Put a flare's box out of sight, whatever it showed. */
export function hideFlare(el: { style: CSSStyleDeclaration | Record<string, string> } | null | undefined): void {
  if (el) placeFlare(el.style, null, 0)
}

/** Where a flare is on the page: its middle and its radius, in CSS pixels. */
export interface FlareSpot { x: number; y: number; r: number }

const at = new Vector3()

/**
 * Where a quad of half-size `radius` facing the camera, centred on `centre` (in the hammer canvas's world), lies on
 * the page, given the canvas's box on the page (FlareBox: its breathing and bob taken in).
 */
export function flareSpot(centre: Vector3, radius: number, camera: PerspectiveCamera, box: PageBox, out: FlareSpot = { x: 0, y: 0, r: 0 }): FlareSpot {
  at.copy(centre).applyMatrix4(camera.matrixWorldInverse)
  const depth = Math.max(1e-4, -at.z)
  at.applyMatrix4(camera.projectionMatrix)
  out.x = box.left + ((at.x + 1) / 2) * box.width
  out.y = box.top + ((1 - at.y) / 2) * box.height
  out.r = (radius * camera.projectionMatrix.elements[5] * box.height) / (2 * depth)
  return out
}

/**
 * Put a flare's box at its spot, `fade` (0 to 1) of its painted brightness; hidden at 0. The box is FLARE_PX square at
 * the page's top left and moved by its transform only, so a frame changes nothing but the compositor's layer.
 */
export function placeFlare(style: CSSStyleDeclaration | Record<string, string>, spot: FlareSpot | null, fade: number): void {
  const s = style as Record<string, string>
  if (!spot || fade <= 0.004 || spot.r <= 0) {
    if (s.visibility !== 'hidden') s.visibility = 'hidden'
    return
  }
  const k = (2 * spot.r) / FLARE_PX
  s.transform = `translate(${(spot.x - spot.r).toFixed(1)}px, ${(spot.y - spot.r).toFixed(1)}px) scale(${k.toFixed(4)})`
  s.opacity = Math.min(1, fade).toFixed(3)
  if (s.visibility !== 'visible') s.visibility = 'visible'
}
