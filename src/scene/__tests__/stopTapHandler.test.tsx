/**
 * stopTapHandler.test.tsx - who takes a tap on a hyperjump block inside something else's tap box, on R3F's own click
 * path (test/r3fRoot.ts), with TapTarget's real handler.
 *
 * The yield is opt-in (TapTarget `yieldsToStops`, passed only by WorldShards: city pieces and placed shards). Another
 * player standing at a station stands on the block: their avatar is lines only (AvatarShape MARKER_EDGES), never solid,
 * and must keep opening their card, as on v2.
 *
 * - A lines-only avatar round the block: the avatar takes the tap.
 * - The same lines as a shard (yieldsToStops): the block takes it.
 * - The player at the station inside a city piece: their avatar takes it (never the block past them, nor the piece).
 * - A tap that drifts 10 px (within TAP_SLOP_PX, which TapTarget and the stops share): still the block's.
 * - A shard's solid wall in front of the block: the wall takes it, yield or not.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, useRef, type RefObject } from 'react'
import { BoxGeometry, EdgesGeometry, type Group } from 'three'
import type { ThreeEvent } from '@react-three/fiber'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { STOP_TAP, TAP_SLOP_PX, TapTarget } from '../TapTarget'
import { useCyberspace } from '../../store/useCyberspace'

const taps = { block: vi.fn(), other: vi.fn(), avatar: vi.fn() }
const EDGES = new EdgesGeometry(new BoxGeometry(1.2, 1.2, 1.2))
const BIG_EDGES = new EdgesGeometry(new BoxGeometry(3, 3, 3))

/** A hyperjump block's cube at depth `z`, its tap as StopCubes takes one. */
function Block({ z }: { z: number }): JSX.Element {
  return createElement('mesh', {
    position: [0, 0, z],
    userData: { height: 500000, tapPriority: STOP_TAP },
    // As StopCubes: a press that travelled past the tap slop is a drag, not a tap.
    onClick: (e: ThreeEvent<MouseEvent>) => { if (e.delta > TAP_SLOP_PX) return; e.stopPropagation(); taps.block() },
  }, createElement('boxGeometry', { args: [0.3, 0.3, 0.3] }), createElement('meshBasicMaterial'))
}

/** Lines round the block (an avatar's marker edges), with its TapTarget: an avatar, or a shard when `yieldsToStops`. */
function Lines({ z, yieldsToStops, big, onTap }: { z: number; yieldsToStops?: boolean; big?: boolean; onTap?: () => void }): JSX.Element {
  const drawn = useRef<Group>(null)
  return createElement('group', { position: [0, 0, z] },
    createElement('group', { ref: drawn }, createElement('lineSegments', { geometry: big ? BIG_EDGES : EDGES }, createElement('lineBasicMaterial'))),
    createElement(TapTarget, { measure: drawn as RefObject<Group>, yieldsToStops, onTap: onTap ?? (() => taps.other()) }))
}

/** A shard's solid wall at depth `z`, in front of the block. */
function Wall({ z, yieldsToStops }: { z: number; yieldsToStops?: boolean }): JSX.Element {
  const drawn = useRef<Group>(null)
  return createElement('group', { position: [0, 0, z] },
    createElement('group', { ref: drawn }, createElement('mesh', null, createElement('boxGeometry', { args: [1, 1, 0.2] }), createElement('meshBasicMaterial'))),
    createElement(TapTarget, { measure: drawn as RefObject<Group>, yieldsToStops, onTap: () => taps.other() }))
}

const CENTRE = 400
let r: R3fRoot

beforeEach(async () => {
  taps.block.mockClear()
  taps.other.mockClear()
  taps.avatar.mockClear()
  useCyberspace.setState({ walking: false })
  r = await r3fRoot()
})

afterEach(async () => { await r.unmount() })

async function scene(...children: JSX.Element[]): Promise<void> {
  await r.render(createElement('group', null, ...children))
  await r.frame()
  await r.frame()
}

describe('a tap on a hyperjump block inside another tap box', () => {
  it('another player at the station: their lines-only avatar keeps the tap (opens their card)', async () => {
    await scene(createElement(Block, { key: 'b', z: -10 }), createElement(Lines, { key: 'a', z: -10 }))
    await r.tap(CENTRE, CENTRE)
    expect(taps.other).toHaveBeenCalledTimes(1)
    expect(taps.block).not.toHaveBeenCalled()
  })

  it('the same lines as a city piece (yieldsToStops): the block takes the tap', async () => {
    await scene(createElement(Block, { key: 'b', z: -10 }), createElement(Lines, { key: 's', z: -10, yieldsToStops: true }))
    await r.tap(CENTRE, CENTRE)
    expect(taps.block).toHaveBeenCalledTimes(1)
    expect(taps.other).not.toHaveBeenCalled()
  })

  it('another player at the station inside a city piece: the tap is as on v2, never the block past them', async () => {
    await scene(
      createElement(Block, { key: 'b', z: -10 }),
      createElement(Lines, { key: 'a', z: -10, onTap: () => taps.avatar() }),
      createElement(Lines, { key: 's', z: -10, big: true, yieldsToStops: true }),
    )
    await r.tap(CENTRE, CENTRE)
    expect(taps.avatar).toHaveBeenCalledTimes(1)
    expect(taps.other).not.toHaveBeenCalled()
    expect(taps.block).not.toHaveBeenCalled()
  })

  it('a tap that drifts 10 px on the block inside a city piece: the block is selected, nothing lost', async () => {
    await scene(createElement(Block, { key: 'b', z: -10 }), createElement(Lines, { key: 's', z: -10, big: true, yieldsToStops: true }))
    await r.pointer('pointerdown', CENTRE - 5, CENTRE)
    await r.pointer('pointerup', CENTRE + 5, CENTRE)
    await r.pointer('click', CENTRE + 5, CENTRE)
    expect(taps.block).toHaveBeenCalledTimes(1)
    expect(taps.other).not.toHaveBeenCalled()
  })

  it("a city piece's solid wall in front of the block keeps the tap", async () => {
    await scene(createElement(Block, { key: 'b', z: -10 }), createElement(Wall, { key: 'w', z: -6, yieldsToStops: true }))
    await r.tap(CENTRE, CENTRE)
    expect(taps.other).toHaveBeenCalledTimes(1)
    expect(taps.block).not.toHaveBeenCalled()
  })
})
