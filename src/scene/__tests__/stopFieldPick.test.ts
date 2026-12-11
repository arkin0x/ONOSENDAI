/**
 * stopFieldPick.test.ts - which dot of the hyperjump cloud a tap means (StopField nearestDot), with something else
 * under the tap in front of the dots.
 *
 * - The dot nearest the ray wins, not the one nearest the camera.
 * - A solid thing in front (the Earth occluder) ends the dots: those behind it are not tappable.
 * - A city piece's or placed shard's tap target in front (TapTarget yieldsToStops) does not: it has left the tap to
 *   the block it stands round.
 * - Any other tap target in front (an avatar, a chest) ends the dots, as on v2.
 */
import { describe, expect, it } from 'vitest'
import type { Object3D } from 'three'
import { nearestDot } from '../StopField'

const cloud = { userData: {} } as unknown as Object3D
const other = (userData: Record<string, unknown>): Object3D => ({ userData } as unknown as Object3D)
const dot = (index: number, distanceToRay: number) => ({ object: cloud, index, distanceToRay })

describe('nearestDot', () => {
  it('the dot nearest the ray, not the nearest the camera', () => {
    expect(nearestDot([dot(1, 0.5), dot(2, 0.1), dot(3, 0.3)], cloud)).toBe(2)
  })

  it('a solid thing in front ends the dots', () => {
    expect(nearestDot([dot(1, 0.5), { object: other({}), index: undefined, distanceToRay: undefined }, dot(2, 0.1)], cloud)).toBe(1)
    expect(nearestDot([{ object: other({}), index: undefined, distanceToRay: undefined }, dot(2, 0.1)], cloud)).toBeUndefined()
  })

  it("a shard's tap target in front (yieldsToStops) does not: the dots behind it are read", () => {
    const shard = other({ tapJudge: () => null, yieldsToStops: true })
    expect(nearestDot([{ object: shard, index: undefined, distanceToRay: undefined }, dot(4, 0.2)], cloud)).toBe(4)
  })

  it('an avatar\'s or a chest\'s tap target in front still ends them', () => {
    const avatar = other({ tapJudge: () => null, yieldsToStops: false })
    expect(nearestDot([{ object: avatar, index: undefined, distanceToRay: undefined }, dot(4, 0.2)], cloud)).toBeUndefined()
  })
})
