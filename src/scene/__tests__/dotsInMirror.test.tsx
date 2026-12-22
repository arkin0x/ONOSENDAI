/**
 * dotsInMirror.test.tsx - the field's dots take the size of the picture they are drawn in, as every other point does.
 *
 * They are sized in the screen's pixels, up to 7.5 of them for the ones round you. A gravity well's reflection is drawn
 * into faces of 96 or 128 pixels (scene/wellMirror.ts): at that size they ran together into a disc several times your
 * own size, and you were behind it. wellMirror.ts writes how much smaller its picture is into pointDisc.ts discView for
 * just that draw (wellMirror.test.ts), so the field has to read that very uniform, and use it.
 */
import { afterEach, expect, it } from 'vitest'
import { createElement } from 'react'
import type { Object3D, Points, ShaderMaterial } from 'three'
import { VOLUME_RADIUS, VOLUME_SIZE, type TerrainVolume } from '../../hooks/useTerrainVolume'
import type { ViewWindow } from '../../hooks/useViewWindow'
import { useCyberspace } from '../../store/useCyberspace'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { discView } from '../pointDisc'
import { ShaderPointField } from '../ShaderPointField'

;(globalThis as { window?: unknown }).window ??= globalThis

let root: R3fRoot | null = null
afterEach(async () => { await root?.unmount(); root = null })

it("the field's dots shrink with the picture: they read the reflection's own share of the screen", async () => {
  const s = useCyberspace.getState()
  const volume: TerrainVolume = { values: new Uint8Array(VOLUME_SIZE ** 3).fill(8), radius: VOLUME_RADIUS, centre: s.anchor, axes: s.axes(), scaleExp: 0 }
  root = await r3fRoot()
  await root.render(createElement(ShaderPointField, { volume, win: { right: 0, up: 0, out: 0 } as ViewWindow }))
  await root.frame()
  let points: Points | null = null
  root.state().scene.traverse((o: Object3D) => { if ((o as Points).isPoints) points = o as Points })
  const mat = points!.material as ShaderMaterial
  expect(mat.uniforms.uViewShare).toBe(discView)
  expect(mat.vertexShader).toMatch(/vPx \* uViewShare/)
})
