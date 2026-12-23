/**
 * slotFit.ts - a shard's picture fitted to a hotbar slot's art box by the shape's largest side (review of #1157: "a
 * tall thin one like the lantern fills the height"). A shard's picture is square, with the shape framed in it with
 * room all round (scene/ThumbStage), so a tall thin shape stands small in it. Here the shape's own box is found once
 * per picture, from the picture's opaque pixels, and kept (by its address), so the slot can scale the picture until
 * the shape's longest side spans the art box, centred. Nothing is drawn every frame: one small read per picture.
 *
 * Light on purpose (no store, no renderer).
 */

import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'

/** How the picture is moved and scaled: its CSS custom properties (styles.css .terrain-slot__art). */
export type SlotFit = { scale: number; x: number; y: number }

/** The shape's longest side spans this much of the art box. */
const FILL = 0.96
/** Never scaled past this, so a speck is not blown up into a blur. */
const MOST = 3
/** A pixel this opaque or more is the shape's. */
const ALPHA = 12

const kept = new Map<string, SlotFit | null>()
/** How much of a square on the shape's longest side the shape itself fills, by picture address. */
const ink = new Map<string, number>()
/** Under this a shape is a hair or a few specks in a slot: nobody could read it there. */
const LEAST_INK = 0.1

/** Whether a flat shape can be made out in a slot, once its picture was measured (measureFit); true until then. */
export const readsInSlot = (src: string): boolean => (ink.get(src) ?? 1) >= LEAST_INK

/** How to fit the shape in an image of `w` by `h` whose opaque pixels span the box [x0, x1) x [y0, y1); null for none. */
export function fitOf(w: number, h: number, x0: number, y0: number, x1: number, y1: number): SlotFit | null {
  if (!(w > 0 && h > 0 && x1 > x0 && y1 > y0)) return null
  const side = Math.max((x1 - x0) / w, (y1 - y0) / h)
  const scale = Math.min(MOST, Math.max(1, FILL / side))
  // Moved first (in the picture's own size), then scaled about its centre: the shape's centre lands on the box's.
  return { scale, x: ((w / 2 - (x0 + x1) / 2) / w) * 100, y: ((h / 2 - (y0 + y1) / 2) / h) * 100 }
}

/** The side of the small copy a picture is measured on. */
const MEASURE_PX = 64

/** The fit of a loaded image, from its opaque pixels on a small copy; null when it cannot be read or holds nothing. */
export function measureFit(img: HTMLImageElement): SlotFit | null {
  if (!img.naturalWidth || !img.naturalHeight) return null
  const small = Math.min(1, MEASURE_PX / Math.max(img.naturalWidth, img.naturalHeight))
  const w = Math.max(1, Math.round(img.naturalWidth * small))
  const h = Math.max(1, Math.round(img.naturalHeight * small))
  try {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const g = c.getContext('2d', { willReadFrequently: true })
    if (!g) return null
    g.imageSmoothingQuality = 'high'
    g.drawImage(img, 0, 0, w, h)
    const px = g.getImageData(0, 0, w, h).data
    let x0 = w, y0 = h, x1 = 0, y1 = 0, n = 0
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const a = px[(y * w + x) * 4 + 3]
        if (a < ALPHA) continue
        // By how opaque it is: on the small copy a hair is a faint pixel, not a whole one.
        n += a / 255
        if (x < x0) x0 = x
        if (x >= x1) x1 = x + 1
        if (y < y0) y0 = y
        if (y >= y1) y1 = y + 1
      }
    }
    if (n > 0) ink.set(img.src, n / Math.max(x1 - x0, y1 - y0) ** 2)
    return fitOf(w, h, x0, y0, x1, y1)
  } catch {
    return null
  }
}

/** The fit for the picture inside `box` (its first <img>), found once per picture and kept; null until it is known. */
export function useSlotFit(box: RefObject<HTMLElement | null>, deps: unknown): SlotFit | null {
  const [fit, setFit] = useState<SlotFit | null>(null)
  const seen = useRef('')
  useEffect(() => {
    const el = box.current
    // Only a real element has a picture to read (not a test's stand-in host).
    if (!el || typeof el.querySelector !== 'function' || typeof el.addEventListener !== 'function') return
    const read = (): void => {
      const img = el.querySelector('img')
      if (!img || !img.src || !img.complete || !img.naturalWidth) return
      if (seen.current === img.src) return
      seen.current = img.src
      if (!kept.has(img.src)) kept.set(img.src, measureFit(img))
      setFit(kept.get(img.src) ?? null)
    }
    read()
    // A picture that arrives or changes later (load does not bubble, so it is caught on the way down).
    el.addEventListener('load', read, true)
    return () => el.removeEventListener('load', read, true)
  }, [box, deps])
  return fit
}

/** The fit as the art box's custom properties. */
export function fitStyle(fit: SlotFit | null): CSSProperties | undefined {
  return fit ? ({ '--fit': fit.scale, '--fit-x': `${fit.x}%`, '--fit-y': `${fit.y}%` } as CSSProperties) : undefined
}
