/**
 * swarmJoystick.test.ts - the swarm pod's held stick as built: light enough to hold all day, its parts moving the way
 * the look says, and seated at a right hand's wrist angle (owner, 2026-12-17: the trigger "toward the reticle", the
 * stick "angled so we can see the trigger", never "an awkward 90deg tilt toward the center").
 */

import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { JOY_WRIST, makeJoystick, seatPoint, seatQuaternion, BUTTON_AT, TRIGGER_AT, WARN_AT } from '../swarmJoystick'
import { LEVER_ON, LID_OPEN, PRESS_DEPTH, TRIGGER_PULL, newLook } from '../../lib/swarm/joystickLook'
import { POD_LIFTED, POD_REST } from '../../lib/swarm/panelPose'

const D = Math.PI / 180
/** A direction of the stick's own axes as the camera sees it, the hold at `pose`. */
function seen(v: [number, number, number], pose = POD_REST): THREE.Vector3 {
  const hold = new THREE.Quaternion().setFromEuler(new THREE.Euler(pose.pitch, pose.yaw, pose.roll, 'XYZ'))
  return new THREE.Vector3(...v).applyQuaternion(seatQuaternion(POD_REST, new THREE.Quaternion())).applyQuaternion(hold)
}

describe('the held stick (terrain/swarmJoystick.ts)', () => {
  it('is light: under 4,000 triangles in at most 16 draws', () => {
    const j = makeJoystick()
    expect(j.stats.triangles).toBeLessThan(4000)
    expect(j.stats.draws).toBeLessThanOrEqual(16)
    let meshes = 0, tris = 0
    j.root.traverse((o) => {
      if (o instanceof THREE.Sprite) meshes++
      else if (o instanceof THREE.Mesh) { meshes++; const g = o.geometry as THREE.BufferGeometry; tris += (g.index ? g.index.count : g.getAttribute('position').count) / 3 }
    })
    expect(meshes).toBe(j.stats.draws)
    expect(tris).toBe(j.stats.triangles)
    j.dispose()
  })

  it('moves with its look: the lid up, the lever forward, the button down, the trigger back, the bar grown', () => {
    const j = makeJoystick()
    const by = (test: (o: THREE.Object3D) => boolean): THREE.Object3D[] => { const out: THREE.Object3D[] = []; j.model.traverse((o) => { if (test(o)) out.push(o) }); return out }
    const before = by((o) => o.type === 'Group').map((g) => [g.rotation.x, g.position.y])
    j.apply({ ...newLook(), lid: LID_OPEN, lever: LEVER_ON, press: PRESS_DEPTH, trigger: TRIGGER_PULL, fill: 0.5, warn: 1, button: 1, lamp0: 1, lamp1: 1, lamp2: 1 })
    const after = by((o) => o.type === 'Group').map((g) => [g.rotation.x, g.position.y])
    const turned = after.map((a, i) => a[0] - before[i][0]).filter((d) => Math.abs(d) > 1e-6).sort((a, b) => a - b)
    // The trigger's pull, the lever's flip and the lid's swing, each about its own pin.
    expect(turned).toHaveLength(3)
    expect(turned[0]).toBeCloseTo(TRIGGER_PULL)
    expect(turned[2]).toBeCloseTo(LID_OPEN)
    const sunk = after.map((a, i) => a[1] - before[i][1]).filter((d) => Math.abs(d) > 1e-6)
    expect(sunk).toHaveLength(1)
    expect(sunk[0]).toBeCloseTo(-PRESS_DEPTH)
    // The bar: shown, half its length.
    const fills = by((o) => o instanceof THREE.Mesh && (o.material as THREE.Material).type === 'MeshBasicMaterial' && o.scale.z !== 1)
    expect(fills.length).toBe(2)
    j.apply(newLook())
    expect(fills.every((f) => !f.visible)).toBe(true)
    j.dispose()
  })

  it('the wrist: turned 20 to 35 degrees toward the middle, the trigger toward the reticle, the top face toward you', () => {
    expect(JOY_WRIST.yaw).toBeGreaterThanOrEqual(20)
    expect(JOY_WRIST.yaw).toBeLessThanOrEqual(35)
    // The trigger's side: into the screen, and left, toward the middle (the stick is on the right).
    const front = seen([0, 0, 1])
    expect(front.z).toBeLessThan(-0.7)
    expect(front.x).toBeLessThan(0)
    expect(Math.atan2(-front.x, -front.z) / D).toBeGreaterThan(15)
    expect(Math.atan2(-front.x, -front.z) / D).toBeLessThan(40)
    // Its top: up, tipped toward you, so the cover, the light and the button read.
    const up = seen([0, 1, 0])
    expect(up.y).toBeGreaterThan(0.8)
    expect(up.z).toBeGreaterThan(0)
    // Its bar's flank: toward the middle of the screen, and partly toward you.
    const flank = seen([1, 0, 0])
    expect(flank.x).toBeLessThan(0)
    expect(flank.z).toBeGreaterThan(0.3)
    // Lifted (LAUNCH held), the hold tips it more toward you: the top face reads more, the trigger's side still forward.
    expect(seen([0, 1, 0], POD_LIFTED).z).toBeGreaterThan(up.z)
    expect(seen([0, 0, 1], POD_LIFTED).z).toBeLessThan(-0.5)
  })

  it('its spots are its own points, seated: the button nearer you than the light, the trigger below the head', () => {
    const hold = new THREE.Quaternion().setFromEuler(new THREE.Euler(POD_REST.pitch, POD_REST.yaw, POD_REST.roll, 'XYZ'))
    const at = (p: readonly [number, number, number]): THREE.Vector3 => new THREE.Vector3(...seatPoint(p)).applyQuaternion(hold)
    expect(at(BUTTON_AT).z).toBeGreaterThan(at(WARN_AT).z)
    expect(at(TRIGGER_AT).y).toBeLessThan(at(BUTTON_AT).y)
  })
})
