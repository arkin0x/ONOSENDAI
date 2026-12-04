/**
 * waypointBeams.test.ts - SET WAYPOINT's beacon (scene/StarredChunkMarks.tsx; owner, 2026-12-03: "the light beam
 * needs to travel outward along all axes, not just Y+. It would be nice if the light beam had a subtle directional
 * animation, like particles traveling toward the chunk that you follow"):
 *
 * - six beams, one along each axis each way, from the chunk's middle, as one geometry (one draw);
 * - the specks: 16 on each beam in one points draw, travelling toward the chunk and round again, fading with
 *   distance from it and never popping in or out;
 * - the flow is ambient: its clock moving never wakes a still view (lib/frameGate.ts), so it runs at the idle rate.
 */

import { describe, expect, it } from 'vitest'
import { Mesh, MeshBasicMaterial, Points, Scene, PerspectiveCamera, BoxGeometry, Vector3 } from 'three'
import { BEACON_HEIGHT, BEAM_DIRS, BEAM_DISCARD_ALPHA, SIDE_BEAM_LIGHT, SIDE_BEAM_WIDTH, FLOW_PER_BEAM, FLOW_PERIOD_S, beamGeometry, flowAlpha, flowGeometry, flowMaterial, flowT } from '../StarredChunkMarks'
import { sceneStamp } from '../../lib/frameGate'
import { readFileSync } from 'node:fs'

describe('six beams', () => {
  it('one along each axis each way: +X, -X, +Y, -Y, +Z, -Z', () => {
    expect(BEAM_DIRS).toHaveLength(6)
    const seen = new Set(BEAM_DIRS.map((d) => d.join(',')))
    for (const d of ['1,0,0', '-1,0,0', '0,1,0', '0,-1,0', '0,0,1', '0,0,-1']) expect(seen.has(d)).toBe(true)
  })

  it('as one geometry, each beam from the middle out to its full length, its far end where uv.y is 1', () => {
    const g = beamGeometry(1, 1, BEACON_HEIGHT, 8)
    try {
      g.computeBoundingBox()
      const bb = g.boundingBox!
      for (const v of [bb.min.x, bb.min.y, bb.min.z]) expect(v).toBeCloseTo(-BEACON_HEIGHT, 3)
      for (const v of [bb.max.x, bb.max.y, bb.max.z]) expect(v).toBeCloseTo(BEACON_HEIGHT, 3)
      const pos = g.getAttribute('position'), uv = g.getAttribute('uv')
      const p = new Vector3()
      const ends = new Set<string>()
      for (let i = 0; i < pos.count; i++) {
        p.fromBufferAttribute(pos, i)
        const along = Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z))
        // The foot (uv.y 0) at the middle, the far end (uv.y 1) a beam's length out.
        if (uv.getY(i) === 0) expect(along).toBeLessThanOrEqual(1.0001)
        if (uv.getY(i) === 1) {
          expect(along).toBeCloseTo(BEACON_HEIGHT, 3)
          ends.add([p.x, p.y, p.z].map((c) => Math.round(c / BEACON_HEIGHT)).join(','))
        }
      }
      expect(ends.size).toBe(6)
    } finally { g.dispose() }
  })
})

describe('subtle on a phone', () => {
  it('the five beams other than the one going up are narrower and fainter, in the same one geometry', () => {
    const g = beamGeometry(2, 2, BEACON_HEIGHT, 8)
    try {
      const pos = g.getAttribute('position'), light = g.getAttribute('aLight')
      expect(light.count).toBe(pos.count)
      const p = new Vector3()
      let upR = 0, sideR = 0
      for (let i = 0; i < pos.count; i++) {
        p.fromBufferAttribute(pos, i)
        const ax = [Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)]
        const along = ax.indexOf(Math.max(...ax))
        if (ax[along] < 4) continue
        const r = Math.hypot(...ax.filter((_, k) => k !== along))
        if (along === 1 && p.y > 0) { upR = Math.max(upR, r); expect(light.getX(i)).toBe(1) }
        else { sideR = Math.max(sideR, r); expect(light.getX(i)).toBeCloseTo(SIDE_BEAM_LIGHT, 6) }
      }
      expect(sideR).toBeCloseTo(upR * SIDE_BEAM_WIDTH, 3)
    } finally { g.dispose() }
  })

  it('a beam\'s faintest pixels are not drawn, and the guided chunk\'s outline holds steady', () => {
    const src = readFileSync(new URL('../StarredChunkMarks.tsx', import.meta.url), 'utf8')
    expect(BEAM_DISCARD_ALPHA).toBeGreaterThan(0)
    expect(src).toContain('if (a < ${BEAM_DISCARD_ALPHA}) discard;')
    expect(src).not.toMatch(/lift = i === nr\.guided \? [^\n]*breath/)
    expect(src).toContain('const lift = 1')
  })
})

describe('the specks', () => {
  it('16 on each of the six beams, in one geometry, each starting somewhere along its beam', () => {
    const g = flowGeometry()
    try {
      const pos = g.getAttribute('position'), phase = g.getAttribute('aPhase')
      expect(pos.count).toBe(6 * FLOW_PER_BEAM)
      const per = new Map<string, number>()
      for (let i = 0; i < pos.count; i++) {
        const k = [pos.getX(i), pos.getY(i), pos.getZ(i)].join(',')
        per.set(k, (per.get(k) ?? 0) + 1)
        expect(phase.getX(i)).toBeGreaterThanOrEqual(0)
        expect(phase.getX(i)).toBeLessThan(1)
      }
      expect([...per.keys()].sort()).toEqual(BEAM_DIRS.map((d) => d.join(',')).sort())
      expect([...per.values()].every((n) => n === FLOW_PER_BEAM)).toBe(true)
    } finally { g.dispose() }
  })

  it('travel toward the chunk, and come round again from the far end once a trip', () => {
    const a = flowT(0.5, 0), b = flowT(0.5, 1), c = flowT(0.5, 2)
    expect(b).toBeLessThan(a)
    expect(c).toBeLessThan(b)
    expect(flowT(0.5, FLOW_PERIOD_S)).toBeCloseTo(a, 9)
    // Past the chunk it starts again at the far end.
    expect(flowT(0.01, 0.2 * FLOW_PERIOD_S)).toBeGreaterThan(0.75)
  })

  it('fade with distance from the chunk: dark at the far end, brightest near the chunk, out again in its last blocks', () => {
    expect(flowAlpha(1)).toBe(0)
    expect(flowAlpha(0)).toBe(0)
    expect(flowAlpha(0.2)).toBeGreaterThan(flowAlpha(0.5))
    expect(flowAlpha(0.5)).toBeGreaterThan(flowAlpha(0.8))
    expect(flowAlpha(0.08)).toBeGreaterThan(0.8)
    // No step anywhere: small moves change it a little.
    for (let t = 0; t < 0.985; t += 0.01) expect(Math.abs(flowAlpha(t + 0.01) - flowAlpha(t))).toBeLessThan(0.3)
  })
})

describe('the flow runs at the idle rate', () => {
  it('its clock moving does not change the scene\'s stamp; a change anything else makes still does', () => {
    const scene = new Scene()
    const camera = new PerspectiveCamera()
    const flow = flowMaterial('#fff1c2')
    const geo = flowGeometry()
    const box = new BoxGeometry()
    const plain = new MeshBasicMaterial({ transparent: true, opacity: 0.5 })
    scene.add(new Points(geo, flow), new Mesh(box, plain))
    scene.updateMatrixWorld(true)
    try {
      expect(flow.userData.ambient).toBe(true)
      const before = sceneStamp(scene, camera)
      flow.uniforms.uTime.value = 3.25
      flow.uniforms.uPxScale.value = 512
      expect(sceneStamp(scene, camera)).toBe(before)
      plain.opacity = 0.6
      expect(sceneStamp(scene, camera)).not.toBe(before)
    } finally { geo.dispose(); box.dispose(); flow.dispose(); plain.dispose() }
  })
})
