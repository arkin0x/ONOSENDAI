/**
 * profileCodex.test.tsx - a player's pinned CODEX entries on their profile (hud/ProfileCodex.tsx): a pinned landfall
 * whose place is found in their chain is drawn on the globe; one not found keeps the cube with no point; no tile has
 * hover words.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'

const asked = vi.hoisted(() => ({ calls: [] as Array<{ pubkey: string; heights: readonly number[] }>, places: {} as Record<number, string> }))
vi.mock('../../lib/codexPlaces', () => ({
  readLandfallPlaces: vi.fn(async (pubkey: string, heights: readonly number[]) => { asked.calls.push({ pubkey, heights }); return asked.places }),
}))

import { mount, settled, type Host, type Mounted } from '../../test/elementRoot'
import { ProfileCodex } from '../ProfileCodex'
import { positionHex } from '../../lib/events'
import { surfacePosition } from '../../lib/earthSurface'

const PK = 'c'.repeat(64)
const cls = (h: Host): string => String(h.props.className ?? '')
const tiles = (m: Mounted): Host[] => m.all().filter((h) => cls(h) === 'codex__tile')
const within = (m: Mounted, tile: Host, c: string): boolean => m.all().some((h) => cls(h).split(' ').includes(c) && hasAncestor(tile, h))
function hasAncestor(root: Host, node: Host): boolean {
  return root === node || root.children.some((c) => typeof c !== 'string' && hasAncestor(c, node))
}

afterEach(() => { asked.calls = []; asked.places = {} })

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

  it('nothing pinned: nothing drawn, nothing asked', async () => {
    const m = await mount(createElement(ProfileCodex, { pubkey: PK, pins: [] }))
    try {
      expect(tiles(m)).toHaveLength(0)
      expect(asked.calls).toHaveLength(0)
    } finally { await m.unmount() }
  })
})
