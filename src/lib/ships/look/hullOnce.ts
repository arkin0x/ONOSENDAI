/**
 * hullOnce.ts - a ship's hull seen from its seat, drawn so that each pixel is shaded once.
 *
 * A hull folds over itself: from the Skiff's seat its metal covers 0.45 of a phone's screen and was shaded 1.86 screens'
 * worth, up to twelve deep, and it is the dearest shader in the app. So its depth goes down first, with a shader that
 * does nothing, and then its colour, which the depth lets through only where it is the nearest. The picture is the same
 * one (scripts/skiff-look-shots.mjs ONLY=once-* compares every pixel); it costs one more draw of the hull's triangles.
 *
 * For any ship's cockpit, whatever its hull's ShaderMaterial. Not for one seen from outside: at the distance it is
 * followed from, it covers under a hundredth of the screen, and the second draw would cost more than it saves.
 */

import { Mesh, ShaderMaterial, type WebGLRenderer } from 'three'

/** The hull's place is worked out by two programs, and has to come out the same in both. */
const SAME = 'invariant gl_Position;\n'

export interface HullOnce {
  /** Add it beside the hull; it is drawn just before it. It clears the depth of the world first. */
  depth: Mesh
  /** Give the hull this material, now and whenever it changes. */
  wear(material: ShaderMaterial): void
  /** Whether the hull is drawn at all. */
  show(on: boolean): void
  dispose(): void
}

/** Draw `hull` (its geometry and order set) depth first. It is drawn over the world, so the depth so far is forgotten before it. */
export function hullOnce(hull: Mesh): HullOnce {
  const depth = new Mesh(hull.geometry)
  depth.name = 'hull-depth'
  depth.frustumCulled = hull.frustumCulled
  depth.matrixAutoUpdate = hull.matrixAutoUpdate
  depth.renderOrder = hull.renderOrder - 0.5
  // The mask is opened first: whatever drew last may have left depth writes off, and a clear with them off clears nothing.
  depth.onBeforeRender = (renderer: WebGLRenderer) => { renderer.state.buffers.depth.setMask(true); renderer.clearDepth() }
  let worn: ShaderMaterial | null = null
  const wear = (material: ShaderMaterial): void => {
    worn?.dispose()
    if (!material.vertexShader.startsWith(SAME)) { material.vertexShader = SAME + material.vertexShader; material.needsUpdate = true }
    worn = new ShaderMaterial({
      vertexShader: material.vertexShader,
      fragmentShader: 'void main() { gl_FragColor = vec4(0.0); }',
      defines: material.defines,
      side: material.side,
      // In the hull's own list, so that it comes just before it.
      transparent: material.transparent, forceSinglePass: true, colorWrite: false,
      // A hair behind the hull, so that no rounding ever hides a pixel of it. The hull writes its own depth over it.
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
    })
    worn.uniforms = material.uniforms
    depth.material = worn
    hull.material = material
  }
  wear(hull.material as ShaderMaterial)
  return {
    depth,
    wear,
    show: (on) => { hull.visible = depth.visible = on },
    dispose: () => { worn?.dispose(); worn = null },
  }
}
