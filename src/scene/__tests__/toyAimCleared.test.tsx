/**
 * toyAimCleared.test.tsx - the cross's eye and look go with the rest of what it aims at when TERRAIN stops drawing it
 * (TERRAIN off, or looking back along your chain from MAIN), so nothing (crossToy: SMASH over a prize toy, the smash
 * preview) picks by the last frame's ray (review of #1327). TerrainLayer runs in a real R3F root (test/r3fRoot.ts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { TerrainLayer, terrainCursor } from '../TerrainLayer'
import { useCyberspace } from '../../store/useCyberspace'
import { setTerrainSession, useTerrain, type TerrainSession } from '../../store/useTerrain'
import { commitAnchor, commitScale } from '../../lib/renderFrame'
import { TerrainWorld } from '../../lib/terrain/world'
import { idx } from '../../lib/terrain/coords'
import { terrainInput } from '../../terrain/terrainInput'
import { spots, crossToy } from '../toySpots'
import { Vector3 } from 'three'
import type { ViewAxes } from '../../lib/space'

vi.mock('../../lib/terrain/blocksClient', () => ({ meshChunkAsync: () => new Promise(() => {}) }))
vi.mock('../../store/terrainShare', async (real) => ({ ...(await real<object>()), sceneDraws: () => {}, aimAt: () => 'ground' }))

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } } as ViewAxes
const ORIGIN = { x: 0x1000000n, y: 0x2000000n, z: 0x3000000n, plane: 0 }
const ANCHOR = { x: ORIGIN.x + 16n, y: ORIGIN.y + 16n, z: ORIGIN.z + 16n, plane: 0 }
function session(): TerrainSession {
  const world = new TerrainWorld(ORIGIN, AXES)
  const slot = world.slotAt(0, 0, 0, true)!
  // A floor far below, nothing in front of the camera: the look meets open air.
  const blocks = new Uint8Array(32 * 32 * 32)
  for (let x = 0; x < 32; x++) for (let z = 0; z < 32; z++) blocks[idx(x, 0, z)] = 1
  slot.blocks = blocks
  slot.own = new Uint8Array(blocks)
  slot.generated = new Uint8Array(blocks)
  slot.surveyed = true
  const owner = useCyberspace.getState().identity.pubkey || 'local'
  return { owner, plane: 0, world, pending: new Map(), layers: new Map(), surveyedKeys: new Set([slot.key]), unreadable: new Set(), building: new Set(), nextSeq: 0, db: null, version: 0 } as unknown as TerrainSession
}

let r: R3fRoot

beforeEach(async () => {
  useCyberspace.setState({ anchor: ANCHOR, position: ANCHOR, cursor: ANCHOR, scaleExp: 0, plane: 0, walking: true, exploreIndex: null })
  commitAnchor(ANCHOR)
  commitScale(0)
  setTerrainSession(session())
  terrainInput.action = null
  terrainInput.hover = null
  useTerrain.setState({ active: true, sheet: false })
  r = await r3fRoot()
  await r.render(createElement(TerrainLayer, { axes: AXES }))
  await r.frame()
})

afterEach(async () => {
  await r?.unmount()
  setTerrainSession(null)
  spots.clear()
  useTerrain.setState({ active: false })
  useCyberspace.setState({ walking: false, exploreIndex: null })
})

/** A toy on the cross's ray as this frame left it, 6 along. */
function toyOnTheCross(): void {
  const e = terrainCursor.eye!, l = terrainCursor.look!
  spots.set('toy', new Vector3(e[0] + 0.5 + 6 * l[0], e[1] + 0.5 + 6 * l[1], e[2] + 0.5 + 6 * l[2]))
}

describe("the cross's eye and look (review of #1327: crossToy must not use the last frame's ray)", () => {
  it('are written while TERRAIN draws: a toy on the cross is the cross\'s', () => {
    expect(terrainCursor.eye).not.toBeNull()
    expect(terrainCursor.look).not.toBeNull()
    toyOnTheCross()
    expect(crossToy()).toBe('toy')
  })

  it('go with TERRAIN off: no toy is under a cross that is not drawn', async () => {
    toyOnTheCross()
    useTerrain.setState({ active: false })
    await r.frame()
    expect(terrainCursor.eye).toBeNull()
    expect(terrainCursor.look).toBeNull()
    expect(crossToy()).toBeNull()
  })

  it('go while looking back along your chain from MAIN', async () => {
    toyOnTheCross()
    useCyberspace.setState({ walking: false, exploreIndex: 0, spectate: null, focus: null, transit: null })
    await r.frame()
    expect(terrainCursor.eye).toBeNull()
    expect(terrainCursor.look).toBeNull()
    expect(crossToy()).toBeNull()
  })
})
