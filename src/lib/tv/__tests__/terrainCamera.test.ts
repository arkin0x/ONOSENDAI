/**
 * terrainCamera.test.ts - Cyberspace TV's TERRAIN camera (lib/tv/terrainCamera.ts,
 * scene/tvTerrainCamera.ts) and the cutaway its blocks wear
 * (terrain/terrainMaterial.ts).
 *
 * - A shot's plan: the establishing orbit unless it follows straight on,
 *   first person only on long shots, clear of the opening and the end.
 * - The blocks along a ray, through any axes: how far the arm may go, and
 *   whether blocks hide the avatar; a chunk not read is open.
 * - The rig: the establishing orbit ends behind the way the avatar goes;
 *   the arm comes in at a wall behind and never under 1 block; first person
 *   only where the way ahead is open; the cutaway fades in when the view is
 *   hidden, holds, fades out, and is off off TERRAIN.
 * - The cutaway lives only in TV's program: the viewer's field shader is as
 *   it was.
 */

import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import {
  CHASE_FAR, CHASE_MIN, CUT_END, CUT_FLOOR, CUT_KEEP, CUT_RADIUS, CUT_SOFT, CUT_FADE_MS, CUT_HOLD_MS, CutawayFade, ESTABLISH_S, FIRST_MIN_SHOT_S, armLength, chaseDirection, march,
  moveHeading, newVoxelFrame, setVoxelFrame, sightBlocked, terrainCameraFor, terrainPhase, turnToward, type TvVoxels,
} from '../terrainCamera'
import { idx } from '../../terrain/coords'
import type { Position, ViewAxes } from '../../space'
import { idFraction, type Framing } from '../director'
import { cutShare } from '../../../game/occlusion'
import { TvTerrainRig, tvCutaway, type TerrainRigInput } from '../../../scene/tvTerrainCamera'
import { makeTerrainMaterial } from '../../../terrain/terrainMaterial'

const ROCK = 1
const UP: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
/** A turned compass: render x along -z, render z along +x. */
const TURNED: ViewAxes = { right: { axis: 'z', dir: -1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'x', dir: 1 } }
const CORNER = { x: 1000n * 32n, y: 2000n * 32n, z: 3000n * 32n, plane: 0 }
/** The avatar in the middle chunk, at local (48, 48, 48). */
const CELL: Position = { x: CORNER.x + 48n, y: CORNER.y + 48n, z: CORNER.z + 48n }

/** 27 empty chunks, every one read. */
function emptyVoxels(): TvVoxels {
  return { corner: CORNER, cells: Array.from({ length: 27 }, () => new Uint8Array(32768)) }
}

/** Fill a block at cyberspace offset (dx, dy, dz) from the avatar's cell. */
function put(v: TvVoxels, dx: number, dy: number, dz: number, id = ROCK): void {
  const lx = 48 + dx, ly = 48 + dy, lz = 48 + dz
  const c = v.cells[(lx >> 5) + 3 * (ly >> 5) + 9 * (lz >> 5)] as Uint8Array
  c[idx(lx & 31, ly & 31, lz & 31)] = id
}

/** The ground: a floor of rock under the avatar's feet, everywhere in reach. */
function floor(v: TvVoxels): void {
  for (let dz = -20; dz <= 20; dz++) for (let dx = -20; dx <= 20; dx++) put(v, dx, -1, dz)
}

function frameFor(v: TvVoxels, axes = UP) {
  return setVoxelFrame(newVoxelFrame(), v, CELL, 0, [0, 0, 0], axes)
}

describe('a TERRAIN shot\'s camera plan', () => {
  it('opens on the establishing orbit unless it follows straight on, then chases', () => {
    const cam = terrainCameraFor({ id: 'a'.repeat(64), length: 10 }, false)
    expect(cam.mode).toBe('chase')
    expect(terrainPhase(cam, 0.1)).toBe('establish')
    expect(terrainPhase(cam, ESTABLISH_S + 0.01)).toBe('chase')
    expect(terrainPhase(terrainCameraFor({ id: 'a'.repeat(64), length: 10 }, true), 0.1)).toBe('chase')
    expect(terrainPhase({ mode: 'orbit' }, 5)).toBe('orbit')
  })

  it('plays first person only on long shots, in the middle, the same every time', () => {
    let some = 0
    for (let n = 0; n < 400; n++) {
      const id = (n * 2654435761 >>> 0).toString(16).padStart(8, '0').repeat(8)
      expect(terrainCameraFor({ id, length: FIRST_MIN_SHOT_S - 1 }, false).firstPerson).toBeNull()
      const cam = terrainCameraFor({ id, length: 45 }, false)
      expect(terrainCameraFor({ id, length: 45 }, false)).toEqual(cam)
      if (!cam.firstPerson) continue
      some++
      const [from, to] = cam.firstPerson
      expect(from).toBeGreaterThan(ESTABLISH_S)
      expect(to).toBeLessThanOrEqual(45 - 5)
      expect(to - from).toBeGreaterThanOrEqual(4)
      expect(terrainPhase(cam, (from + to) / 2)).toBe('first')
    }
    // About FIRST_SHARE of long shots.
    expect(some).toBeGreaterThan(80)
    expect(some).toBeLessThan(200)
  })
})

describe('the blocks along a ray', () => {
  it('stops at the first block, through a turned compass too, and starts inside one at 0', () => {
    const v = emptyVoxels()
    put(v, 0, 0, 3)
    // Default axes: render +z is cyberspace +z.
    expect(march(frameFor(v), v, 0, 0, 0, 0, 0, 1, 10)).toBeCloseTo(2.5, 6)
    expect(march(frameFor(v), v, 0, 0, 0, 0, 0, -1, 10)).toBe(10)
    // Turned: cyberspace +z is render -x.
    expect(march(frameFor(v, TURNED), v, 0, 0, 0, -1, 0, 0, 10)).toBeCloseTo(2.5, 6)
    expect(march(frameFor(v, TURNED), v, 0, 0, 0, 0, 0, 1, 10)).toBe(10)
    expect(march(frameFor(v), v, 0, 0, 3, 0, 0, 1, 10)).toBe(0)
  })

  it('a chunk not read, or outside the drawn ones, is open', () => {
    const v = emptyVoxels()
    put(v, 0, 0, 20)
    v.cells[1 + 3 * 1 + 9 * 2] = undefined
    expect(march(frameFor(v), v, 0, 0, 0, 0, 0, 1, 30)).toBe(30)
    expect(march(frameFor(v), v, 0, 0, 0, 1, 0, 0, 80)).toBe(80)
  })

  it('see-through blocks never hide the view', () => {
    const v = emptyVoxels()
    // Tidewater (clear) at 2, rock at 4.
    put(v, 0, 0, 2, 11)
    put(v, 0, 0, 4)
    expect(march(frameFor(v), v, 0, 0, 0, 0, 0, 1, 10)).toBeCloseTo(3.5, 6)
  })

  it('no frame for another plane, or a cell outside the 27 chunks', () => {
    const v = emptyVoxels()
    expect(setVoxelFrame(newVoxelFrame(), v, CELL, 1, [0, 0, 0], UP).ok).toBe(false)
    expect(setVoxelFrame(newVoxelFrame(), v, { ...CELL, x: CORNER.x + 200n }, 0, [0, 0, 0], UP).ok).toBe(false)
    expect(march(newVoxelFrame(), v, 0, 0, 0, 0, 0, 1, 7)).toBe(7)
  })

  it('the arm stops short of a wall, never past what it wants, never under CHASE_MIN', () => {
    const v = emptyVoxels()
    const back = new Vector3(0, 0, 1)
    expect(armLength(frameFor(v), v, new Vector3(), back, 6)).toBe(6)
    put(v, 0, 0, 4)
    expect(armLength(frameFor(v), v, new Vector3(), back, 6)).toBeCloseTo(3.2, 6)
    put(v, 0, 0, 1)
    expect(armLength(frameFor(v), v, new Vector3(), back, 6)).toBe(CHASE_MIN)
  })

  it('blocks hide the avatar only when they lie in the line of sight, never the floor under it', () => {
    const v = emptyVoxels()
    floor(v)
    // The eye behind and above: over the floor, clear.
    expect(sightBlocked(frameFor(v), v, new Vector3(), new Vector3(0, 2, 5))).toBe(false)
    // A wall two blocks behind, up to head height.
    for (let dx = -3; dx <= 3; dx++) for (let dy = 0; dy <= 3; dy++) put(v, dx, dy, 2)
    expect(sightBlocked(frameFor(v), v, new Vector3(), new Vector3(0, 2, 5))).toBe(true)
  })
})

describe('headings and turning', () => {
  it('a move\'s heading is level, and the chase sits behind it, looking down', () => {
    const h = new Vector3()
    expect(moveHeading(CELL, { ...CELL, x: CELL.x + 3n }, UP, h)).toBe(true)
    expect(h.x).toBeCloseTo(1)
    expect(moveHeading(CELL, { ...CELL, y: CELL.y + 3n }, UP, h)).toBe(false)
    expect(moveHeading(CELL, { ...CELL, z: CELL.z + 1n }, TURNED, h)).toBe(true)
    expect(h.x).toBeCloseTo(-1)
    const d = chaseDirection(new Vector3(1, 0, 0), new Vector3())
    expect(d.x).toBeLessThan(0)
    expect(d.y).toBeGreaterThan(0)
  })

  it('turns an about-face round, never through the subject', () => {
    const look = new Vector3(0, 0, 1)
    const want = new Vector3(0, 0, -1)
    turnToward(look, want, 0.5)
    expect(look.length()).toBeCloseTo(1)
    expect(Math.abs(look.x)).toBeCloseTo(1)
    turnToward(look, want, 1)
    expect(look.z).toBeCloseTo(-1)
  })
})

describe('the cutaway\'s fade', () => {
  it('stays off while the view is clear, fades in when hidden, holds, then fades out', () => {
    const f = new CutawayFade()
    f.step(false, { now: 0, dt: 0.016 })
    expect(f.level).toBe(0)
    let t = 0
    while (t < CUT_FADE_MS + 32) { t += 16; f.step(true, { now: t, dt: 0.016 }) }
    expect(f.level).toBe(1)
    t += 16
    f.step(false, { now: t, dt: 0.016 })
    const cleared = t
    while (t < cleared + CUT_HOLD_MS - 32) { t += 16; f.step(false, { now: t, dt: 0.016 }) }
    expect(f.level).toBe(1)
    while (t < cleared + CUT_HOLD_MS + CUT_FADE_MS + 64) { t += 16; f.step(false, { now: t, dt: 0.016 }) }
    expect(f.level).toBe(0)
  })
})

const FRAMING: Framing = { from: 9, to: 7, polar: 0.9, name: 'close', view: 'above', sun: false, spin: 1 }

function input(v: TvVoxels, over: Partial<TerrainRigInput> = {}): TerrainRigInput {
  return {
    cam: { mode: 'chase', establish: true, firstPerson: null },
    elapsed: 0,
    progress: 0,
    framing: FRAMING,
    cut: false,
    smooth: new Vector3(),
    subject: new Vector3(),
    avatar: { position: CELL, from: { ...CELL, x: CELL.x - 1n }, plane: 0 },
    drawn: CELL,
    scaleExp: 0,
    axes: UP,
    voxels: v,
    opening: null,
    seed: 0,
    dt: 1 / 30,
    now: 0,
    ...over,
  }
}

/** Run the rig for `s` seconds at 30 frames a second from `start`. */
function run(rig: TvTerrainRig, v: TvVoxels, start: number, s: number, over: Partial<TerrainRigInput> = {}): void {
  for (let t = 0; t < s; t += 1 / 30) rig.frame(input(v, { elapsed: start + t, now: (start + t) * 1000, ...over }))
}

describe('the TERRAIN rig', () => {
  it('the establishing orbit swings round to behind the way the avatar goes, then rides over its shoulder', () => {
    const v = emptyVoxels()
    floor(v)
    const rig = new TvTerrainRig()
    // Going +x: behind is -x.
    rig.frame(input(v, { cut: true, opening: [CELL, { ...CELL, x: CELL.x + 1n }] }))
    expect(rig.phase).toBe('establish')
    run(rig, v, 0, ESTABLISH_S + 0.1)
    expect(rig.phase).toBe('chase')
    expect(rig.look.x).toBeLessThan(-0.85)
    run(rig, v, ESTABLISH_S + 0.1, 3)
    const back = rig.eye.clone().sub(rig.target)
    expect(back.x).toBeLessThan(0)
    expect(rig.arm).toBeGreaterThan(CHASE_FAR - 1)
    expect(rig.arm).toBeLessThanOrEqual(CHASE_FAR + 1e-9)
    expect(tvCutaway.uCutParams.value.z).toBe(0)
  })

  it('comes in at a wall behind, never under a block, and the cutaway fades in when blocks still hide the avatar', () => {
    const v = emptyVoxels()
    floor(v)
    const rig = new TvTerrainRig()
    rig.frame(input(v, { cut: true, cam: { mode: 'chase', establish: false, firstPerson: null } }))
    run(rig, v, 0, 3, { cam: { mode: 'chase', establish: false, firstPerson: null } })
    const open = rig.arm
    // A wall three blocks behind (heading +x, so at -x 3), up past the camera.
    for (let dz = -6; dz <= 6; dz++) for (let dy = 0; dy <= 8; dy++) put(v, -3, dy, dz)
    run(rig, v, 3, 1.5, { cam: { mode: 'chase', establish: false, firstPerson: null } })
    expect(rig.arm).toBeLessThan(open)
    expect(rig.arm).toBeGreaterThanOrEqual(CHASE_MIN)
    expect(rig.arm).toBeLessThan(3)
    // A wall hard behind the avatar: the arm at its shortest, the cutaway on.
    for (let dz = -6; dz <= 6; dz++) for (let dy = 0; dy <= 8; dy++) put(v, -1, dy, dz)
    run(rig, v, 4.5, 1.5, { cam: { mode: 'chase', establish: false, firstPerson: null } })
    expect(rig.arm).toBeCloseTo(CHASE_MIN, 1)
    expect(tvCutaway.uCutParams.value.z).toBe(1)
    expect(tvCutaway.uCutParams.value.x).toBeGreaterThan(0)
    rig.idle()
    expect(tvCutaway.uCutParams.value.z).toBe(0)
  })

  it('writes its line from the eye to the avatar every frame, with no block in the way, for the vines to keep out of', () => {
    const v = emptyVoxels()
    floor(v)
    const rig = new TvTerrainRig()
    rig.frame(input(v, { cut: true, cam: { mode: 'chase', establish: false, firstPerson: null } }))
    run(rig, v, 0, 1, { cam: { mode: 'chase', establish: false, firstPerson: null } })
    // Nothing hides the avatar: no block is cut, yet the line is there.
    expect(tvCutaway.uCutParams.value.z).toBe(0)
    expect(tvCutaway.uCutLine.value).toBe(1)
    expect(tvCutaway.uCutEye.value.distanceTo(rig.eye)).toBeLessThan(1e-9)
    expect(tvCutaway.uCutTarget.value.distanceTo(rig.eye)).toBeGreaterThan(0.5)
    rig.idle()
    expect(tvCutaway.uCutLine.value).toBe(0)
  })

  it('in a corridor one block wide, the shoulder stays out of the walls, so the view is clear without a cut', () => {
    const v = emptyVoxels()
    floor(v)
    for (let dx = -12; dx <= 12; dx++) for (let dy = 0; dy <= 3; dy++) { put(v, dx, dy, 1); put(v, dx, dy, -1) }
    const cam = { mode: 'chase' as const, establish: false, firstPerson: null }
    const rig = new TvTerrainRig()
    rig.frame(input(v, { cut: true, cam }))
    run(rig, v, 0, 4, { cam })
    expect(Math.abs(rig.target.z)).toBeLessThan(0.25)
    expect(rig.arm).toBeGreaterThan(3)
    expect(tvCutaway.uCutParams.value.z).toBe(0)
  })

  it('first person only where the way ahead is open: the eye ahead of the avatar, looking the way it goes', () => {
    const v = emptyVoxels()
    floor(v)
    const cam = { mode: 'chase' as const, establish: false, firstPerson: [1, 30] as const }
    const rig = new TvTerrainRig()
    rig.frame(input(v, { cut: true, cam }))
    run(rig, v, 1.1, 3, { cam })
    expect(rig.phase).toBe('first')
    expect(rig.eye.x).toBeGreaterThan(0.3)
    expect(rig.target.x).toBeGreaterThan(rig.eye.x)
    // A wall a block ahead: back to the chase.
    for (let dz = -3; dz <= 3; dz++) for (let dy = 0; dy <= 3; dy++) put(v, 2, dy, dz)
    run(rig, v, 4.1, 0.2, { cam })
    expect(rig.phase).toBe('chase')
    // The wall gone again: the chase keeps the rest of that stretch, never flipping back.
    for (let dz = -3; dz <= 3; dz++) for (let dy = 0; dy <= 3; dy++) put(v, 2, dy, dz, 0)
    run(rig, v, 4.3, 1, { cam })
    expect(rig.phase).toBe('chase')
    // A new shot (a cut): first person again.
    rig.frame(input(v, { cut: true, cam, elapsed: 5.3 }))
    run(rig, v, 5.4, 0.5, { cam })
    expect(rig.phase).toBe('first')
  })

  it('with no move to go by, it opens on the seed it is handed (TvLayer: from the shot id), the same every time', () => {
    const v = emptyVoxels()
    floor(v)
    const open = (seed: number): Vector3 => {
      const rig = new TvTerrainRig()
      rig.frame(input(v, { cut: true, avatar: { position: CELL, plane: 0 }, seed, cam: { mode: 'chase', establish: false, firstPerson: null } }))
      return rig.heading.clone()
    }
    expect(open(1.2).distanceTo(open(1.2))).toBe(0)
    expect(open(1.2).distanceTo(open(2.9))).toBeGreaterThan(0.5)
    expect(idFraction('ab'.repeat(32), 6)).toBe(idFraction('ab'.repeat(32), 6))
  })
})

describe('the cutaway\'s floor rule (the game camera\'s cutShare, with TV\'s numbers)', () => {
  // The avatar's centre at the origin, on a block whose top face is half a block down; the eye behind and above.
  const target = new Vector3(0, 0, 0)
  const eye = new Vector3(-3, 1.5, 0)
  const end = eye.distanceTo(target) - CUT_END
  const floorAt = target.y - CUT_FLOOR
  const share = (p: Vector3): number => cutShare(p, eye, target, end, floorAt, 1, CUT_RADIUS, CUT_SOFT, CUT_KEEP)

  it('never cuts the top of the block under its feet, nor anything below it', () => {
    expect(share(new Vector3(-0.6, -0.5, 0))).toBe(0)
    expect(share(new Vector3(-1.2, -0.5, 0.2))).toBe(0)
    expect(share(new Vector3(-1, -1.5, 0))).toBe(0)
  })

  it('cuts a wall between the eye and the avatar above that, keeping a share of it', () => {
    const s = share(new Vector3(-1.5, 0.6, 0))
    expect(s).toBeGreaterThan(0)
    expect(s).toBeLessThanOrEqual(1 - CUT_KEEP + 1e-9)
  })

  it('never cuts past the avatar, nor at the level off', () => {
    expect(share(new Vector3(1, 0.2, 0))).toBe(0)
    expect(cutShare(new Vector3(-1.5, 0.6, 0), eye, target, end, floorAt, 0)).toBe(0)
  })
})

describe('the cutaway is TV\'s alone', () => {
  it('TV\'s material wears it, sharing its uniforms with every chunk; the viewer\'s field program is as it was', () => {
    const tv = makeTerrainMaterial({ cutaway: tvCutaway })
    const field = makeTerrainMaterial()
    expect(tv.material.defines.TV_CUTAWAY).toBe('')
    expect(tv.clearMaterial.defines.TV_CUTAWAY).toBe('')
    expect(tv.material.uniforms.uCutParams).toBe(tvCutaway.uCutParams)
    expect(tv.clearMaterial.uniforms.uCutEye).toBe(tvCutaway.uCutEye)
    const tex = { dispose() {} } as never
    const chunk = tv.forChunk(tex)
    expect(chunk.material.uniforms.uCutTarget).toBe(tvCutaway.uCutTarget)
    expect(chunk.material.defines.TV_CUTAWAY).toBe('')
    expect(field.material.defines?.TV_CUTAWAY).toBeUndefined()
    expect(field.material.uniforms.uCutParams).toBeUndefined()
    // Same source; the define alone switches the cut on, so the field's compiled program has none of it.
    expect(field.material.fragmentShader).toBe(tv.material.fragmentShader)
    expect(field.material.fragmentShader).toContain('#ifdef TV_CUTAWAY')
    tv.dispose(); field.dispose(); chunk.material.dispose(); chunk.clearMaterial.dispose()
  })
})
