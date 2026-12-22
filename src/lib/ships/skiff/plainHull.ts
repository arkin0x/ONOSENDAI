/**
 * plainHull.ts - the hull drawn for a ship kind this version does not know (scene/live/shipBodies.ts): "a ship I don't
 * know yet", never "something failed to load", and never mistaken for a Skiff. One mesh in the Skiff's black metal
 * without textures: one draw, a few hundred triangles, its shape made once for every one drawn.
 */

import { AddEquation, ConstantAlphaFactor, CustomBlending, Group, Mesh, NoBlending, OneFactor, OneMinusConstantAlphaFactor, ZeroFactor, type BufferGeometry, type Material, type Object3D, type WebGLRenderer } from 'three'
import { noteTrouble, plainMetal, shaderTrouble } from './check'
import { skiffMetal } from './metal'
import { plainHullParts } from './model'

export interface PlainHull {
  object: Object3D
  /** How much of it is there to see, 0 to 1. */
  fade: (opacity: number) => void
  dispose: () => void
  stats: { draws: number; triangles: number }
}

let shape: { geometry: BufferGeometry; triangles: number } | null = null

export function buildPlainHull(): PlainHull {
  if (!shape) { const k = plainHullParts(); shape = { geometry: k.geometry(), triangles: k.triangles } }
  const metal = skiffMetal({ simple: true, bare: true })
  const mesh: Mesh = new Mesh(shape.geometry, metal.material)
  mesh.renderOrder = 10
  const object = new Group(); object.add(mesh)
  // The safety net (skiff/check.ts): a shader this chip will not build gives way to flat dark metal.
  let frames = 0, plain: Material | null = null
  mesh.onBeforeRender = (renderer: WebGLRenderer) => {
    if (frames >= 240 || plain) return
    frames++
    const bad = shaderTrouble(renderer, metal.material)
    if (bad) { noteTrouble('plain hull', bad); plain = plainMetal(); mesh.material = plain }
  }
  let shown = 1
  const fade = (opacity: number): void => {
    const o = opacity > 0 ? Math.min(1, opacity) : 0
    if (o === shown) return
    const whole = o >= 0.999, was = shown >= 0.999
    shown = o
    const m = mesh.material as Material
    if (whole !== was) {
      // Laid over what is behind it by a share the blend holds; the pixel's own alpha is the bloom's tag and is left alone.
      m.transparent = !whole; m.blending = whole ? NoBlending : CustomBlending
      m.blendEquation = AddEquation; m.blendSrc = ConstantAlphaFactor; m.blendDst = OneMinusConstantAlphaFactor; m.blendSrcAlpha = ZeroFactor; m.blendDstAlpha = OneFactor
      m.needsUpdate = true
    }
    m.blendAlpha = o
  }
  return { object, fade, dispose: () => { metal.dispose(); plain?.dispose() }, stats: { draws: 1, triangles: shape.triangles } }
}
