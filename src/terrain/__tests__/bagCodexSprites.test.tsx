/**
 * bagCodexSprites.test.tsx - the CODEX's SPRITES section (terrain/BagCodexSprites.tsx) and WATCH on a sprite's card
 * (hud/SpriteModal.tsx): the Watching rows with how far each has travelled since its mark, the seen sprites under
 * their families, a tap opening the card, and the card's WATCH keeping its readout's place.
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

// The page's block data: the DECK-0011 vectors' blocks, for a reader at clock 970,600, four hours after the vectors' first wall time.
const NOW_MS = vi.hoisted(() => 1791502849000 + 4 * 3_600_000)
vi.mock('../../lib/sprites/blocks', async () => {
  const f = await import('../../lib/sprites/__tests__/spritesFixture')
  return { seedBlocks: () => f.fixtureBlocks(970600) }
})
vi.mock('../../lib/worldClock', async (orig) => ({ ...(await orig() as object), worldNow: () => NOW_MS / 1000 }))
vi.mock('../../store/codexFinds', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../store/codexFinds')>()), readCodexFinds: vi.fn(async () => {}) }))
vi.mock('../../store/codexPinsLive', () => ({ startCodexPins: () => {} }))
vi.mock('../../store/miningStats', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../store/miningStats')>()), nudgeMining: vi.fn() }))
vi.mock('../../lib/contacts', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/contacts')>()), followsOf: vi.fn(async () => []) }))

import { createElement } from 'react'
import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { CODEX_SECTIONS } from '../../lib/codex'
import { spriteOfId } from '../../lib/sprites/id'
import { MtpBook } from '../../lib/sprites/motion'
import { gibsonsOf, measure, newMark, pathNow, type PathNow } from '../../lib/sprites/watch'
import { fixtureBlocks, hash, MOVERS, spriteVectors as V, time } from '../../lib/sprites/__tests__/spritesFixture'
import { spriteDetailNow } from '../../lib/sprites'
import { SpriteCardView, SpriteModal } from '../../hud/SpriteModal'
import { closeSpriteCard, openSpriteCard, useSpriteCard } from '../../hud/spriteOffer'
import { loadSprites, noteSpritesSeen, resetSpriteWatchForTest, setSpriteWatchBlocks, spritesFor, stepSpriteTravel, useSpriteWatch, watchSprite } from '../../store/spriteWatch'
import { useCyberspace } from '../../store/useCyberspace'
import { BagCodex, resetCodexSection } from '../BagCodex'
import { CodexSprites } from '../BagCodexSprites'
import { TRAIL_SEEN_ID } from '../../lib/sprites/constants'
import { trailSpecimenOf } from '../../lib/sprites/trailFollower'
import { stirCss } from '../../hud/spriteLook'
import { noteStirColour, rarestStirColour, resetStirColours } from '../../store/stirColours'

const ME = useCyberspace.getInitialState().identity.pubkey
const T0 = 1791502849000
const idOf = (i: number): string => MOVERS[i].id
const ctx = () => ({ clock: 970600, time, hash, mtp: new MtpBook(time) })
const nowOf = (id: string, t: number): PathNow => pathNow(spriteOfId(id)!, t, ctx()) as PathNow
const cls = (h: Host): string => String(h.props.className ?? '')
const has = (h: Host, c: string): boolean => cls(h).split(' ').includes(c)
const heads = (m: Mounted): string[] => m.all().filter((h) => has(h, 'codex__head')).map((h) => textOf(h))
const rows = (m: Mounted): Host[] => m.all().filter((h) => h.type === 'li' && has(h, 'codexwatch__row'))
const tiles = (m: Mounted): Host[] => m.all().filter((h) => h.type === 'li' && has(h, 'codex__tile') && !has(h, 'codex__tile--kind'))
const kindTilesOf = (m: Mounted): Host[] => m.all().filter((h) => h.type === 'li' && has(h, 'codex__tile--kind'))
const num = (n: number): string => n.toLocaleString('en-US')

/** WATCH sprite `i` as it was at the vectors' first wall time. */
function watchAt(i: number): void {
  const n = nowOf(idOf(i), T0)
  watchSprite(idOf(i), { block: n.k, units: n.P }, T0)
}

/** How far sprite `i` has gone from T0 to the page's now, in gibsons. */
function travelled(i: number): number {
  const s = spriteOfId(idOf(i))!
  const n = nowOf(idOf(i), T0)
  return gibsonsOf(measure(s, newMark(T0, { block: n.k, units: n.P }), nowOf(idOf(i), NOW_MS), ctx()).units!)
}

beforeEach(() => {
  localStorage.clear()
  resetSpriteWatchForTest()
  resetCodexSection()
  closeSpriteCard()
  loadSprites()
})
afterEach(() => { resetSpriteWatchForTest(); closeSpriteCard() })

describe('the CODEX has a SPRITES section', () => {
  it('its chip stands after GROUND, and shows WATCHING, the KINDS to find and every family', async () => {
    expect(CODEX_SECTIONS.map((s) => s.word)).toEqual(['GROUND', 'SPRITES', 'WELLS', 'STATS', 'LANDMARKS'])
    const m = await mount(createElement(BagCodex))
    const chip = m.all().find((h) => h.type === 'button' && has(h, 'codex__section') && textOf(h) === 'SPRITES')!
    ;(chip.props.onClick as () => void)()
    await settled()
    expect(heads(m)).toEqual(['WATCHING0', 'KINDS0 / 15', 'DRIFTERS0', 'NEBULA FLOCKS0', 'CORE SPRITES0', 'VISITORS0', 'SWARMS0', 'WALL DWELLERS0', 'TRAIL FOLLOWERS0'])
    // Nothing is pinned from here: no pin line.
    expect(m.all().some((h) => has(h, 'codex__pinline'))).toBe(false)
    expect(rows(m).length + tiles(m).length).toBe(0)
    await m.unmount()
  })

  it('a watched sprite is a row: its kind, how far it has travelled since, and the block it was following then', async () => {
    watchAt(3)
    const m = await mount(createElement(CodexSprites))
    stepSpriteTravel(undefined, { ms: Infinity, turns: Infinity })
    await settled()
    expect(heads(m)[0]).toBe('WATCHING1')
    expect(rows(m).length).toBe(1)
    const words = textOf(rows(m)[0])
    expect(words).toContain('Lights')
    expect(words).toContain('Class 4 ranger, 2 cubes')
    expect(words).toContain(`Traveled${num(travelled(3))} gibsons`)
    expect(words).toContain('SinceBlock 970,520')
    expect(travelled(3)).toBeGreaterThan(0)
    await m.unmount()
  })

  it('before its path is read the row keeps its lines, with the card\'s own "Not known yet"', async () => {
    // A page that does not know the clock height yet.
    setSpriteWatchBlocks(fixtureBlocks(null))
    watchSprite(idOf(3), null, T0)
    const m = await mount(createElement(CodexSprites))
    await settled()
    expect(textOf(rows(m)[0])).toContain('TraveledNot known yet')
    expect(textOf(rows(m)[0])).toContain('SinceNot known yet')
    await m.unmount()
  })

  it('every sprite seen is a tile under its family, with the day it was first seen; a watched one is marked', async () => {
    noteSpritesSeen([idOf(1)], Date.UTC(2026, 11, 14, 12) / 1000)
    noteSpritesSeen([idOf(3)], Date.UTC(2026, 11, 15, 12) / 1000)
    watchAt(9)
    const m = await mount(createElement(CodexSprites))
    expect(heads(m)).toEqual(['WATCHING1', 'KINDS3 / 15', 'DRIFTERS3', 'NEBULA FLOCKS0', 'CORE SPRITES0', 'VISITORS0', 'SWARMS0', 'WALL DWELLERS0', 'TRAIL FOLLOWERS0'])
    // KINDS: every kind of a family of two kinds or more, each its own entry (the landfall's, the walls' and the routes' are their families' headings).
    expect(kindTilesOf(m).length).toBe(15)
    const t = tiles(m)
    // First seen first: the watched legend was seen when its watch began (the vectors' time, October).
    expect(t.map((h) => textOf(h))).toEqual(['LegendOct 8, 2026', 'HomebodyDec 14, 2026', 'RangerDec 15, 2026'])
    expect(t.map((h) => has(h, 'is-pinned'))).toEqual([true, false, false])
    await m.unmount()
  })

  it('a row or a tile tapped opens that sprite\'s card', async () => {
    noteSpritesSeen([idOf(1)], 1_800_000_000)
    watchAt(3)
    const m = await mount(createElement(CodexSprites))
    const hit = (li: Host): Host => m.all().find((h) => h.type === 'button' && (has(h, 'codexwatch__hit') || has(h, 'codex__hit')) && textOf(h) === textOf(li))!
    ;(hit(rows(m)[0]).props.onClick as (e?: unknown) => void)()
    expect(useSpriteCard.getState().id).toBe(idOf(3))
    closeSpriteCard()
    const homebody = tiles(m).find((h) => textOf(h).startsWith('Homebody'))!
    ;(hit(homebody).props.onClick as (e?: unknown) => void)()
    expect(useSpriteCard.getState().id).toBe(idOf(1))
    await m.unmount()
  })

  it('one that is gone keeps its row and its tile, marked, with how far it had got and the day it was watched from', async () => {
    const gone = V.gone[1].id as string
    localStorage.setItem(`onosendai:sprites:${ME}`, JSON.stringify({ v: 1, watched: { [gone]: { at: Date.UTC(2026, 11, 19, 12), block: 970520, from: [1, 2, 3], upTo: 970600, sum: 65536 * 1234 } }, seen: { [gone]: Date.UTC(2026, 11, 18, 12) / 1000 } }))
    loadSprites()
    const m = await mount(createElement(CodexSprites))
    stepSpriteTravel(undefined, { ms: Infinity, turns: Infinity })
    await settled()
    expect(heads(m).slice(0, 3)).toEqual(['WATCHING1', 'KINDS1 / 15', 'DRIFTERS1'])
    expect(textOf(rows(m)[0])).toBe('GONESeraphClass 15 legend, 1,024 chunksTraveled1,234 gibsonsSinceDec 19, 2026')
    expect(textOf(tiles(m)[0])).toBe('GONELegendDec 18, 2026')
    await m.unmount()
    // Its card: what it was, no VIEW, and UNWATCH takes the row away; the tile stays.
    openSpriteCard(gone)
    const c = await mount(createElement(SpriteModal))
    await settled()
    expect(c.says('SPRITE, GONE')).toBe(true)
    expect(c.says('1,234 gibsons')).toBe(true)
    expect(c.says('Since Dec 19, 2026')).toBe(true)
    expect(c.buttons('VIEW').length).toBe(0)
    await c.press('UNWATCH')
    expect(spritesFor(ME).watched).toEqual({})
    expect(spritesFor(ME).seen[gone]).toBeDefined()
    expect(useSpriteCard.getState().id).toBeNull()
    await c.unmount()
  })

  it('another identity\'s record is not shown', async () => {
    watchAt(3)
    useSpriteWatch.setState({ owner: 'b'.repeat(64) })
    const m = await mount(createElement(CodexSprites))
    // Opening reads the record of the identity on screen again.
    expect(useSpriteWatch.getState().owner).toBe(ME)
    await m.unmount()
  })
})

describe('WATCH on the card', () => {
  const detail = () => spriteDetailNow(idOf(3), null)!

  it('WATCH and its readout are there before and after, the readout empty until the sprite is watched', async () => {
    const before = await mount(createElement(SpriteCardView, { detail: detail(), yourPlane: 0, onClose: () => {}, onView: () => {}, watch: { on: false, travel: undefined, room: true, toggle: () => {} } }))
    const readout = (m: Mounted): Host => m.all().find((h) => has(h, 'spritecard__travel'))!
    expect(before.buttons('WATCH').map((b) => textOf(b))).toEqual(['WATCH'])
    expect(textOf(readout(before))).toBe('')
    await before.unmount()
    const after = await mount(createElement(SpriteCardView, { detail: detail(), yourPlane: 0, onClose: () => {}, onView: () => {}, watch: { on: true, travel: { gibsons: 1204, block: 970520 }, room: true, toggle: () => {} } }))
    expect(after.buttons('UNWATCH').length).toBe(1)
    expect(after.buttons('UNWATCH')[0].props['aria-pressed']).toBe(true)
    expect(textOf(readout(after))).toBe('Traveled1,204 gibsonssince block 970,520')
    await after.unmount()
  })

  it('the list full, WATCH stands off; a watched one can still be taken off', async () => {
    const full = await mount(createElement(SpriteCardView, { detail: detail(), yourPlane: 0, onClose: () => {}, onView: () => {}, watch: { on: false, travel: undefined, room: false, toggle: () => {} } }))
    expect(full.buttons('WATCH')[0].props.disabled).toBe(true)
    await full.unmount()
    const on = await mount(createElement(SpriteCardView, { detail: detail(), yourPlane: 0, onClose: () => {}, onView: () => {}, watch: { on: true, travel: undefined, room: false, toggle: () => {} } }))
    expect(on.buttons('UNWATCH')[0].props.disabled).toBe(false)
    await on.unmount()
  })

  it('logged out, WATCH is there and dimmed, with nothing said about why, and a press keeps nothing', async () => {
    useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: '' } })
    loadSprites()
    openSpriteCard(idOf(3))
    const m = await mount(createElement(SpriteModal))
    await settled()
    expect(m.buttons('WATCH').length).toBe(1)
    expect(m.buttons('WATCH')[0].props.disabled).toBe(true)
    expect(m.says('Log in')).toBe(false)
    expect(m.all().filter((h) => has(h, 'spritecard__travel')).length).toBe(1)
    expect(m.all().some((h) => h.props.role === 'status')).toBe(false)
    await m.unmount()
    closeSpriteCard()
    useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: ME } })
  })

  it('the open card: opening it marks nothing as seen, WATCH does and keeps its block and place, the distance follows, UNWATCH takes it off', async () => {
    openSpriteCard(idOf(3))
    const m = await mount(createElement(SpriteModal))
    await settled()
    expect(spritesFor(ME).seen[idOf(3)]).toBeUndefined()
    await m.press('WATCH')
    expect(spritesFor(ME).seen[idOf(3)]).toBeDefined()
    const now = nowOf(idOf(3), NOW_MS)
    expect(spritesFor(ME).watched[idOf(3)]).toMatchObject({ at: NOW_MS, block: now.k, from: now.P })
    stepSpriteTravel(undefined, { ms: Infinity, turns: Infinity })
    await settled()
    expect(m.says('Traveled')).toBe(true)
    expect(m.says(`0 gibsons`)).toBe(true)
    expect(m.says(`since block ${num(now.k)}`)).toBe(true)
    await m.press('UNWATCH')
    expect(spritesFor(ME).watched).toEqual({})
    expect(m.buttons('UNWATCH').length).toBe(0)
    await m.unmount()
  })
})

describe('the CODEX\'s Stirring', () => {
  const artColour = (m: Mounted): string | undefined => {
    const tile = tiles(m).find((t) => textOf(t).startsWith('Stirring'))!
    const all: Host[] = []
    const walk = (h: Host): void => { all.push(h); for (const c of (h.children ?? []) as Host[]) if (c && typeof c === 'object') walk(c) }
    walk(tile)
    return all.find((h) => cls(h).startsWith('codex-art codex-art--sprite'))?.props['data-colour'] as string | undefined
  }

  it('is drawn in the rarest colour you have seen one in, white when none, and its card says that colour', async () => {
    resetStirColours()
    noteSpritesSeen([TRAIL_SEEN_ID])
    const m = await mount(createElement(CodexSprites))
    await settled()
    expect(artColour(m)).toBe(stirCss(trailSpecimenOf('white').digest[30]))
    noteStirColour(ME, 'cyan')
    await settled()
    expect(artColour(m)).toBe(stirCss(trailSpecimenOf('cyan').digest[30]))
    noteStirColour(ME, 'gold')
    noteStirColour(ME, 'violet')
    await settled()
    expect(artColour(m)).toBe(stirCss(trailSpecimenOf('gold').digest[30]))
    // Kept on this device, for this identity only.
    resetStirColours()
    expect(rarestStirColour(ME)).toBe('gold')
    expect(rarestStirColour('c'.repeat(64))).toBe('white')
    // Its card, opened from here: the same colour.
    const c = await mount(createElement(SpriteModal))
    openSpriteCard(TRAIL_SEEN_ID)
    await settled()
    const row = c.all().find((h) => h.type === 'div' && textOf(h).startsWith('Color'))!
    expect(textOf(row)).toBe('ColorGold · very rare, about 1 in 26')
    await c.unmount()
    await m.unmount()
  })
})
