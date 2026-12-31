/**
 * protocolNotInMirror.test.tsx - a gravity well's reflection shows the world and leaves the protocol's own pictures out
 * (owner, 2026-12-26: "remove protocol visualization reflections from wells"). What MirrorOut holds, the chunk outlines
 * and the chunk wall are hidden while a face of the reflection is drawn, and each is put back exactly as it was: what
 * its own logic had hidden stays hidden, and the view you look at never loses any of them, even when a draw throws.
 * Scene.tsx puts every protocol picture in a MirrorOut, and the world's own things in none.
 *
 * The real components in an R3F root with no WebGL, and the real mirror with a renderer that only notes what it sees.
 */

import { afterEach, describe, expect, it } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { matchMedia?: unknown }).matchMedia ??= (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} })

import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { PerspectiveCamera, Scene, Vector3, type Object3D, type WebGLRenderer } from 'three'
import { MirrorOut } from '../MirrorOut'
import { ChunkOutlines } from '../ChunkOutlines'
import { Marks } from '../TerrainLayer'
import { makeMirrorKit, mirrorFrame, registerMirrorWell, type MirrorWell } from '../wellMirror'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'

let root: R3fRoot | null = null
afterEach(async () => { await root?.unmount(); root = null })

/** One mirror frame for a well in front of the camera; what `seen` answers while each face is drawn. `draw` may throw. */
function mirrorView<T>(seen: () => T, draw: () => void = () => {}): T[] {
  const well = { group: null, centre: new Vector3(0, 0, -16), rc: 4, shown: true, mat: { uniforms: { uReflOn: { value: 0 }, uRefl: { value: null }, uReflD: { value: 1 } } } } as unknown as MirrorWell
  const done = registerMirrorWell(well)
  const cam = new PerspectiveCamera(70, 1, 0.1, 1000)
  cam.lookAt(0, 0, -1)
  cam.updateMatrixWorld()
  const during: T[] = []
  let rt: unknown = null
  const gl = { getRenderTarget: () => rt, setRenderTarget: (t: unknown) => { rt = t }, clear: () => {}, render: () => { during.push(seen()); draw() } } as unknown as WebGLRenderer
  try { mirrorFrame(makeMirrorKit(false), gl, new Scene(), cam, 900) } finally { done() }
  return during
}

const named = (scene: Object3D, name: string): Object3D => {
  let found: Object3D | null = null
  scene.traverse((o) => { if (!found && o.name === name) found = o })
  if (!found) throw new Error(`no ${name}`)
  return found
}

/** Visible in the scene as drawn: it and every parent. */
const shown = (o: Object3D): boolean => { for (let n: Object3D | null = o; n; n = n.parent) if (!n.visible) return false; return true }

describe('the protocol\'s pictures and a well\'s reflection', () => {
  it('what MirrorOut holds is gone from each face drawn and back in the view after; what stands beside it stays in both', async () => {
    root = await r3fRoot({ width: 412, height: 915 })
    await root.render(createElement('group', null,
      createElement(MirrorOut, { name: 'out', children: createElement('mesh', { name: 'trail' }) }),
      createElement('mesh', { name: 'block' }),
    ))
    await root.frame()
    const scene = root.state().scene
    const trail = named(scene, 'trail'), block = named(scene, 'block')
    expect([shown(trail), shown(block)]).toEqual([true, true])
    expect(mirrorView(() => [shown(trail), shown(block)])).toEqual([[false, true]])
    expect([shown(trail), shown(block)]).toEqual([true, true])
  })

  it('each is put back as it was: one its own logic had hidden stays hidden', async () => {
    root = await r3fRoot({ width: 412, height: 915 })
    await root.render(createElement(MirrorOut, { name: 'out', children: createElement('mesh', { name: 'trail' }) }))
    await root.frame()
    const out = named(root.state().scene, 'out')
    out.visible = false
    expect(mirrorView(() => out.visible)).toEqual([false])
    expect(out.visible).toBe(false)
    out.visible = true
    mirrorView(() => out.visible)
    expect(out.visible).toBe(true)
  })

  it('a face that throws as it is drawn puts every one back too', async () => {
    root = await r3fRoot({ width: 412, height: 915 })
    await root.render(createElement('group', null,
      createElement(MirrorOut, { name: 'out', children: createElement('mesh') }),
      createElement(ChunkOutlines, { name: 'outlines', children: createElement('lineSegments') }),
    ))
    await root.frame()
    const out = named(root.state().scene, 'out'), outlines = named(root.state().scene, 'outlines')
    const seen: boolean[][] = []
    expect(() => mirrorView(() => { seen.push([out.visible, outlines.visible]); return 0 }, () => { throw new Error('lost') })).toThrow('lost')
    expect(seen).toEqual([[false, false]])
    expect([out.visible, outlines.visible]).toEqual([true, true])
  })

  it('the chunk outlines are left out, and their own switch is kept: off stays off', async () => {
    root = await r3fRoot({ width: 412, height: 915 })
    await root.render(createElement(ChunkOutlines, { name: 'outlines', children: createElement('lineSegments') }))
    await root.frame()
    const outlines = named(root.state().scene, 'outlines')
    expect(mirrorView(() => outlines.visible)).toEqual([false])
    expect(outlines.visible).toBe(true)
    outlines.visible = false
    mirrorView(() => outlines.visible)
    expect(outlines.visible).toBe(false)
  })
})

describe('the block cursors in TerrainLayer\'s Marks', () => {
  it('the targeted block\'s outline and PLACE\'s ghost are left out of each face, and put back as they were', async () => {
    root = await r3fRoot({ width: 412, height: 915 })
    await root.render(createElement(Marks, { axes: { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } } }))
    await root.frame()
    const scene = root.state().scene
    const outline = named(scene, 'terrain-target-outline'), ghost = named(scene, 'terrain-place-ghost')
    outline.visible = true
    ghost.visible = true
    expect(mirrorView(() => [outline.visible, ghost.visible])).toEqual([[false, false]])
    expect([outline.visible, ghost.visible]).toEqual([true, true])
    ghost.visible = false
    expect(mirrorView(() => [outline.visible, ghost.visible])).toEqual([[false, false]])
    expect([outline.visible, ghost.visible]).toEqual([true, false])
  })
})

describe('which pictures are the protocol\'s (Scene.tsx)', () => {
  const src = readFileSync(new URL('../Scene.tsx', import.meta.url), 'utf8')
  /** The `<Name` tags inside MirrorOut, and those outside it, in World and TerrainField. */
  const inside = new Set<string>(), outside = new Set<string>()
  let depth = 0
  for (const line of src.split('\n')) {
    const tags = [...line.matchAll(/<(\/?)([A-Z][A-Za-z0-9]*)/g)]
    for (const [, close, name] of tags) {
      if (name === 'MirrorOut') { depth += close ? -1 : 1; continue }
      if (close) continue
      ;(depth > 0 ? inside : outside).add(name)
    }
  }
  const DROPPED = ['TargetMarkers', 'Rooms', 'SectorBox', 'CyberspaceLattice', 'SphereOfInterest', 'StopField', 'StopCubes', 'StopBurst', 'TourLine',
    'RidePath', 'CoveringBox', 'CrossingFlash', 'PathTrail', 'GameRegionBox', 'PrefixRegionBox', 'RegionSelectBox', 'SpawnMarker', 'TutorialTarget',
    'TutorialBoxMark', 'HxWall', 'AudioSpheres', 'StarredMarks', 'SkullMarks', 'ShardGhost', 'DeployRegionBox', 'ScanRegionBox', 'RoomOutline',
    'StepBox', 'ChatRoomBox', 'SecretRegions', 'Cursor', 'ViewTapLayer', 'ShaderPointField', 'FollowDots']
  const KEPT = ['BlackSun', 'AuroraSky', 'NebulaField', 'Sprites', 'BlockStars', 'Earth', 'EarthHorizon', 'EarthPatch', 'EarthPin', 'TransitAvatar', 'TargetAvatars',
    'PresenceAvatars', 'WorldShards', 'PortalMirrors', 'TerrainLayer', 'ShipCockpitLayer', 'FarTerrain', 'PrizeToys', 'AuroraStones', 'GravityWells',
    'WildWells', 'Flares', 'WorldSeeds', 'FarShardDots', 'WorldMessages', 'ChestLooks', 'DoorRooms', 'Avatar']
  it.each(DROPPED)('%s is left out of the reflection', (name) => { expect(inside.has(name)).toBe(true) })
  it.each(KEPT)('%s stays in it', (name) => { expect(outside.has(name)).toBe(true); expect(inside.has(name)).toBe(false) })
})
