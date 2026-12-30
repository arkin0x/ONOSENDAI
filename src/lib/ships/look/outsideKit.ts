/**
 * outsideKit.ts - what every ship seen from outside does the same way, shared (sailfin/sailfinOutside.ts,
 * brawler/brawlerOutside.ts): less motion asked by the device, the safety net for shaders a chip will not build, and
 * coming and going (the fade).
 */

import { AddEquation, ConstantAlphaFactor, CustomBlending, NoBlending, OneFactor, OneMinusConstantAlphaFactor, ZeroFactor, type Material, type Mesh, type WebGLRenderer } from 'three'
import { noteTrouble, plainMetal, shaderTrouble, skiffState } from '../skiff/check'

/** Whether the device asks for less motion. */
export function lessMotion(): boolean {
  try { return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches } catch { return false }
}

export interface OutsideNet {
  /** The ship's name in a trouble note ('sailfin', 'brawler'). */
  name: string
  lite: boolean
  solid: Mesh
  metal: () => Material
  simple: () => boolean
  toSimple: () => void
  /** Put `m` on every metal mesh. */
  wear: (m: Material) => void
  glass: () => { mesh: Mesh; material: Material } | null
  lights: () => readonly Mesh[]
  fire: Mesh
  /** Where the plain materials made here are kept, to be let go with the ship. */
  plain: Material[]
}

/**
 * The safety net (skiff/check.ts), as the Skiff's: a shader this chip would not build is replaced, the full metal by the
 * simple one, the simple one by flat dark metal; the lights or the fire are left out. Called for the first frames only.
 */
export function outsideNet(n: OutsideNet): (renderer: WebGLRenderer) => void {
  const where = n.lite ? `light ${n.name}` : `${n.name} outside`
  return (renderer) => {
    if (n.solid.material === n.metal()) {
      const bad = shaderTrouble(renderer, n.metal())
      if (bad) {
        noteTrouble(`${where} ${n.simple() ? 'simple' : 'full'} metal`, bad)
        if (!n.simple()) n.toSimple(); else { const m = plainMetal(); n.plain.push(m); n.wear(m) }
      }
    }
    const g = n.glass()
    if (g && g.mesh.material === g.material) {
      const bad = shaderTrouble(renderer, g.material)
      if (bad) { noteTrouble(`${where} glass`, bad); const m = plainMetal(true); n.plain.push(m); g.mesh.material = m }
    }
    for (const l of n.lights()) if (l.visible) { const bad = shaderTrouble(renderer, l.material as Material); if (bad) { noteTrouble(`${where} lights`, bad); l.visible = false } }
    if (n.fire.visible) { const bad = shaderTrouble(renderer, n.fire.material as Material); if (bad) { noteTrouble(`${where} fire`, bad); n.fire.visible = false } }
    if (!n.lite) skiffState.outside = n.solid.material === n.metal() ? (n.simple() ? 'simple' : 'full') : 'plain'
  }
}

/**
 * Coming and going, as the Skiff's: the hull laid over what is behind it by a share the blend holds (the pixel's own
 * alpha is the bloom's tag and is left alone), the fire's light by the same share. Whole, it is drawn as ever. The glass
 * shows only while it is more than half there; `then` is told the share after each change.
 */
export function shipFade(parts: () => { hullish: readonly Material[]; fire: Material; glass: Mesh | null }, then?: (o: number) => void): (opacity: number) => void {
  let shown = 1
  return (opacity) => {
    const o = Math.min(1, Math.max(0, opacity))
    if (o === shown) return
    const whole = o >= 0.999, was = shown >= 0.999
    shown = o
    const { hullish, fire: f, glass } = parts()
    if (whole !== was) {
      for (const m of hullish) {
        m.transparent = !whole; m.depthWrite = true
        m.blending = whole ? NoBlending : CustomBlending
        m.blendEquation = AddEquation; m.blendSrc = ConstantAlphaFactor; m.blendDst = OneMinusConstantAlphaFactor; m.blendSrcAlpha = ZeroFactor; m.blendDstAlpha = OneFactor
        m.needsUpdate = true
      }
      f.blendSrc = whole ? OneFactor : ConstantAlphaFactor; f.blendSrcAlpha = whole ? OneFactor : ConstantAlphaFactor
    }
    for (const m of hullish) m.blendAlpha = o
    f.blendAlpha = o
    if (glass) glass.visible = o > 0.5
    then?.(o)
  }
}
