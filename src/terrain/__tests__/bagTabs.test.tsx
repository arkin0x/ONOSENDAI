/**
 * bagTabs.test.tsx - the TERRAIN bag's tabs (owner, 2026-12-03; INVENTORY renamed RESOURCES and SHARDS added, then MINING
 * 2026-12-05): MINING (the blocks and the sync line), SHARDS (terrain/__tests__/bagShards.test.tsx), CREW (the Crew,
 * as it was), ADVANCED (where sharing stands, and this device's builder key explained in plain words, with its button
 * asked twice). MINING each time the bag opens; the card keeps one height.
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

const calls = vi.hoisted(() => ({ retired: 0, works: true, wait: null as Promise<void> | null }))
vi.mock('../../store/terrainShare', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../store/terrainShare')>()
  return { ...real, retireDeviceKey: vi.fn(async () => { calls.retired++; await calls.wait; return calls.works }) }
})
vi.mock('../../lib/contacts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/contacts')>()),
  followsOf: vi.fn(async () => []),
}))

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createElement } from 'react'
import { mount, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { useTerrain } from '../../store/useTerrain'
import { useShare } from '../../store/terrainShare'
import { emptyInventory } from '../../lib/terrain/terrainDb'
import { InventorySheet } from '../TerrainView'
import { openBagOn } from '../openBag'
import { bagClosed, useBagOpen } from '../bagOpen'
import { useLadder } from '../../store/useLadder'
import { useCyberspace } from '../../store/useCyberspace'
import { NO_PROGRESS } from '../../lib/ladder/ladder'
import { LADDER_RUNGS } from '../../lib/ladder/rungs'

const cls = (h: Host): string => String(h.props.className ?? '')
const tabs = (m: Mounted): Host[] => m.all().filter((h) => h.type === 'button' && h.props.role === 'tab')
const selected = (m: Mounted): string[] => tabs(m).filter((h) => h.props['aria-selected'] === true).map(textOf)

beforeEach(() => {
  Object.assign(calls, { retired: 0, works: true, wait: null })
  useShare.setState({ crew: [], crewOf: [] })
  useTerrain.setState({ sheet: true, inventory: { ...emptyInventory(), counts: { 1: 12 } } })
})
afterEach(() => { useTerrain.setState({ sheet: false, inventory: emptyInventory() }) })

describe('the bag\'s tabs', () => {
  it('MINING | BLUEPRINTS | SHARDS | ITEMS | MAKE in words (the owner\'s order, MAKE last), CODEX, BADGES, CREW and ADVANCED as icons on the title line; on MINING: the blocks and the sync line, no Crew, no key', async () => {
    const m = await mount(createElement(InventorySheet))
    try {
      const worded = tabs(m).filter((h) => cls(h).split(' ').includes('terrain-sheet__tab'))
      // MAKE last, its B printed for a mouse (unified BAG plan, PR 6).
      expect(worded.map((h) => [h.props.children].flat().filter((c) => typeof c === 'string').join(''))).toEqual(['MINING', 'BLUEPRINTS', 'SHARDS', 'ITEMS', 'MAKE'])
      expect(String(worded[4]!.props.title)).toMatch(/\(B\)$/)
      // CODEX, BADGES (beside it: owner, 2026-12-19), CREW and ADVANCED: a lucide icon each, their word for assistive
      // tech and as the tooltip.
      const icons = tabs(m).filter((h) => cls(h).split(' ').includes('terrain-sheet__icontab'))
      expect(icons.map(textOf)).toEqual(['CODEX', 'BADGES', 'CREW', 'ADVANCED'])
      for (const b of icons) {
        expect((b.children[0] as Host).type).toBe('svg')
        expect(String(b.props.title)).toMatch(/^(Codex|Badges|Crew|Advanced): /)
      }
      expect(String((icons[1]!.children[0] as Host).props.className)).toContain('lucide-award')
      expect(selected(m)).toEqual(['MINING'])
      // No line of words over the tiles: the BLOCKS heading, then the blocks (no Compiler or charges held here: no TOOLS).
      expect(m.says('to equip it in slot')).toBe(false)
      expect(m.all().filter((h) => cls(h) === 'bagsection').map(textOf)).toEqual(['BLOCKS'])
      expect(m.says('INVENTORY')).toBe(false)
      expect(m.all().some((h) => cls(h).includes('terrain-invsync-wrap'))).toBe(true)
      expect(m.all().some((h) => cls(h).includes('crew'))).toBe(false)
      expect(m.says('BUILDER KEY')).toBe(false)
    } finally {
      await m.unmount()
    }
  })

  it('CREW is the Crew as it was; ADVANCED says where sharing stands and what retiring the key does', async () => {
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press('CREW')
      expect(selected(m)).toEqual(['CREW'])
      expect(m.says('Tap a block')).toBe(false)
      expect(m.all().some((h) => cls(h).split(' ').some((c) => c.startsWith('crew')))).toBe(true)
      expect(m.says('BUILDER KEY')).toBe(false)

      await m.press('ADVANCED')
      expect(selected(m)).toEqual(['ADVANCED'])
      expect(m.all().some((h) => cls(h).includes('terrain-share'))).toBe(true)
      expect(m.says('so building never asks your signer')).toBe(true)
      expect(m.says('everything the old key signed stops counting for everyone')).toBe(true)
      expect(m.says('Your blocks stay on this device')).toBe(true)
      expect(m.says('Tap a block')).toBe(false)
    } finally {
      await m.unmount()
    }
  })

  it('RETIRE THIS DEVICE\'S BUILDER KEY asks once more, then retires; one tap alone does nothing', async () => {
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press('ADVANCED')
      await m.press('RETIRE THIS DEVICE\'S BUILDER KEY')
      expect(calls.retired).toBe(0)
      expect(m.says('TAP AGAIN TO RETIRE IT')).toBe(true)
      await m.press('TAP AGAIN TO RETIRE IT')
      expect(calls.retired).toBe(1)
      expect(m.says('RETIRE THIS DEVICE\'S BUILDER KEY')).toBe(true)
      expect(m.says('Could not retire the key')).toBe(false)
    } finally {
      await m.unmount()
    }
  })

  it('RETIRE that cannot be done says so; a tap while it waits asks for no second one', async () => {
    const m = await mount(createElement(InventorySheet))
    try {
      let go = (): void => undefined
      Object.assign(calls, { works: false, wait: new Promise<void>((r) => { go = r }) })
      await m.press('ADVANCED')
      await m.press('RETIRE THIS DEVICE\'S BUILDER KEY')
      await m.press('TAP AGAIN TO RETIRE IT')
      await m.press('RETIRING IT')
      expect(calls.retired).toBe(1)
      expect(m.says('Could not retire the key')).toBe(false)
      go()
      await vi.waitFor(() => expect(m.says('Could not retire the key. Try again.')).toBe(true))
      // Tried again: the words go, and it works this time.
      Object.assign(calls, { works: true, wait: null })
      await m.press('RETIRE THIS DEVICE\'S BUILDER KEY')
      expect(m.says('Could not retire the key')).toBe(false)
      await m.press('TAP AGAIN TO RETIRE IT')
      await vi.waitFor(() => expect(m.says('RETIRE THIS DEVICE\'S BUILDER KEY')).toBe(true))
      expect(calls.retired).toBe(2)
      expect(m.says('Could not retire the key')).toBe(false)
    } finally {
      await m.unmount()
    }
  })

  it('opens on MINING each time', async () => {
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press('ADVANCED')
      useTerrain.setState({ sheet: false })
      await new Promise((r) => setTimeout(r, 10))
      useTerrain.setState({ sheet: true })
      await new Promise((r) => setTimeout(r, 10))
      expect(selected(m)).toEqual(['MINING'])
    } finally {
      await m.unmount()
    }
  })

  it('the first frame after opening again is MINING already, never the last tab (review of #1097)', async () => {
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press('CREW')
      useTerrain.setState({ sheet: false })
      await new Promise((r) => setTimeout(r, 10))
      // Read in the same turn the bag opens: no effect has had a chance to run yet.
      useTerrain.setState({ sheet: true })
      await Promise.resolve()
      const first = selected(m)
      expect(first.length === 0 || (first.length === 1 && first[0] === 'MINING')).toBe(true)
      await new Promise((r) => setTimeout(r, 10))
      expect(selected(m)).toEqual(['MINING'])
    } finally {
      await m.unmount()
    }
  })

  it('the title is BAG over its tabs, so MINING is never said twice nor stands over CREW or ADVANCED (review of #1097)', async () => {
    const m = await mount(createElement(InventorySheet))
    try {
      const title = (): string[] => m.all().filter((h) => h.type === 'h2').map((h) => String(h.props.children))
      expect(title()).toEqual(['BAG'])
      await m.press('CREW')
      expect(title()).toEqual(['BAG'])
      await m.press('ADVANCED')
      expect(title()).toEqual(['BAG'])
    } finally {
      await m.unmount()
    }
  })

  it('ADVANCED says others may not see your blocks until your next move goes out (review of #1097)', async () => {
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press('ADVANCED')
      expect(m.all().some((h) => h.type === 'p' && /Others may not see your blocks until your next move is confirmed and they go out again \(which may wait for a\s+newer release\)/.test(String(h.props.children)))).toBe(true)
    } finally {
      await m.unmount()
    }
  })

  it('44px tabs, and the card keeps one height whichever tab is shown', () => {
    const css = readFileSync(resolve(__dirname, '../../styles.css'), 'utf8')
    const rule = (sel: string): string => { const i = css.indexOf(`\n${sel} {`); expect(i).toBeGreaterThan(-1); return css.slice(i, css.indexOf('}', i)) }
    expect(rule('.terrain-sheet__tab')).toContain('height: 44px;')
    expect(css).toContain('.terrain-sheet__card--bag { height: min(680px, 100%); }')
  })
})

describe('BADGES in the Bag (owner, 2026-12-19: "badges should go in the bag modal as a badge icon button next to the codex button")', () => {
  const PK = 'cd'.repeat(32)
  const at = (earned: Record<string, number>, seen = 0): void => {
    useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: PK } })
    useLadder.setState({ owner: PK, progress: { ...NO_PROGRESS, earned, seen }, decode: null })
  }
  const icon = (m: Mounted, word: string): Host => tabs(m).find((h) => cls(h).includes('terrain-sheet__icontab') && textOf(h).startsWith(word))!
  afterEach(() => { bagClosed(); useLadder.setState({ owner: '', progress: NO_PROGRESS, decode: null }) })

  it("openBagOn('badges') opens the Bag on BADGES: its button lit, the rungs listed with their directions", async () => {
    useTerrain.setState({ sheet: false })
    at({ 'first-survey': 1_797_000_000 }, 1_797_000_000)
    openBagOn('badges')
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState().tab).toBe('badges')
    const m = await mount(createElement(InventorySheet))
    try {
      expect(selected(m)).toEqual(['BADGES'])
      expect(cls(icon(m, 'BADGES'))).toContain('is-on')
      expect(m.all().some((h) => cls(h) === 'bagbadges')).toBe(true)
      for (const r of LADDER_RUNGS) expect(m.says(r.goal)).toBe(true)
      expect(m.says(`1 / ${LADDER_RUNGS.length}`)).toBe(true)
    } finally {
      await m.unmount()
    }
  })

  it('a tap on the Award button shows BADGES; the button carries a dot while a badge is new, none once seen', async () => {
    at({ 'first-survey': 10 }, 10)
    const m = await mount(createElement(InventorySheet))
    try {
      const dot = (): boolean => icon(m, 'BADGES').children.some((c) => typeof c !== 'string' && cls(c).includes('notif__dot'))
      expect(dot()).toBe(false)
      at({ 'first-survey': 10, 'first-dig': 11 }, 10)
      await new Promise((r) => setTimeout(r, 5))
      expect(dot()).toBe(true)
      // The button itself is never clipped to the chamfer, which cut the dot off (owner, 2026-12-20): its plate is.
      expect(cls(icon(m, 'BADGES')).split(' ')).not.toContain('chamfered')
      expect(icon(m, 'BADGES').children.some((c) => typeof c !== 'string' && cls(c) === 'terrain-sheet__iconplate chamfered')).toBe(true)
      await m.press('BADGES')
      expect(selected(m)).toEqual(['BADGES'])
      // Seen (the list on screen a moment, store/useLadder.ts markBadgesSeen): the dot goes.
      useLadder.setState({ progress: { ...useLadder.getState().progress, seen: 11 } })
      await new Promise((r) => setTimeout(r, 5))
      expect(dot()).toBe(false)
    } finally {
      await m.unmount()
    }
  })
})
