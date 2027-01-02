/**
 * triarchCockpit.ts - TRIARCH from the pilot's seat: the bridge round you (its console, its holograms, the canopy's
 * frame and roof) and the bow ahead, drawn in the eye's own space after the world (as every cockpit is:
 * look/cockpit.ts), rigid to the look: the ship points where you look. The eye is the design's, on the left seat at
 * avatar eye height (look.ts TRIARCH_EYE). Its display is on the screen (hud.ts).
 *
 * The model must have come (data.ts loadTriarch): until then it is empty.
 */

import { Group, Matrix4, Vector3, type Camera, type Mesh, type MeshBasicMaterial, type PerspectiveCamera, type WebGLRenderer } from 'three'
import type { Cockpit } from '../look/cockpit'
import { seatDepthClear, seatPartOrder } from '../look/seatDepth'
import type { ShipFlightState } from '../look/shipFlightState'
import { turnGun } from '../seatWeapon'
import type { TriarchLit } from './body'
import { triarchModule } from './data'
import { TRIARCH_EYE, TRIARCH_SCALE, TRIARCH_SEAT_FRAME } from './look'
import { triarchLit } from './triarchOutside'

export function buildTriarchCockpit(): Cockpit {
  const group = new Group()
  const mod = triarchModule()
  if (!mod) return { group, layout() { /* empty */ }, update() { /* empty */ }, stats: () => ({ draws: 0, triangles: 0 }), dispose() { /* empty */ } }
  const body = mod.buildTriarchBody('seat')
  const root = body.group
  root.matrixAutoUpdate = false
  // The bridge from the eye, framed as the approved pictures are (look.ts TRIARCH_SEAT_FRAME): the eye at the origin, the
  // design camera's own aim down the look, and its lens's angle whatever the game's lens is: a thing rigid to the
  // camera seen through a lens of another angle is the same thing drawn wider or narrower across the picture.
  const aimOf = new Matrix4(), shift = new Matrix4().makeTranslation(-TRIARCH_EYE[0], -TRIARCH_EYE[1], -TRIARCH_EYE[2])
  const ORIGIN = new Vector3(), UP = new Vector3(0, 1, 0), at = new Vector3()
  let framedFov = NaN, framedTall = false
  const frame = (fov: number, tall: boolean): void => {
    framedFov = fov; framedTall = tall
    const f = tall ? TRIARCH_SEAT_FRAME.tall : TRIARCH_SEAT_FRAME.wide
    const k = Math.tan((fov * Math.PI) / 360) / Math.tan((f.fov * Math.PI) / 360)
    aimOf.lookAt(ORIGIN, at.set(f.aim[0], f.aim[1], f.aim[2]), UP).invert()
    root.matrix.makeScale(TRIARCH_SCALE * k, TRIARCH_SCALE * k, TRIARCH_SCALE).multiply(aimOf).multiply(shift)
  }
  frame(TRIARCH_SEAT_FRAME.wide.fov, false)
  const eyeOf = new Map<Mesh, Matrix4>()
  const partOrder = seatPartOrder()
  let order = 0
  const place = (): void => {
    root.matrixWorldNeedsUpdate = true
    root.updateMatrixWorld(true)
    root.traverse((o) => {
      const m = o as Mesh
      if (!m.isMesh) return
      if (!eyeOf.has(m)) {
        eyeOf.set(m, new Matrix4())
        m.frustumCulled = false
        // After the world's see-through things, so they stay behind the bridge (look/seatDepth.ts).
        m.renderOrder = partOrder(m, order++)
        m.onBeforeRender = (_r: WebGLRenderer, _s, camera: Camera) => {
          // The lens changed (a phone turned, the angle set): framed again for it, every part placed again.
          const lens = camera as PerspectiveCamera
          if (lens.isPerspectiveCamera && (lens.fov !== framedFov || (lens.aspect < 1) !== framedTall)) { frame(lens.fov, lens.aspect < 1); place() }
          m.matrixWorld.multiplyMatrices(camera.matrixWorld, eyeOf.get(m)!)
        }
      }
      eyeOf.get(m)!.copy(m.matrixWorld)
    })
  }
  const clear = seatDepthClear()
  group.add(clear)
  group.add(root)
  // Kept out of the scene's own update: the parts' places are worked out here, from the eye.
  group.matrixAutoUpdate = false
  group.updateMatrixWorld = () => undefined
  place()
  const lit: TriarchLit = { on: false, power: 0, burn: 0, gun: 0, prism: 0 }
  let gunWas = 0
  return {
    group,
    layout() { /* its display lays itself out on the screen (hud.ts) */ },
    update(_state: ShipFlightState, _dt: number, still: boolean) {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
      // The chain gun turns on while you sit, seen or not (seatWeapon.ts turnGun keeps its own time).
      turnGun(now)
      body.update(triarchLit(lit, now), now, still)
      // The barrels turned: their place from the eye again.
      if (lit.gun !== gunWas) { gunWas = lit.gun; place() }
    },
    stats() {
      let triangles = 0
      for (const m of eyeOf.keys()) if (m.visible) triangles += m.geometry.getAttribute('position').count / 3
      return { draws: [...eyeOf.keys()].filter((m) => m.visible).length, triangles }
    },
    dispose() { body.dispose(); clear.geometry.dispose(); (clear.material as MeshBasicMaterial).dispose(); group.clear() },
  }
}
