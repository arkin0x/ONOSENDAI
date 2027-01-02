/**
 * triarchOutside.ts - TRIARCH seen from outside (lib/ships/outside.ts; scene/ships/ShipOutside.tsx places and turns
 * it): the whole ship (body.ts) built about the pilot's place on its long axis (look.ts TRIARCH_PIVOT), its sapphire
 * lines and its four exhausts answering the throttle, its violet plumes the overboost, its chain gun's barrels turning
 * and its PRISM crystals flaring as they fire.
 *
 * The model must have come (data.ts loadTriarch): until then it is empty.
 */

import { Group, type Mesh, type Object3D } from 'three'
import { shipFlight } from '../flight'
import { materialsFade } from '../hornet/hornetOutside'
import { lessMotion } from '../look/outsideKit'
import { seatGun, turnGun } from '../seatWeapon'
import { TRIARCH } from '../shipDef'
import type { TriarchLit } from './body'
import { triarchModule } from './data'
import { TRIARCH_PIVOT, TRIARCH_SCALE } from './look'
import { prismGlow } from './prism'

const FULL = Math.max(...TRIARCH.steps)

/** The flight as its lights read it: written into `lit`. */
export function triarchLit(lit: TriarchLit, now: number): TriarchLit {
  lit.on = shipFlight.seated
  lit.power = FULL > 0 ? Math.min(1, Math.max(0, shipFlight.asked) / FULL) : 0
  lit.burn = shipFlight.burn
  lit.gun = seatGun.angle
  lit.prism = prismGlow(now)
  return lit
}

/** Build the ship seen from outside. `lite`: the light ship, for a gravity well's reflection: its hull, pods and engines alone. */
export function buildTriarchOutside(opts: { lite?: boolean } = {}): { object: Object3D; fade: (opacity: number) => void; dispose: () => void; stats: { draws: number; triangles: number } } {
  const mod = triarchModule()
  const object = new Group()
  if (!mod) return { object, fade: () => undefined, dispose: () => undefined, stats: { draws: 0, triangles: 0 } }
  const body = mod.buildTriarchBody(opts.lite ? 'lite' : 'outside')
  body.group.scale.setScalar(TRIARCH_SCALE)
  body.group.position.set(-TRIARCH_PIVOT[0] * TRIARCH_SCALE, -TRIARCH_PIVOT[1] * TRIARCH_SCALE, -TRIARCH_PIVOT[2] * TRIARCH_SCALE)
  object.add(body.group)
  // Its lights follow the flight: asked once a frame, from its first part drawn.
  const first = body.group.children.find((c) => (c as Mesh).isMesh) as Mesh | undefined
  const lit: TriarchLit = { on: false, power: 0, burn: 0, gun: 0, prism: 0 }
  let still = lessMotion(), asked = 0
  if (first) {
    first.onBeforeRender = () => {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
      if (now - asked > 2000) { asked = now; still = lessMotion() }
      // Only the ship you fly has your gun's turn (seatWeapon.ts turnGun keeps its own time).
      if (!opts.lite) turnGun(now)
      body.update(triarchLit(lit, now), now, still)
    }
  }
  const fade = materialsFade(() => body.materials)
  return { object, fade, dispose: () => body.dispose(), stats: body.stats }
}
