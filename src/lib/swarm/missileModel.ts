/**
 * missileModel.ts - the Missile blueprint card's prize (owner, 2026-12-17: "i'd like the missile's model to be shown
 * as the prize (but x50)"): the dart the swarm fires (dartShape.ts), in its own colours, stood nose up as the recipe's
 * column stands, for the card's pictures (lib/blueprint/prizeViews.ts geometryImages). Its count is the card's PRIZE
 * line, "50 Missiles" (gameCard.ts gamePrizeName, from MISSILE_COUNT), as the Quarry Charge's says "7 Quarry Charges".
 *
 * The Missile Battery has a model of its own (lib/blueprint/batteryModel.ts).
 */

import { DART_BODY, DART_FIN, DART_TIP, dartTriangles } from './dartShape'

const srgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.replace('#', ''), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

/**
 * The dart as a prize geometry, in render axes (three.js, as ShardMesh's shardGeometry gives them): its +z forward
 * turned to +Y, nose up (world (x, y, z) from the dart's (x, z, -y), a turn, never a mirror), each corner coloured by
 * its part (sRGB 0..1, as a shard's face colours are).
 */
export function missileGeometry(): { positions: Float32Array; colors: Float32Array; index: number[] } {
  const { pos, part } = dartTriangles()
  const n = part.length
  const positions = new Float32Array(n * 3), colors = new Float32Array(n * 3)
  const body = srgb(DART_BODY), fin = srgb(DART_FIN), tip = srgb(DART_TIP)
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]
    // World (x, z, -y); render is world with Z negated (prizeViews renderToWorld): (x, z, y).
    positions[i * 3] = x; positions[i * 3 + 1] = z; positions[i * 3 + 2] = y
    const c = part[i] > 0.75 ? tip : part[i] > 0.25 ? fin : body
    colors[i * 3] = c[0]; colors[i * 3 + 1] = c[1]; colors[i * 3 + 2] = c[2]
  }
  return { positions, colors, index: Array.from({ length: n }, (_, i) => i) }
}
