/**
 * compilerFlare.test.ts - the held Compiler's halo and flash as boxes on the page (terrain/compilerFlare.ts).
 *
 * The boxes follow the head: for the hammer canvas's own camera (HeldCompiler.tsx: fov 50, at the origin), a head
 * anywhere in front of it puts the box's middle where the head is drawn on the page and its size where the quad's
 * edge is, through the canvas's box on the page (moved by its breathing), and a head swung across the screen carries
 * both boxes with it. Faded out, a box hides. Their pictures are the shader's (HALO_FRAGMENT): white-hot in the
 * middle, nothing past the edge, the flash's rays along its axes, and every pixel a valid premultiplied colour.
 * Where the page cannot add light, the halo and the flash stay in the hammer's canvas.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { PerspectiveCamera, Vector3 } from 'three'
import { FLARE_PX, FLARE_STALE_MS, FlareBox, FlareWatch, bakeFlare, flareSpot, flareSupported, placeFlare } from '../compilerFlare'

function camera(aspect: number): PerspectiveCamera {
  const c = new PerspectiveCamera(50, aspect, 0.05, 60)
  c.position.set(0, 0, 0)
  c.updateMatrixWorld(true)
  c.updateProjectionMatrix()
  return c
}

/** Where the head is drawn, worked out by hand: the pinhole at the origin looking down -z. */
function drawnAt(p: Vector3, box: { left: number; top: number; width: number; height: number }, fov = 50): { x: number; y: number; perUnit: number } {
  const t = Math.tan((fov * Math.PI) / 360), aspect = box.width / box.height, d = -p.z
  return {
    x: box.left + (0.5 + p.x / (2 * d * t * aspect)) * box.width,
    y: box.top + (0.5 - p.y / (2 * d * t)) * box.height,
    perUnit: box.height / (2 * d * t),
  }
}

/** A style as the page's, read back: where the box's middle is and how big it is. */
function boxOf(style: Record<string, string>): { x: number; y: number; r: number; shown: boolean } {
  const m = /translate\(([-\d.]+)px, ([-\d.]+)px\) scale\(([\d.]+)\)/.exec(style.transform ?? '')
  if (!m) return { x: NaN, y: NaN, r: NaN, shown: style.visibility === 'visible' }
  const r = (Number(m[3]) * FLARE_PX) / 2
  return { x: Number(m[1]) + r, y: Number(m[2]) + r, r, shown: style.visibility === 'visible' }
}

describe('the halo and the flash follow the head', () => {
  const box = { left: -16, top: -16, width: 1472, height: 932 }
  const cam = camera(box.width / box.height)

  it('puts each box\'s middle where the head is drawn, sized to the quad, through the canvas\'s box on the page', () => {
    for (const head of [new Vector3(0, 0, -2.3), new Vector3(0.4, -0.3, -3.9), new Vector3(-0.2, 1.1, -2.2), new Vector3(1.6, -1.2, -6.4)]) {
      const want = drawnAt(head, box)
      const spot = flareSpot(head, 1.3, cam, box)
      expect(spot.x).toBeCloseTo(want.x, 1)
      expect(spot.y).toBeCloseTo(want.y, 1)
      expect(spot.r).toBeCloseTo(1.3 * want.perUnit, 1)
    }
  })

  it('a head swung from over the shoulder down to the cross carries the halo and the flash with it, frame by frame', () => {
    const halo: Record<string, string> = {}, flash: Record<string, string> = {}
    // The swing's path, roughly POSE_WINDUP to POSE_IMPACT (lib/blueprint/hammerAnim.ts): up and back, then down in front.
    for (let k = 0; k <= 10; k++) {
      const t = k / 10
      const head = new Vector3(0.05 - 0.04 * t, 1.6 * (1 - t) - 0.9 * t, -(2.2 + 0.1 * t))
      placeFlare(halo, flareSpot(head, 0.8 + 0.9 * (1 - t), cam, box), 1 - t)
      const front = head.clone(); front.z += 0.3
      placeFlare(flash, flareSpot(front, 0.9 + 0.5 * t, cam, box), t)
      const want = drawnAt(head, box), wantFront = drawnAt(front, box)
      const h = boxOf(halo), f = boxOf(flash)
      if (t < 1) {
        expect(h.shown).toBe(true)
        expect(h.x).toBeCloseTo(want.x, 0)
        expect(h.y).toBeCloseTo(want.y, 0)
        expect(Number(halo.opacity)).toBeCloseTo(1 - t, 2)
      } else expect(h.shown).toBe(false)
      if (t > 0) {
        expect(f.shown).toBe(true)
        expect(f.x).toBeCloseTo(wantFront.x, 0)
        expect(f.y).toBeCloseTo(wantFront.y, 0)
        expect(f.r).toBeCloseTo((0.9 + 0.5 * t) * wantFront.perUnit, 0)
      } else expect(f.shown).toBe(false)
    }
  })

  it('moves with the canvas\'s box: the breathing and the walk\'s bob carry the boxes the same few pixels', () => {
    const head = new Vector3(0.3, -0.4, -2.4)
    const still = flareSpot(head, 1, cam, box, { x: 0, y: 0, r: 0 })
    const moved = flareSpot(head, 1, cam, { ...box, left: box.left - 4, top: box.top + 7 }, { x: 0, y: 0, r: 0 })
    expect(moved.x - still.x).toBeCloseTo(-4, 5)
    expect(moved.y - still.y).toBeCloseTo(7, 5)
  })

  it('hides a box faded out, or with no spot', () => {
    const s: Record<string, string> = {}
    placeFlare(s, { x: 100, y: 100, r: 50 }, 0.5)
    expect(s.visibility).toBe('visible')
    placeFlare(s, { x: 100, y: 100, r: 50 }, 0)
    expect(s.visibility).toBe('hidden')
    placeFlare(s, { x: 100, y: 100, r: 50 }, 0.5)
    placeFlare(s, null, 0.5)
    expect(s.visibility).toBe('hidden')
  })
})

describe('the pictures', () => {
  const px = 64
  const at = (img: Uint8ClampedArray, i: number, j: number): number[] => { const o = (j * px + i) * 4; return [img[o], img[o + 1], img[o + 2], img[o + 3]] }

  it('white-hot in the middle, nothing past the round edge, the flash\'s rays along its axes and not the halo\'s', () => {
    const halo = bakeFlare(px, [1, 0.25, 0.02], 0, 1.5)
    const flash = bakeFlare(px, [1, 0.53, 0.16], 1, 1.6)
    const mid = at(halo, px / 2, px / 2)
    expect(mid[3]).toBe(255)
    expect(Math.min(mid[0], mid[1], mid[2])).toBeGreaterThan(200)
    expect(at(halo, 0, 0)[3]).toBe(0)
    expect(at(flash, 1, 1)[3]).toBe(0)
    // Out along the horizontal axis, three quarters of the way: the flash's ray is there, the halo has faded.
    const rayFlash = at(flash, Math.round(px * 0.875), px / 2)[3], rayHalo = at(halo, Math.round(px * 0.875), px / 2)[3]
    expect(rayFlash).toBeGreaterThan(rayHalo * 2)
    // Off the axes at the same reach, the flash has no ray.
    expect(at(flash, Math.round(px * 0.8), Math.round(px * 0.2))[3]).toBeLessThan(rayFlash / 3)
  })

  it('every pixel is a valid premultiplied colour once the page multiplies it by its alpha: no channel above alpha', () => {
    for (const img of [bakeFlare(px, [1, 0.25, 0.02], 0, 1.5), bakeFlare(px, [1, 0.53, 0.16], 1, 1.6)]) {
      for (let o = 0; o < img.length; o += 4) {
        const a = img[o + 3] / 255
        for (let c = 0; c < 3; c++) expect((img[o + c] / 255) * a).toBeLessThanOrEqual(a + 1e-9)
        if (a > 0) expect(Math.max(img[o], img[o + 1], img[o + 2])).toBe(255)
      }
    }
  })
})

describe('where the page cannot add light', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('asks for plus-lighter by name; without it (before Safari 15.4 and Chrome 100), or with no CSS at all, the glow stays in the canvas', () => {
    const asked: string[] = []
    vi.stubGlobal('CSS', { supports: (p: string, v: string) => { asked.push(`${p}: ${v}`); return true } })
    expect(flareSupported()).toBe(true)
    expect(asked).toEqual(['mix-blend-mode: plus-lighter'])
    vi.stubGlobal('CSS', { supports: () => false })
    expect(flareSupported()).toBe(false)
    vi.stubGlobal('CSS', undefined)
    expect(flareSupported()).toBe(false)
    vi.stubGlobal('CSS', { supports: () => { throw new Error('no') } })
    expect(flareSupported()).toBe(false)
  })
})

describe('the canvas\'s box, read as seldom as it can be', () => {
  it('once, then only when told it went stale or while the breathing moves it', () => {
    let reads = 0
    const box = new FlareBox({ getBoundingClientRect: () => { reads++; return { left: -16 + reads, top: -16, width: 832, height: 632 } } })
    expect(box.get(false).left).toBe(-15)
    box.get(false); box.get(false)
    expect(reads).toBe(1)
    box.markStale()
    expect(box.get(false).left).toBe(-14)
    box.get(false)
    expect(reads).toBe(2)
    box.get(true); box.get(true)
    expect(reads).toBe(4)
  })
})

describe('a flare never left lit when the frames stop', () => {
  afterEach(() => { vi.useRealTimers() })

  it('puts them out once no frame has lit them for a while; not while frames come', () => {
    vi.useFakeTimers()
    let t = 0
    const out = vi.fn()
    const watch = new FlareWatch(out, () => t)
    // Frames every 16 ms for half a second: never put out.
    for (let i = 0; i < 30; i++) { t += 16; watch.lit(); vi.advanceTimersByTime(16) }
    expect(out).not.toHaveBeenCalled()
    // The frames stop (a lost context, a stopped loop): out within two of its waits.
    t += 2 * FLARE_STALE_MS; vi.advanceTimersByTime(2 * FLARE_STALE_MS)
    expect(out).toHaveBeenCalledTimes(1)
    // Stopped, it does nothing more.
    watch.lit(); watch.stop()
    t += 5 * FLARE_STALE_MS; vi.advanceTimersByTime(5 * FLARE_STALE_MS)
    expect(out).toHaveBeenCalledTimes(1)
  })
})
