/**
 * surveyCardPlot.test.tsx - the survey card for a plot (DECK-0009 §3.10a,
 * cyberspace PR #130): a chunk whose base is open ground for you, developed
 * instead of surveyed. The card says so as a label and a value, "Ground:
 * open (developed)", stamps it DEVELOPED with the date of the develop that
 * decided its base, shows no hardness and no ground
 * revision, and lists only the blocks people placed. A surveyed chunk's card
 * is unchanged.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { addEventListener?: unknown }).addEventListener ??= () => {}
;(globalThis as { removeEventListener?: unknown }).removeEventListener ??= () => {}
if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
    key: () => null,
    get length() { return mem.size },
  }
}

// The base you are shown at a chunk (store/terrainShare.ts shownRevision): open ground, 0, for the plot.
const shown = vi.hoisted(() => ({ key: null as string | null }))
vi.mock('../../store/terrainShare', async (orig) => {
  const real = await orig<typeof import('../../store/terrainShare')>()
  // The develop that decided the plot's base was made on 26 Nov (its date, never your own survey's 28 Nov under it).
  return { ...real, shownRevision: (key: string) => (key === shown.key ? 0 : real.shownRevision(key)), firstSurveyedAt: () => null, baseClaimAt: (key: string) => (key === shown.key ? new Date(2026, 10, 26, 12).getTime() : null) }
})

import { createElement } from 'react'
import { mount } from '../../test/elementRoot'
import { PLOT_LABEL, PLOT_NOTE, PLOT_VALUE, SurveyCard } from '../SurveyCard'
import { setTerrainSession, useTerrain, type TerrainSession } from '../../store/useTerrain'
import { useCyberspace } from '../../store/useCyberspace'
import { emptyInventory } from '../../lib/terrain/terrainDb'
import { TerrainWorld } from '../../lib/terrain/world'
import { CELLS, idx, type ChunkBase } from '../../lib/terrain/coords'
import { forgetAssays } from '../../lib/terrain/assay'
import { cardFor, openSurveyCard, resetSurveyCards } from '../surveyCard'

const BASE: ChunkBase = { x: 0x1234567890abcdef12340n, y: 0xfedcba0987654321fed80n, z: 0x0f0f0f0f0f0f0f0f0f0e0n, plane: 0 }
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** A field with one chunk: a plot (open ground) with a Glowcore and two Prismite placed on it, surveyed at `at` (Unix ms). */
function plotField(at: number): string {
  const world = new TerrainWorld(BASE, { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } })
  const slot = world.slotAt(0, 0, 0, true)!
  const b = new Uint8Array(CELLS)
  b[idx(10, 0, 10)] = 42
  b[idx(11, 0, 10)] = 8
  b[idx(12, 0, 10)] = 8
  // The ground under the plot is generated rock; the plot draws none of it.
  const generated = new Uint8Array(CELLS).fill(1)
  world.setBlocks(slot.key, generated, b)
  slot.ground = { family: 'volcanic', maxK: 11, meanK: 7.6, top: 7 }
  const revisions = new Map([[slot.key, { revision: 2, surveyed: Math.floor(at / 1000) }]])
  setTerrainSession({ world, revisions, surveyedKeys: new Set([slot.key]), building: new Set() } as unknown as TerrainSession)
  return slot.key
}

beforeEach(() => {
  forgetAssays()
  resetSurveyCards()
  useCyberspace.setState({ walking: true })
  useTerrain.setState({ active: true, loading: false, sheet: false, surveying: [], inventory: emptyInventory() })
})
afterEach(() => {
  shown.key = null
  setTerrainSession(null)
  useTerrain.setState({ active: false, inventory: emptyInventory() })
  useCyberspace.setState({ walking: false })
})

describe('the survey card for a plot', () => {
  it('reads "Ground: open (developed)", stamped DEVELOPED, with no hardness or ground revision, and only the placed blocks', async () => {
    const key = plotField(new Date(2026, 10, 28, 12).getTime())
    shown.key = key
    const got = (await cardFor(key))!
    expect(got.plot).toBe(true)
    expect(got.revision).toBe(0)
    openSurveyCard(key)
    const m = await mount(createElement(SurveyCard))
    try {
      await wait(20)
      expect(m.says('FIELD SURVEY')).toBe(true)
      expect(`${PLOT_LABEL} ${PLOT_VALUE}`).toBe('Ground: open (developed)')
      expect(m.says(`${PLOT_LABEL}${PLOT_VALUE}`)).toBe(true)
      expect(m.says('Ground type:')).toBe(false)
      expect(m.says('Volcanic')).toBe(false)
      expect(m.says('DEVELOPED')).toBe(true)
      expect(m.says('SURVEYED')).toBe(false)
      expect(m.says('26 NOV 2026')).toBe(true)
      expect(m.says('28 NOV 2026')).toBe(false)
      expect(m.says('HARDNESS')).toBe(false)
      // One short line where the hardness is: what a plot is for.
      expect(PLOT_NOTE).toBe('No ore here: build with blocks you carry.')
      expect(m.says(PLOT_NOTE)).toBe(true)
      expect(m.all().some((h) => h.props.role === 'meter')).toBe(false)
      expect(m.says('Ground revision')).toBe(false)
      expect(m.says('Open ground')).toBe(true)
      expect(m.says('Mined: 0 · Left: 3')).toBe(true)
      expect(m.says('Glowcore')).toBe(true)
      expect(m.says('Prismite')).toBe(true)
      expect(m.says('Gridstone')).toBe(false)
    } finally {
      await m.unmount()
    }
  })

  it('a surveyed chunk\'s card is unchanged: its ground type, SURVEYED and its revision', async () => {
    const key = plotField(new Date(2026, 10, 28, 12).getTime())
    const got = (await cardFor(key))!
    expect(got.plot).toBe(false)
    openSurveyCard(key)
    const m = await mount(createElement(SurveyCard))
    try {
      await wait(20)
      expect(m.says('Ground type:Volcanic')).toBe(true)
      expect(m.says('SURVEYED')).toBe(true)
      expect(m.says('DEVELOPED')).toBe(false)
      expect(m.says('HARDNESS')).toBe(true)
      expect(m.says('Ground revision 2')).toBe(true)
      expect(m.says(PLOT_VALUE)).toBe(false)
    } finally {
      await m.unmount()
    }
  })
})
