/**
 * chunkOutlines.test.tsx - Settings > Interface > Chunk outlines (owner, item
 * #49, 2026-12-10: "we need a setting to turn off the chunk outlines";
 * store/hudSwitches.ts): TERRAIN's boxes round the chunks in reach sit in one
 * group (scene/TerrainLayer.tsx ChunkOutlines) that is shown while the switch
 * is on, the default, and hidden while it is off, for the identity on screen.
 * Only the group's visibility changes: the boxes inside are the same objects.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { matchMedia?: unknown }).matchMedia ??= (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} })

import { createElement } from 'react'
import { act } from '@react-three/fiber'
import type { Object3D } from 'three'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { ChunkOutlines } from '../TerrainLayer'
import { chunkOutlines } from '../../store/hudSwitches'
import { useCyberspace } from '../../store/useCyberspace'

const ALICE = 'a1'.repeat(32)
const BOB = 'b1'.repeat(32)
const asWho = (pubkey: string): void => useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey } })

describe('the chunk outlines in the scene', () => {
  let root: R3fRoot
  let before: { pubkey: string; npub: string }
  const group = (): Object3D => root.state().scene.getObjectByName('terrain-chunk-outlines')!
  const boxes = (): Object3D => root.state().scene.getObjectByName('reach')!

  beforeEach(async () => {
    before = useCyberspace.getState().identity
    asWho(ALICE)
    root = await r3fRoot()
    await root.render(createElement(ChunkOutlines, null, createElement('lineSegments', { name: 'reach' })))
  })
  afterEach(async () => {
    await root?.unmount()
    for (const who of [ALICE, BOB]) chunkOutlines.set(true, who)
    chunkOutlines.forget()
    useCyberspace.setState({ identity: before })
  })

  it('shown by default, hidden while the switch is off, shown again when it is on', async () => {
    expect(group().visible).toBe(true)
    const inside = boxes()
    await act(async () => { chunkOutlines.set(false) })
    expect(group().visible).toBe(false)
    expect(boxes()).toBe(inside)
    await act(async () => { chunkOutlines.set(true) })
    expect(group().visible).toBe(true)
  })

  it('follows the identity on screen: another identity keeps its own choice', async () => {
    await act(async () => { chunkOutlines.set(false) })
    expect(group().visible).toBe(false)
    await act(async () => { asWho(BOB) })
    expect(group().visible).toBe(true)
    await act(async () => { asWho(ALICE) })
    expect(group().visible).toBe(false)
  })
})
