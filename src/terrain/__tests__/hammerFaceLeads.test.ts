/**
 * hammerFaceLeads.test.ts - the Hammer meets the block with its striking face, the hook behind (owner, 2026-12-26: "the
 * hammer needs to be rotated 180° around the handle axis ... its facing the wrong way"). The held tool's pose is
 * built as terrain/HeldCompiler.tsx builds it: the pose's place and turn (Euler ZXY: -pitch, yaw, roll) on the pivot,
 * the model under it at MODEL_SCALE with its grip on the pivot. At the blow, in the smash and in every quick hit, the
 * line from its hook to its striking face points away from you and down, toward the block; in the smash and the
 * overhead hit the head is moving that way too, the face leading. Turned the old way round, every one of these fails.
 */

import { Euler, Matrix4, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { DEFAULT_HAMMER_HOLD } from '../../lib/blueprint/defaultHammerModel'
import { HIT_IMPACT_MS, HIT_SWINGS, POSE_IMPACT, POSE_WINDUP, hitPose, mixPose, newPose, type HammerPose } from '../../lib/blueprint/hammerAnim'

// As in HeldCompiler.tsx.
const FOV = 50, MODEL_SCALE = 1 / 8, COLUMN = 1.15
const HALF_TAN = Math.tan((FOV * Math.PI) / 360)
const { gripY, headY, faceX, hookX } = DEFAULT_HAMMER_HOLD

/** A point of the model (its own units) where the pose puts it, on a screen `aspect` wide. */
function at(pose: HammerPose, x: number, y: number, aspect: number): Vector3 {
  const halfH = HALF_TAN * pose.depth
  const px = pose.x * halfH * Math.min(aspect, COLUMN) * (1 - pose.wide) + (aspect - pose.x) * halfH * pose.wide
  const m = new Matrix4().makeRotationFromEuler(new Euler(-pose.pitch, pose.yaw, pose.roll, 'ZXY')).setPosition(px, pose.y * halfH, -pose.depth)
  return new Vector3(x * MODEL_SCALE, (y - gripY) * MODEL_SCALE, 0).applyMatrix4(m)
}

/** The head's way of moving from pose `a` to pose `b`, and its hook-to-face line at `b`, both of length one. */
function ways(a: HammerPose, b: HammerPose, aspect: number): { moving: Vector3; facing: Vector3 } {
  const mid = (faceX + hookX) / 2
  const moving = at(b, mid, headY, aspect).sub(at(a, mid, headY, aspect)).normalize()
  const facing = at(b, faceX, headY, aspect).sub(at(b, hookX, headY, aspect)).normalize()
  return { moving, facing }
}
const AWAY = new Vector3(0, 0, -1), DOWN = new Vector3(0, -1, 0)

describe('the Hammer strikes with its face', () => {
  for (const aspect of [390 / 844, 1440 / 900]) {
    const tag = `(aspect ${aspect.toFixed(2)})`
    it(`the smash: the face leads the head down onto the block, the hook trailing ${tag}`, () => {
      const { moving, facing } = ways(mixPose(POSE_WINDUP, POSE_IMPACT, 0.9, newPose()), mixPose(POSE_WINDUP, POSE_IMPACT, 1, newPose()), aspect)
      expect(moving.dot(facing)).toBeGreaterThan(0.9)
      expect(facing.dot(AWAY)).toBeGreaterThan(0.4)
      expect(facing.dot(DOWN)).toBeGreaterThan(0.4)
    })
    HIT_SWINGS.forEach((swing, variant) => {
      it(`the quick hit "${swing.name}": at the blow the face is toward the block, away from you and down ${tag}`, () => {
        const clock = { at: 0, variant, from: null }
        const { moving, facing } = ways(hitPose(HIT_IMPACT_MS - 20, clock, false, newPose()), hitPose(HIT_IMPACT_MS - 1, clock, false, newPose()), aspect)
        expect(facing.dot(AWAY)).toBeGreaterThan(0.4)
        expect(facing.dot(DOWN)).toBeGreaterThan(0.4)
        // The overhead hit comes down as the smash does: its face leads. (The others come in from a side, or up from
        // below, so their way of moving is across the face or up the back of the head; the face still meets the block.)
        if (swing.name === 'overhead') expect(moving.dot(facing)).toBeGreaterThan(0.9)
      })
    })
  }
})
