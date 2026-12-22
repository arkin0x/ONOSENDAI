/**
 * outside.ts - a ship seen from outside (scene/ships/ShipOutside.tsx: VIEW behind you, store/followView.ts), one entry a
 * kind. To change how a ship looks from outside, change its entry here and nothing else: `build` makes any three.js
 * object in the ship's own axes (the nose toward -Z, up +Y, a unit a cell), about the pilot's eye.
 *
 * The Skiff's is its item model (looks.ts), whose new hull is being designed (ships/shots/skiff-metal).
 */

import { BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, MeshLambertMaterial, type Object3D } from 'three'
import { FIRST_SHIP_BLOCKS, FIRST_SHIP_SEAT } from './look/firstShip'
import { shipLook } from './flight'
import { SKIFF } from './shipDef'
import './looks'

export interface ShipOutsideLook {
  build: () => { object: Object3D; dispose: () => void }
  /** How big it is drawn: 1 is a block a gibson. You are one gibson wide to the walls, whatever it is drawn at. */
  scale: number
  /** How far it reaches from the pilot's eye at scale 1, in cells: how far back the camera stands. */
  reach: number
  /** Where the engine glows, from the pilot's eye, in the ship's axes at scale 1, and how big. */
  engine: { at: readonly [number, number, number]; size: number }
}

/** The middle of the Skiff's blocks, which its item model is centred on, and the seat, in its own cells. */
function skiffSeat(): [number, number, number] {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (const b of FIRST_SHIP_BLOCKS) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], b[k]); hi[k] = Math.max(hi[k], b[k] + 1) }
  const mid = (k: number): number => (lo[k] + hi[k]) / 2
  // From the middle to the eye, in render axes (Z turned round, as the model's is).
  return [FIRST_SHIP_SEAT[0] + 0.5 - mid(0), FIRST_SHIP_SEAT[1] + 0.5 - mid(1), -(FIRST_SHIP_SEAT[2] + 0.5 - mid(2))]
}

const LOOKS: Record<string, ShipOutsideLook> = {
  [SKIFF.id]: {
    scale: 0.4,
    reach: 5,
    engine: { at: [0, -0.1, 3.4], size: 1.5 },
    build: () => {
      const made = shipLook(SKIFF.id).geometry!()
      const g = new BufferGeometry()
      g.setAttribute('position', new BufferAttribute(made.positions, 3))
      g.setAttribute('color', new BufferAttribute(made.colors, 3))
      g.setIndex(made.index)
      g.computeVertexNormals()
      const m = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide })
      const mesh = new Mesh(g, m)
      const [x, y, z] = skiffSeat()
      mesh.position.set(-x, -y, -z)
      const object = new Group()
      object.add(mesh)
      return { object, dispose: () => { g.dispose(); m.dispose() } }
    },
  },
}

export function shipOutside(id: string): ShipOutsideLook | null {
  return LOOKS[id] ?? null
}

/** How far the ship `id` is drawn from your eye, in cells: 0 for one with no outside. */
export function shipReach(id: string): number {
  const l = LOOKS[id]
  return l ? l.reach * l.scale : 0
}
