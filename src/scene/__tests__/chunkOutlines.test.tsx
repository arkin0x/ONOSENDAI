/**
 * chunkOutlines.test.tsx - Settings > Protocol visualization > Chunk outlines
 * (owner, item #49, 2026-12-10: "we need a setting to turn off the chunk
 * outlines"; item #49b the same day: "I still see develop chunk outlines,
 * which I should not see, and there's a persistent green chunk outline
 * following me wherever I go"; scene/ChunkOutlines.tsx, store/hudSwitches.ts).
 *
 * Every chunk outline sits in a group that is shown while the switch is on,
 * the default, and hidden while it is off, for the identity on screen: the
 * boxes round the chunks in reach, the box on the chunk SURVEY would fill,
 * the developed plots' blue outlines and the saved chunks' gold outlines.
 * What is not an outline stays as it was: the block cursor, the SURVEY hold's
 * glow, the chunk wall and the waypoint beacon. Only a group's visibility
 * changes: the objects inside are the same ones.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { matchMedia?: unknown }).matchMedia ??= (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} })

import { createElement, Fragment } from 'react'
import { act } from '@react-three/fiber'
import type { Object3D } from 'three'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { ChunkOutlines } from '../ChunkOutlines'
import { Marks } from '../TerrainLayer'
import { StarredChunkMarks } from '../StarredChunkMarks'
import { chunkOutlines } from '../../store/hudSwitches'
import { useCyberspace } from '../../store/useCyberspace'
import type { ViewAxes } from '../../lib/space'

const ALICE = 'a1'.repeat(32)
const BOB = 'b1'.repeat(32)
const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
const asWho = (pubkey: string): void => useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey } })

/** Whether anything between `obj` (not counted: its frame sets it) and the top (not counted: the marks' frame, shown only with a field) is hidden. */
function hiddenAbove(obj: Object3D, top: string): boolean {
  for (let p = obj.parent; p && p.name !== top; p = p.parent) if (!p.visible) return true
  return false
}

describe('the chunk outlines switch group', () => {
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

describe('every chunk outline in the scene follows the switch (item #49b)', () => {
  let root: R3fRoot
  let before: { pubkey: string; npub: string }
  const find = (name: string): Object3D => {
    const o = root.state().scene.getObjectByName(name)
    expect(o, name).toBeTruthy()
    return o!
  }

  beforeEach(async () => {
    before = useCyberspace.getState().identity
    asWho(ALICE)
    root = await r3fRoot()
    await root.render(createElement(Fragment, null, createElement(Marks, { axes: AXES }), createElement(StarredChunkMarks, { axes: AXES })))
  })
  afterEach(async () => {
    await root?.unmount()
    chunkOutlines.set(true, ALICE)
    chunkOutlines.forget()
    useCyberspace.setState({ identity: before })
  })

  // Each outline, and the frame above which nothing is the switch's.
  const OUTLINES: Array<[string, string]> = [
    ['terrain-reach-boxes', 'terrain-marks'],
    ['terrain-survey-box', 'terrain-marks'],
    ['terrain-plot-outlines', 'terrain-marks'],
    ['starred-chunk-outlines', ''],
  ]
  // Not outlines: the block cursor's neighbours, the SURVEY hold's glow, the edge wall and the waypoint beacon.
  const KEPT: Array<[string, string]> = [
    ['terrain-survey-glow', 'terrain-marks'],
    ['terrain-chunk-wall', 'terrain-marks'],
    ['terrain-smash-preview', 'terrain-marks'],
    ['starred-chunk-beacon', ''],
  ]

  it.each(OUTLINES)('%s shows with the switch on and hides with it off', async (name, top) => {
    const obj = find(name)
    expect(hiddenAbove(obj, top)).toBe(false)
    await act(async () => { chunkOutlines.set(false) })
    expect(find(name)).toBe(obj)
    expect(hiddenAbove(obj, top)).toBe(true)
    await act(async () => { chunkOutlines.set(true) })
    expect(hiddenAbove(obj, top)).toBe(false)
  })

  it.each(KEPT)('%s is not the switch\'s', async (name, top) => {
    const obj = find(name)
    expect(hiddenAbove(obj, top)).toBe(false)
    await act(async () => { chunkOutlines.set(false) })
    expect(hiddenAbove(obj, top)).toBe(false)
  })

  it('a frame does not undo the switch: the survey box and the plots stay hidden through frames', async () => {
    await act(async () => { chunkOutlines.set(false) })
    await root.frame()
    await root.frame()
    expect(hiddenAbove(find('terrain-survey-box'), 'terrain-marks')).toBe(true)
    expect(hiddenAbove(find('terrain-plot-outlines'), 'terrain-marks')).toBe(true)
    expect(hiddenAbove(find('starred-chunk-outlines'), '')).toBe(true)
  })
})
