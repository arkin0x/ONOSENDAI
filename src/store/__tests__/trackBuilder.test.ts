/**
 * trackBuilder.test.ts - the track builder's flow (store/trackBuilder.ts), as a player drives it: a new track is its
 * start gate; a palette piece picked shows as the ghost and is placed with a second pick or PLACE; FLIP and MIRROR
 * apply only where the piece takes them; UNDO steps back; a placed piece picked is replaced in place; near the start the
 * builder offers a close, and placing it closes the track. Nothing drawn, stored on a relay or sent.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { ghostSteps, resetTrackBuilderForTest, trackBuilder, useTrackBuilder } from '../trackBuilder'
import { ghostMaterial, trackUniforms } from '../../lib/track/mesh'

const S = () => useTrackBuilder.getState()

describe('building a track', () => {
  beforeEach(() => resetTrackBuilderForTest())

  it('starts with the gate alone, the first road piece picked, forward', () => {
    trackBuilder.newTrack('hornet')
    expect(S().build?.steps).toEqual([])
    expect(S().laid?.course.placed[0].def.id).toBe('GATE')
    expect(S().item).toBe('ST-64')
    expect(S().flip).toBe(false)
    expect(ghostSteps()).toEqual([{ id: 'ST-64' }])
  })

  it('places a piece with PLACE, or by picking it twice', () => {
    trackBuilder.newTrack('hornet')
    trackBuilder.pickItem('ST-512')
    trackBuilder.place()
    trackBuilder.pickItem('ST-256')
    trackBuilder.pickItem('ST-256')
    expect(S().build?.steps).toEqual([{ id: 'ST-512' }, { id: 'ST-256' }])
    expect(S().laid?.course.placed).toHaveLength(3)
  })

  it('flips and mirrors only a piece that takes it, and UNDO takes the last piece off', () => {
    trackBuilder.newTrack('hornet')
    trackBuilder.pickGroup('turns')
    trackBuilder.pickItem('CV-128-90')
    trackBuilder.toggleFlip()
    trackBuilder.toggleMirror()
    expect(ghostSteps()).toEqual([{ id: 'CV-128-90', flip: true, mirror: true }])
    trackBuilder.place()
    trackBuilder.pickGroup('hills')
    trackBuilder.pickItem('JUMP-10')
    trackBuilder.toggleFlip()
    expect(S().flip).toBe(false)
    trackBuilder.undo()
    expect(S().build?.steps).toEqual([])
  })

  it('replaces a picked piece in place, the pieces after it laid on again', () => {
    trackBuilder.newTrack('hornet')
    for (const id of ['ST-512', 'ST-128', 'ST-256']) { trackBuilder.pickItem(id); trackBuilder.place() }
    trackBuilder.pickStep(1)
    trackBuilder.pickGroup('turns')
    trackBuilder.pickItem('CV-128-90')
    trackBuilder.place()
    expect(S().build?.steps.map((q) => q.id)).toEqual(['ST-512', 'CV-128-90', 'ST-256'])
    expect(S().cursor).toBeNull()
    trackBuilder.undo()
    expect(S().build?.steps.map((q) => q.id)).toEqual(['ST-512', 'ST-128', 'ST-256'])
  })

  it('offers a close near the start, and placing it closes the track', () => {
    trackBuilder.newTrack('hornet')
    for (const [id, g] of [['ST-512', 'road'], ['CV-128-90', 'turns'], ['ST-256', 'road'], ['CV-128-90', 'turns'], ['ST-512', 'road'], ['ST-128', 'road'], ['CV-128-90', 'turns'], ['ST-256', 'road']] as const) {
      trackBuilder.pickGroup(g); trackBuilder.pickItem(id); trackBuilder.place()
    }
    expect(S().close?.near).toBe(true)
    expect(S().close?.options.length).toBeGreaterThan(0)
    trackBuilder.pickGroup('close')
    trackBuilder.place()
    expect(S().close?.closed).toBe(true)
    expect(S().laid?.course.closed).toBe(true)
    expect(S().build!.steps.length + 1).toBeGreaterThanOrEqual(10)
  })

  it('reads a track back from its text', () => {
    trackBuilder.newTrack('hover')
    trackBuilder.pickItem('HV-ST-1024'); trackBuilder.place()
    const text = trackBuilder.text()
    resetTrackBuilderForTest()
    expect(trackBuilder.load(text)).toBeNull()
    expect(S().build?.kit).toBe('hover')
    expect(S().build?.steps).toEqual([{ id: 'HV-ST-1024' }])
    expect(trackBuilder.load('nonsense')).toBe('NOT A TRACK')
  })
})

describe('the ghost', () => {
  it('is the kit road drawn see-through', () => {
    const m = ghostMaterial(trackUniforms(), '#8ff7ff')
    expect(m.transparent).toBe(true)
    expect(m.fragmentShader).toContain('uniform float uGhost;')
    expect(m.fragmentShader).toContain('gl_FragColor = vec4(gc * a, a);')
    expect(m.fragmentShader).not.toContain('gl_FragColor = vec4(col, 1.0);')
  })
})

describe('the glass tubes', () => {
  beforeEach(() => resetTrackBuilderForTest())

  it('starts at the glass gate, and ROLL turns a tube round its ring a step at a time', () => {
    trackBuilder.newTrack('glass')
    expect(S().laid?.course.placed[0].def.id).toBe('GT-GATE')
    trackBuilder.pickGroup('turns')
    trackBuilder.pickItem('GT-CV-128-90')
    trackBuilder.stepRoll()
    trackBuilder.stepRoll()
    expect(ghostSteps()).toEqual([{ id: 'GT-CV-128-90', roll: 90 }])
    trackBuilder.stepRoll(-1)
    expect(S().roll).toBe(45)
    trackBuilder.place()
    expect(S().build?.steps).toEqual([{ id: 'GT-CV-128-90', roll: 45 }])
    // A new pick starts unrolled.
    trackBuilder.pickItem('GT-CV-64-90')
    expect(S().roll).toBe(0)
  })

  it('has no roll on the Hornet\'s road', () => {
    trackBuilder.newTrack('hornet')
    trackBuilder.pickItem('ST-512')
    trackBuilder.stepRoll()
    expect(S().roll).toBe(0)
    expect(ghostSteps()).toEqual([{ id: 'ST-512' }])
  })
})
