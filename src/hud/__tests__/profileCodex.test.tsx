/**
 * profileCodex.test.tsx - a player's pinned CODEX entries on their profile (hud/ProfileCodex.tsx): a pinned landfall
 * whose place is found in their chain is drawn on the globe; one not found keeps the cube with no point; no tile has
 * hover words.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'

const asked = vi.hoisted(() => ({ calls: [] as Array<{ pubkey: string; heights: readonly number[] }>, places: {} as Record<number, string>, complete: true }))
vi.mock('../../lib/codexPlaces', () => ({
  readLandfallPlaces: vi.fn(async (pubkey: string, heights: readonly number[]) => { asked.calls.push({ pubkey, heights }); return { at: asked.places, complete: asked.complete } }),
}))

import { mount, settled, type Host, type Mounted } from '../../test/elementRoot'
import { ProfileCodex, READ_KEPT, forgetProfilePlaces, keepPlaces, keptPlaces } from '../ProfileCodex'
import { positionHex } from '../../lib/events'
import { surfacePosition } from '../../lib/earthSurface'

const PK = 'c'.repeat(64)
const cls = (h: Host): string => String(h.props.className ?? '')
const tiles = (m: Mounted): Host[] => m.all().filter((h) => cls(h) === 'codex__tile')
const within = (m: Mounted, tile: Host, c: string): boolean => m.all().some((h) => cls(h).split(' ').includes(c) && hasAncestor(tile, h))
function hasAncestor(root: Host, node: Host): boolean {
  return root === node || root.children.some((c) => typeof c !== 'string' && hasAncestor(c, node))
}

afterEach(() => { asked.calls = []; asked.places = {}; asked.complete = true; forgetProfilePlaces() })

describe('pinned on a profile', () => {
  it('a landfall found in their chain is on the globe; one not found keeps the cube; the famous block asks nothing', async () => {
    asked.places = { 873402: positionHex(surfacePosition(44.97, -93.26), 0) }
    const m = await mount(createElement(ProfileCodex, { pubkey: PK, pins: ['rare:42', 'block:500000', 'block:873402', 'block:901900'] }))
    try {
      await settled()
      expect(asked.calls).toEqual([{ pubkey: PK, heights: [873_402, 901_900] }])
      const t = tiles(m)
      expect(t).toHaveLength(4)
      expect(within(m, t[2]!, 'codex-art--globe')).toBe(true)
      expect(within(m, t[3]!, 'codex-art--grid')).toBe(true)
      expect(within(m, t[3]!, 'codex-globe__dot')).toBe(false)
      expect(t.every((h) => h.props.title === undefined)).toBe(true)
    } finally { await m.unmount() }
  })

  it('read once a session for each player: opened again, the point is drawn at once and nothing is asked', async () => {
    asked.places = { 873402: positionHex(surfacePosition(44.97, -93.26), 0) }
    const first = await mount(createElement(ProfileCodex, { pubkey: PK, pins: ['block:873402'] }))
    await settled()
    await first.unmount()
    const again = await mount(createElement(ProfileCodex, { pubkey: PK, pins: ['block:873402'] }))
    try {
      expect(asked.calls).toHaveLength(1)
      expect(within(again, tiles(again)[0]!, 'codex-globe__dot')).toBe(true)
    } finally { await again.unmount() }
  })

  it('closed before the relay answers: nothing drawn on the closed card, and the answer kept for next time', async () => {
    let answer: (v: { at: Record<number, string>; complete: boolean }) => void = () => {}
    const { readLandfallPlaces } = await import('../../lib/codexPlaces')
    vi.mocked(readLandfallPlaces).mockImplementationOnce((pubkey, heights) => { asked.calls.push({ pubkey, heights }); return new Promise((r) => { answer = r }) })
    const m = await mount(createElement(ProfileCodex, { pubkey: PK, pins: ['block:873402'] }))
    await m.unmount()
    answer({ at: { 873402: positionHex(surfacePosition(44.97, -93.26), 0) }, complete: true })
    await settled()
    const again = await mount(createElement(ProfileCodex, { pubkey: PK, pins: ['block:873402'] }))
    try {
      expect(asked.calls).toHaveLength(1)
      expect(within(again, tiles(again)[0]!, 'codex-art--globe')).toBe(true)
    } finally { await again.unmount() }
  })

  it('a read that was not whole (no chain found, or a request unanswered) is not kept: the next open asks again', async () => {
    asked.complete = false
    for (let i = 0; i < 2; i++) {
      const m = await mount(createElement(ProfileCodex, { pubkey: PK, pins: ['block:873402'] }))
      await settled()
      await m.unmount()
    }
    expect(asked.calls).toHaveLength(2)
  })

  it('keeps the READ_KEPT most recent players, the oldest going first', () => {
    for (let i = 0; i <= READ_KEPT; i++) keepPlaces(`p${i}|873402`, {})
    expect(keptPlaces('p0|873402')).toBeUndefined()
    expect(keptPlaces('p1|873402')).toEqual({})
    expect(keptPlaces(`p${READ_KEPT}|873402`)).toEqual({})
    // Kept again, a player is the newest once more.
    keepPlaces('p1|873402', {})
    keepPlaces('new|873402', {})
    expect(keptPlaces('p1|873402')).toEqual({})
    expect(keptPlaces('p2|873402')).toBeUndefined()
  })

  it('nothing pinned: nothing drawn, nothing asked', async () => {
    const m = await mount(createElement(ProfileCodex, { pubkey: PK, pins: [] }))
    try {
      expect(tiles(m)).toHaveLength(0)
      expect(asked.calls).toHaveLength(0)
    } finally { await m.unmount() }
  })
})
