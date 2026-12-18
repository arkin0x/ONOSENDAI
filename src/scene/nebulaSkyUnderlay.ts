/**
 * nebulaSkyUnderlay.ts - the sky inside a strong nebula, drawn by the page
 * under the canvas (nebulaDraw INSIDE_ON, nebulaSky), so it costs no pixel of
 * the scene's.
 *
 * A box laid just under the canvas, the size of it: wherever the canvas draws
 * nothing, the box shows. In it two layers, each the sky's gradient at full
 * strength (its colour in the middle, SKY_EDGE of it at the corners, over the
 * page's colour), painted once for each sky. The box comes in and goes out
 * over INSIDE_FADE_S by its own opacity, as a CSS transition the compositor
 * runs (review of #1326: no style written every frame); from one nebula's sky
 * to another's, the new one is painted on the layer under-used and fades in
 * over the old over SKY_HUE_S (an animation the compositor runs too), so its
 * colour never jumps. A sky that comes while one still fades in waits for
 * it to finish: started over a layer half in, the new fade would show the
 * page through both (moving through a nebula, its sky changes every volume,
 * and the sky went dark). nebulaDraw keeps the same fades on the page's sky for
 * the 8-bit composite's floor (rig.sky), from the same clock.
 *
 * A canvas capture (Cyberspace TV's stream, a read of the canvas) holds the
 * scene alone, without the page under it.
 */
import { Color } from 'three'
import { BG } from '../lib/palette'
import { INSIDE_FADE_S, SKY_EDGE, SKY_HUE_S } from './nebulaDraw'

/** The few things of an element the underlay uses: a real one in the app, a stand-in in a test. */
export interface UnderlayElement {
  style: Record<string, string> | CSSStyleDeclaration
  animate?: (frames: Keyframe[], options: KeyframeAnimationOptions) => { cancel(): void }
}

export interface SkyUnderlay {
  /** The canvas it lies under. */
  canvas: HTMLCanvasElement
  box: UnderlayElement
  layers: [UnderlayElement, UnderlayElement]
  /** The layer under the other (its sky shown whole), 0 or 1. */
  base: 0 | 1
  /** The sky painted, its middle's colour as hex (-1: none yet); and whether the box is in. */
  hex: number
  on: boolean
  /** Each layer's running fade, if any, and when the last one ends (ms, the page's clock). */
  fades: [{ cancel(): void } | null, { cancel(): void } | null]
  fadeEnd: number
  /** What to undo when it goes: the canvas's own position, and the box's removal. */
  undo: () => void
}

const PAGE = new Color(BG)
const centre = new Color()
const edge = new Color()

const css = (h: number): string => `#${h.toString(16).padStart(6, '0')}`
const style = (el: UnderlayElement): Record<string, string> => el.style as unknown as Record<string, string>

/** Lays the box just under `canvas`, in its parent, the size of it; null where the canvas has no parent yet. */
export function mountSkyUnderlay(canvas: HTMLCanvasElement): SkyUnderlay | null {
  const parent = canvas.parentElement
  if (!parent) return null
  const doc = canvas.ownerDocument
  const box = doc.createElement('div')
  const layers = [doc.createElement('div'), doc.createElement('div')] as [HTMLDivElement, HTMLDivElement]
  box.setAttribute('aria-hidden', 'true')
  Object.assign(box.style, {
    position: 'absolute', top: '0', left: '0', right: '0', bottom: '0', pointerEvents: 'none', isolation: 'isolate',
    opacity: '0', transition: `opacity ${INSIDE_FADE_S}s linear`, willChange: 'opacity',
  })
  for (const [i, l] of layers.entries()) {
    Object.assign(l.style, { position: 'absolute', top: '0', left: '0', right: '0', bottom: '0', zIndex: String(i + 1), opacity: i === 0 ? '1' : '0' })
    box.appendChild(l)
  }
  parent.insertBefore(box, canvas)
  // The canvas over the box: a positioned box would otherwise be painted over a canvas in the page's flow.
  const position = canvas.style.position
  if (position === '' || position === 'static') canvas.style.position = 'relative'
  return {
    canvas, box, layers, base: 0, hex: -1, on: false, fades: [null, null], fadeEnd: -Infinity,
    undo: () => {
      box.remove()
      canvas.style.position = position
    },
  }
}

/** Takes the box away and gives the canvas its own position back. */
export function unmountSkyUnderlay(u: SkyUnderlay): void {
  for (const f of u.fades) f?.cancel()
  u.undo()
}

/** The box in (the sky shown) or out, over INSIDE_FADE_S by its CSS transition: written only when it changes. */
export function showSkyUnderlay(u: SkyUnderlay, on: boolean): void {
  if (u.on === on) return
  u.on = on
  style(u.box).opacity = on ? '1' : '0'
}

/** The middle's and the corners' colours of `sky` (linear, at full strength) over the page, as hex. */
export function skyGradient(sky: Color): [number, number] {
  centre.setRGB(PAGE.r + sky.r, PAGE.g + sky.g, PAGE.b + sky.b)
  edge.setRGB(PAGE.r + sky.r * SKY_EDGE, PAGE.g + sky.g * SKY_EDGE, PAGE.b + sky.b * SKY_EDGE)
  return [centre.getHex(), edge.getHex()]
}

function paintLayer(l: UnderlayElement, middle: number, corner: number): void {
  const s = style(l)
  s.backgroundColor = css(corner)
  s.backgroundImage = `radial-gradient(closest-corner circle at 50% 50%, ${css(middle)} 0%, ${css(corner)} 100%)`
}

/**
 * The sky `sky` (linear, full strength) painted, only when it changed. With
 * `fade` (the sky is on show), the new one fades in over the old over
 * SKY_HUE_S, once any fade still running has ended (called each frame, a
 * waiting sky is painted on the first after); without, it is simply there
 * (the box is out, or coming in).
 */
export function paintSkyUnderlay(u: SkyUnderlay, sky: Color, fade: boolean, now = performance.now()): void {
  const [middle, corner] = skyGradient(sky)
  if (middle === u.hex) return
  if (fade && now < u.fadeEnd) return
  u.hex = middle
  const base = u.base
  if (!fade) {
    u.fades[0]?.cancel(); u.fades[1]?.cancel(); u.fades = [null, null]
    u.fadeEnd = -Infinity
    paintLayer(u.layers[base], middle, corner)
    style(u.layers[base]).opacity = '1'
    style(u.layers[1 - base]).opacity = '0'
    return
  }
  // The other layer over the base, painted with the new sky, fading in; once in, it is the base the next fades over.
  const next = (1 - base) as 0 | 1
  const over = u.layers[next]
  paintLayer(over, middle, corner)
  style(u.layers[base]).zIndex = '1'
  style(over).zIndex = '2'
  u.fades[next]?.cancel()
  if (over.animate) {
    style(over).opacity = '1'
    u.fades[next] = over.animate([{ opacity: 0 }, { opacity: 1 }], { duration: SKY_HUE_S * 1000, easing: 'linear' })
    u.fadeEnd = now + SKY_HUE_S * 1000
  } else {
    style(over).opacity = '1'
    u.fades[next] = null
  }
  u.base = next
}
