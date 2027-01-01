/**
 * bagCodex.test.tsx - the BAG's CODEX (terrain/BagCodex.tsx; owner, 2026-12-14): GROUND, STATS and LANDMARKS; found
 * entries with their picture, name and first date, unfound ones a silhouette with no name; STATS the menu's mining stats
 * moved whole (the same store); PIN on a found entry picked.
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

// The chain is set by each test (useCodexFinds), not read from the store's own (empty) one.
vi.mock('../../store/codexFinds', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../store/codexFinds')>()), readCodexFinds: vi.fn(async () => {}) }))
// The test's own pin deps stand: the live ones are never lent.
vi.mock('../../store/codexPinsLive', () => ({ startCodexPins: () => {} }))
// Whether opening the CODEX reads the MINING record in (a decrypt for a signer elsewhere).
vi.mock('../../store/miningStats', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../store/miningStats')>()), nudgeMining: vi.fn() }))
vi.mock('../../lib/contacts', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/contacts')>()), followsOf: vi.fn(async () => []) }))

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { mount, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { useTerrain } from '../../store/useTerrain'
import { useCyberspace } from '../../store/useCyberspace'
import { emptyInventory } from '../../lib/terrain/terrainDb'
import { InventorySheet } from '../TerrainView'
import { bagClosed, useBagOpen } from '../bagOpen'
import { LANDFALLS_SHOWN, heldLandfalls, resetCodexSection } from '../BagCodex'
import { useCodexFinds } from '../../store/codexFinds'
import { forgetPins, setPinDeps, useCodexPins } from '../../store/codexPins'
import { localFor, miningRecordFor, noteMining, nudgeMining, setMiningDeps } from '../../store/miningStats'
import { totalsOf } from '../../lib/miningRecord'
import { emptyFinds, readFinds, PIN_FIELD, type Arrival, type ChainFinds } from '../../lib/codex'
import { setWildWellsSwitchForTest } from '../../lib/wildWells/switch'
import type { ActionEvent, NostrEvent } from '../../lib/events'

const ME = useCyberspace.getInitialState().identity.pubkey
const cls = (h: Host): string => String(h.props.className ?? '')
const has = (h: Host, c: string): boolean => cls(h).split(' ').includes(c)
const tiles = (m: Mounted): Host[] => m.all().filter((h) => h.type === 'li' && has(h, 'codex__tile'))
const found = (m: Mounted): Host[] => tiles(m).filter((h) => !has(h, 'is-dark'))
const dark = (m: Mounted): Host[] => tiles(m).filter((h) => has(h, 'is-dark'))
/** Show a section by its chip. */
async function section(m: Mounted, word: string): Promise<void> {
  const chip = m.all().find((h) => h.type === 'button' && has(h, 'codex__section') && textOf(h) === word)!
  ;(chip.props.onClick as () => void)()
  await new Promise((r) => setTimeout(r, 5))
}
const heads = (m: Mounted): string[] => m.all().filter((h) => has(h, 'codex__head')).map((h) => textOf(h))

/** A coordinate (hex) standing for a place of terrain K `k`. */
const at = (k: number, n = 0): string => (k.toString(16).padStart(2, '0') + n.toString(16).padStart(6, '0')).padEnd(64, '0')
const kOf = (hex: string): number => parseInt(hex.slice(0, 2), 16)
let seq = 0
const act = (o: Partial<ActionEvent> & { coordHex: string; createdAt: number }): ActionEvent => ({ id: `a${++seq}`, pubkey: ME, type: 'hop', name: 'hop', role: 'base', plane: 0, position: { x: 0n, y: 0n, z: 0n }, prevCoordHex: null, genesisId: null, previousId: null, proofHash: null, sector: '', ...o }) as ActionEvent

/** Dec 14, 2026 (UTC noon), and a day later. */
const DEC14 = Date.UTC(2026, 11, 14, 12) / 1000
const DEC15 = DEC14 + 86_400

/** A chain that stood in a faint blue haze and a red core, and rode to the Cyber City and a landfall. */
function chain(): ActionEvent[] {
  return [
    act({ type: 'spawn', coordHex: at(8), createdAt: DEC14 - 100 }),
    act({ coordHex: at(3), createdAt: DEC14 }),
    act({ coordHex: at(16), createdAt: DEC15 }),
    act({ type: 'hyperjump', fromHeight: 1, toHeight: 500_000, coordHex: at(8, 1), createdAt: DEC14, plane: 1 }),
    act({ type: 'hyperjump', fromHeight: 500_000, toHeight: 873_402, coordHex: at(8, 2), createdAt: DEC15, plane: 0 }),
  ]
}

let store: Map<string, string>
let sent: NostrEvent[]
let profile: NostrEvent

beforeEach(() => {
  resetCodexSection()
  forgetPins()
  store = new Map()
  setMiningDeps({ self: () => ME, live: () => false, now: () => DEC14 * 1000, storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v) }, removeItem: (k) => { store.delete(k) } }, prefs: null })
  for (let i = 0; i < 37; i++) noteMining({ type: 'survey', chunk: `c${i}` })
  noteMining({ type: 'mine', kind: 42 })
  noteMining({ type: 'mine', kind: 42 })
  noteMining({ type: 'mine', kind: 1 })
  useCodexFinds.setState({ owner: ME, finds: readFinds(emptyFinds(), chain(), 0, 99, kOf), reading: false })
  sent = []
  profile = { id: 'p', pubkey: ME, kind: 0, created_at: 1, tags: [], content: JSON.stringify({ name: 'me' }), sig: 's' }
  setPinDeps({
    self: () => ME,
    live: () => true,
    readProfile: async () => ({ event: profile, trouble: false, heard: true }),
    sign: async (t) => ({ ...t, id: `s${sent.length}`, pubkey: ME, sig: 's' }),
    publish: async (ev) => { sent.push(ev); profile = ev; return { ok: true } },
    now: () => DEC15 * 1000,
  })
  useCyberspace.setState({ live: true })
  useTerrain.setState({ sheet: true, inventory: emptyInventory() })
  useBagOpen.setState({ tab: 'codex' })
})
afterEach(() => {
  useTerrain.setState({ sheet: false, inventory: emptyInventory() })
  bagClosed()
  setMiningDeps(null)
  setPinDeps(null)
  setWildWellsSwitchForTest(null)
})

describe('the CODEX', () => {
  it('has no WELLS with wild wells off on this device, and a WELLS left chosen opens as GROUND', async () => {
    setWildWellsSwitchForTest(true)
    const on = await mount(createElement(InventorySheet))
    try { await on.press('WELLS'); expect(on.says('WATCHING')).toBe(true) } finally { await on.unmount() }
    setWildWellsSwitchForTest(false)
    useTerrain.setState({ sheet: true })
    useBagOpen.setState({ tab: 'codex' })
    const m = await mount(createElement(InventorySheet))
    try {
      const chips = m.all().filter((h) => h.type === 'button' && has(h, 'codex__section'))
      expect(chips.map(textOf)).toEqual(['GROUND', 'SPRITES', 'STATS', 'LANDMARKS'])
      expect(chips.filter((h) => has(h, 'is-on')).map(textOf)).toEqual(['GROUND'])
      expect(m.says('WATCHING')).toBe(false)
    } finally { await m.unmount() }
  })

  it('is an icon button on the title line, left of BADGES, CREW and ADVANCED (owner, 2026-12-19), not a worded tab, lit while shown, and opens on GROUND with its five sections as chips (SPRITES since 2026-12-19, WELLS since 2026-12-26)', async () => {
    setWildWellsSwitchForTest(true)
    const m = await mount(createElement(InventorySheet))
    try {
      const worded = m.all().filter((h) => h.type === 'button' && has(h, 'terrain-sheet__tab')).map((h) => [h.props.children].flat().filter((c) => typeof c === 'string').join(''))
      expect(worded).toEqual(['MINING', 'BLUEPRINTS', 'SHARDS', 'ITEMS', 'MAKE'])
      const icons = m.all().filter((h) => h.type === 'button' && has(h, 'terrain-sheet__icontab'))
      expect(icons.map(textOf)).toEqual(['CODEX', 'BADGES', 'CREW', 'ADVANCED'])
      expect(icons[0]!.children.some((k) => typeof k !== 'string' && k.type === 'svg')).toBe(true)
      expect(icons.filter((h) => has(h, 'is-on')).map(textOf)).toEqual(['CODEX'])
      expect(icons[0]!.props['aria-selected']).toBe(true)
      const chips = m.all().filter((h) => h.type === 'button' && has(h, 'codex__section'))
      expect(chips.map(textOf)).toEqual(['GROUND', 'SPRITES', 'WELLS', 'STATS', 'LANDMARKS'])
      // A lucide icon on each, no emoji anywhere.
      for (const c of chips) expect(c.children.some((k) => typeof k !== 'string' && k.type === 'svg')).toBe(true)
      expect(chips.filter((h) => has(h, 'is-on')).map(textOf)).toEqual(['GROUND'])
      expect(m.all().map(textOf).join(' ')).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u)
    } finally { await m.unmount() }
  })

  it('GROUND: NEBULAS, RARE BLOCKS and MATERIALS with how many of each are found; found ones by picture, name and first date', async () => {
    const m = await mount(createElement(InventorySheet))
    try {
      // MATERIALS: the eight, the six Well Cores and the six Wells, all out (lib/gravityWell/wellCore.ts, wellItem.ts).
      expect(heads(m)).toEqual(['NEBULAS2 / 8', 'RARE BLOCKS1 / 8', 'MATERIALS0 / 20'])
      expect(tiles(m)).toHaveLength(36)
      const words = found(m).map((h) => textOf(h))
      expect(words).toEqual(['Light blue hazeDec 14, 2026', 'Red nebula coreDec 15, 2026', 'GlowcoreDec 14, 2026'])
      // Every found tile has the 80px chamfered picture.
      for (const t of found(m)) expect(t.children.length).toBe(1)
      expect(m.all().filter((h) => has(h, 'chamfer') && has(h, 'codex-frame')).every((h) => (h.props.style as Record<string, string>)['--chamfer-size'] === '80px')).toBe(true)
    } finally { await m.unmount() }
  })

  it('an unfound entry is a silhouette: no name, no date, nothing to press, and its name said nowhere', async () => {
    const m = await mount(createElement(InventorySheet))
    try {
      expect(dark(m)).toHaveLength(33)
      for (const t of dark(m)) {
        expect(textOf(t)).toBe('')
        expect(t.props['aria-label']).toBe('Not found yet')
        const inside: Host[] = []
        const walk = (h: Host): void => { inside.push(h); for (const c of h.children) if (typeof c !== 'string') walk(c) }
        walk(t)
        expect(inside.some((h) => h.type === 'button')).toBe(false)
        expect(inside.some((h) => has(h, 'is-dark'))).toBe(true)
      }
      for (const name of ['Blue nebula', 'Blue nebula core', 'Voidpearl', 'Genesis shard', 'Relic shard']) expect(m.says(name), name).toBe(false)
      for (const words of [/\bTap\b/, /\bHold\b/, /to pin/i, /coming soon/i, /SEEDS|ANIMALS/]) expect(m.all().map(textOf).join(' ')).not.toMatch(words)
    } finally { await m.unmount() }
  })

  it('LANDMARKS: the famous blocks you arrived at, and every landfall, by height and first visit', async () => {
    const m = await mount(createElement(InventorySheet))
    try {
      await section(m, 'LANDMARKS')
      expect(heads(m)).toEqual(['FAMOUS BLOCKS1 / 8', 'LANDFALLS1'])
      expect(found(m).map((h) => textOf(h))).toEqual(['500,000Cyber CityDec 14, 2026', 'Block 873,402Dec 15, 2026'])
      expect(dark(m)).toHaveLength(7)
      expect(m.says('Genesis block')).toBe(false)
      expect(m.says('210,000')).toBe(false)
    } finally { await m.unmount() }
  })

  it('STATS: the menu\'s mining stats, from the same record and store, the sync line under them and no SAVED CHUNKS button (owner, 2026-12-21)', async () => {
    const m = await mount(createElement(InventorySheet))
    try {
      await section(m, 'STATS')
      // The section is STATS, not a second MINING beside the bag's MINING tab (owner, 2026-12-16).
      expect(m.all().filter((h) => has(h, 'codex__section') && has(h, 'is-on')).map(textOf)).toEqual(['STATS'])
      expect(m.all().filter((h) => has(h, 'codex__section')).map(textOf)).not.toContain('MINING')
      const rec = miningRecordFor(ME)
      expect(totalsOf(rec).c.surveys).toBe(37)
      const tilesOf = m.all().filter((h) => has(h, 'mining__tile')).map(textOf)
      expect(tilesOf).toContain('37Surveys')
      expect(tilesOf).toContain('3Blocks mined')
      expect(m.says('Glowcore')).toBe(true)
      expect(m.buttons('SAVED CHUNKS')).toEqual([])
      expect(m.all().some((h) => has(h, 'mining__sync'))).toBe(true)
      expect(m.all().some((h) => has(h, 'panel--mining'))).toBe(false)
    } finally { await m.unmount() }
  })

  it('a rare block\'s first date is the MINING record\'s, kept from the first one mined', () => {
    const rec = localFor(ME, undefined, false).rec
    expect(rec.first.rare42).toBe(DEC14)
    expect(rec.first.rare1).toBeUndefined()
  })
})

describe('PIN', () => {
  it('stands off with nothing picked; a found tile picked turns it on, and it pins to your profile: one kind 0, the pin\'s mark on the tile, UNPIN', async () => {
    const m = await mount(createElement(InventorySheet))
    try {
      const pin = (): Host => m.all().find((h) => h.type === 'button' && has(h, 'codex__pin'))!
      expect(pin().props.disabled).toBe(true)
      expect(textOf(pin())).toBe('PIN')
      const glow = m.all().find((h) => h.type === 'button' && has(h, 'codex__hit') && textOf(h).startsWith('Glowcore'))!
      ;(glow.props.onClick as (e: unknown) => void)({})
      await new Promise((r) => setTimeout(r, 5))
      expect(pin().props.disabled).toBe(false)
      expect(m.all().find((h) => has(h, 'codex__pinline'))!.children.map(textOf).join('|')).toMatch(/^Glowcore\|/)
      await m.press(/^PIN$/)
      expect(sent).toHaveLength(1)
      expect(sent[0]!.kind).toBe(0)
      expect(JSON.parse(sent[0]!.content)).toEqual({ name: 'me', [PIN_FIELD]: ['rare:42'] })
      expect(useCodexPins.getState().pins).toEqual(['rare:42'])
      expect(textOf(pin())).toBe('UNPIN')
      expect(tiles(m).filter((h) => has(h, 'is-pinned')).map((h) => textOf(h))).toEqual(['GlowcoreDec 14, 2026'])
      expect(m.all().some((h) => has(h, 'codex-frame__pin'))).toBe(true)
      await m.press(/^UNPIN$/)
      expect(useCodexPins.getState().pins).toEqual([])
      expect(PIN_FIELD in JSON.parse(sent[1]!.content)).toBe(false)
    } finally { await m.unmount() }
  })

  it('in LOCAL PIN stands off with a found entry picked, and nothing is said; going LIVE turns it on without opening the CODEX again', async () => {
    useCyberspace.setState({ live: false })
    const m = await mount(createElement(InventorySheet))
    try {
      const pin = (): Host => m.all().find((h) => h.type === 'button' && has(h, 'codex__pin'))!
      expect(pin().props.title).toBeUndefined()
      const glow = m.all().find((h) => h.type === 'button' && has(h, 'codex__hit') && textOf(h).startsWith('Glowcore'))!
      ;(glow.props.onClick as (e: unknown) => void)({})
      await new Promise((r) => setTimeout(r, 5))
      expect(pin().props.disabled).toBe(true)
      expect(pin().props.title).toBeUndefined()
      expect(m.all().find((h) => has(h, 'codex__pinline'))!.children.map(textOf).join('|')).toMatch(/^Glowcore\|PIN$/)
      expect(m.all().map(textOf).join(' ')).not.toMatch(/LIVE|Switch|Choose|try again|in a moment/i)
      expect(sent).toHaveLength(0)
      useCyberspace.setState({ live: true })
      await new Promise((r) => setTimeout(r, 20))
      expect(pin().props.disabled).toBe(false)
    } finally { await m.unmount() }
  })
})

describe('LANDFALLS', () => {
  it('a long chain\'s hundreds of landfalls: the most recent drawn, newest first, under the count of them all', async () => {
    const finds: ChainFinds = { ...emptyFinds(), count: 1, arrivals: {} }
    for (let i = 0; i < 300; i++) finds.arrivals[700_000 + i] = { height: 700_000 + i, first: DEC14 + i, landfall: true, coordHex: at(8, i) }
    useCodexFinds.setState({ owner: ME, finds, reading: false })
    const m = await mount(createElement(InventorySheet))
    try {
      await section(m, 'LANDMARKS')
      expect(heads(m)).toEqual(['FAMOUS BLOCKS0 / 8', 'LANDFALLS300'])
      const shown = found(m)
      expect(shown).toHaveLength(LANDFALLS_SHOWN)
      expect(textOf(shown[0]!)).toMatch(/^Block 700,299/)
      expect(textOf(shown[LANDFALLS_SHOWN - 1]!)).toMatch(new RegExp(`^Block 700,${300 - LANDFALLS_SHOWN}`))
    } finally { await m.unmount() }
  })
})

describe('while the chain is read', () => {
  const arr = (h: number): Arrival => ({ height: h, first: h, landfall: true, coordHex: at(8, h) })

  it('the landfalls shown keep their places, a new one joins at the end, and they are put in order once the read is done', () => {
    const first = heldLandfalls({ owner: '', list: [] }, ME, [arr(1), arr(2)], true)
    expect(first.shown.map((a) => a.height)).toEqual([2, 1])
    const more = heldLandfalls({ owner: ME, list: first.shown }, ME, [arr(1), arr(2), arr(3)], true)
    expect(more.shown.map((a) => a.height)).toEqual([2, 1, 3])
    expect(more.count).toBe(3)
    const done = heldLandfalls({ owner: ME, list: more.shown }, ME, [arr(1), arr(2), arr(3)], false)
    expect(done.shown.map((a) => a.height)).toEqual([3, 2, 1])
    // Full: nothing joins until the read is done.
    const full = Array.from({ length: LANDFALLS_SHOWN }, (_, i) => arr(100 + i))
    const held = heldLandfalls({ owner: ME, list: full }, ME, [...full, arr(999)], true)
    expect(held.shown).toEqual(full)
    expect(held.count).toBe(LANDFALLS_SHOWN + 1)
  })
})

describe('the MINING record read on opening', () => {
  it('a key held here reads it in at once; a signer elsewhere (bunker, Amber, an extension) is not asked to decrypt until STATS is shown', async () => {
    for (const [kind, reads] of [['local', true], ['nip46', false], ['nip07', false]] as const) {
      vi.mocked(nudgeMining).mockClear()
      useCyberspace.setState({ signerKind: kind })
      const m = await mount(createElement(InventorySheet))
      try {
        expect(vi.mocked(nudgeMining).mock.calls.length > 0, kind).toBe(reads)
      } finally { await m.unmount() }
    }
    useCyberspace.setState({ signerKind: 'local' })
  })
})


describe('the CODEX\'s list scrolls with no bar showing (owner, 2026-12-19: "it should be scrollable with no ugly scrollbars")', () => {
  const css = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
  it('the bag is under the HUD\'s one rule for invisible scrollbars, Firefox, Chromium and WebKit alike', () => {
    const rule = (re: RegExp): string => css.match(re)?.[1] ?? ''
    const plain = rule(/\n([^{}]*\.hud, \.hud \*[^{}]*)\{\s*scrollbar-width: none;/)
    expect(plain.split(',').map((x) => x.trim())).toEqual(expect.arrayContaining(['.terrain-sheet', '.terrain-sheet *']))
    const webkit = rule(/\n([^{}]*\.hud::-webkit-scrollbar[^{}]*)\{\s*display: none;/)
    expect(webkit.split(',').map((x) => x.trim())).toEqual(expect.arrayContaining(['.terrain-sheet::-webkit-scrollbar', '.terrain-sheet *::-webkit-scrollbar']))
    // Still a scroller: wheel, touch and the keys move it.
    expect(css).toMatch(/\.codex__scroll \{[^}]*overflow-y: auto;/)
  })
})
