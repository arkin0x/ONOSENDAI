/**
 * savedChunks.test.tsx - starring a chunk and SAVED CHUNKS on screen (owner,
 * 2026-11-28: "you can star a survey card and keep it in the mining panel in a
 * button that triggers a modal that shows all your saved chunks and then you
 * can view the chunk and it'll show you where it's at and then you can
 * navigate to it or set it as a waypoint or set it as a heads-up display
 * target"):
 *
 * - the survey card's star: the rare-find prompt, star and unstar with UNDO,
 *   one fixed line whatever it says, its card kept with the star;
 * - SAVED CHUNKS opened from the star on the bottom row, and the list: name, finds, date, distance;
 * - the arrows from where the live camera looks, turning with it alone;
 * - a chunk's view: where it is, TARGET and VIEW in that order, SET WAYPOINT
 *   on and off, RENAME, REMOVE with UNDO in its place;
 * - no PLOT anywhere in SAVED, and no marker of its own (owner, 2026-12-06:
 *   "let's just do away with plot"); TARGET's marker as it was;
 * - the HUD TARGET in the target list, in gold, in its own plane only.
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

import { createElement } from 'react'
import { mount, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { mountHook } from '../../test/hookRoot'
import { SNAPSHOT_EVERY_MS, SurveyCard } from '../SurveyCard'
import { SavedChunks } from '../SavedChunks'
import { MiningStats } from '../../hud/MiningPanel'
import { openSaved, openSavedChunks, closeSavedChunks, toggleSavedChunks, useSavedChunksUi } from '../savedChunksUi'
import { NEW_MODES, savedByKey } from '../savedActs'
import { hereSaved, hereSpot } from '../savedHere'
import { registerEscape } from '../../hooks/useEscape'
import { DockStar } from '../TerrainDock'
import { currentPadMode } from '../../store/padMode'
import { useScan } from '../../store/useScan'
import { useBuilder } from '../../store/useBuilder'
import { useWalk } from '../../store/useWalk'
import { StarChip } from '../../hud/StarChip'
import { useStarred } from '../../store/useStarred'
import { placeName, placeSpot, starSpot } from '../../lib/starred'
import { readRecentViews } from '../../lib/viewAt'
import { useViewDraft } from '../../store/viewDraft'
import { readFileSync } from 'node:fs'
import { CARD_WATCH_MS, closeSurveyCard, openSurveyCard, resetSurveyCards } from '../surveyCardState'
import { setTerrainSession, terrainSession, useTerrain, type TerrainSession } from '../../store/useTerrain'
import { useCyberspace } from '../../store/useCyberspace'
import { useGoal, type Goal } from '../../store/useGoal'
import type { GoalPlan } from '../../lib/goalRoute'
import { useHyperspace } from '../../store/useHyperspace'
import { emptyInventory } from '../../lib/terrain/terrainDb'
import { TerrainWorld } from '../../lib/terrain/world'
import { CELLS, chunkKey, idx, type ChunkBase } from '../../lib/terrain/coords'
import { forgetAssays } from '../../lib/terrain/assay'
import { STAR_GOLD } from '../../lib/terrain/starredChunk'
import { resetStarredChunks, setStarredDeps, starChunk, renameChunk, useStarredChunks, localFor } from '../../store/starredChunks'
import { useTargets } from '../../hooks/useTargets'
import type { ChunkSnapshot } from '../../lib/starredChunksRecord'
import { cameraPose } from '../../lib/cameraPose'
import { Euler, Vector3 } from 'three'

const ME = 'a'.repeat(64)
/** Where you are, as a spot to save (terrain/savedActs.ts hereSpot). */
const hereOfForTest = (): ReturnType<typeof hereSpot> => hereSpot(useCyberspace.getState())
const BASE: ChunkBase = { x: 0x1234567890abcdef12340n, y: 0xfedcba0987654321fed80n, z: 0x0f0f0f0f0f0f0f0f0f0e0n, plane: 0 }
const at = (dx: number, dy: number, dz: number, plane = 0): string => chunkKey({ x: BASE.x + BigInt(dx * 32), y: BASE.y + BigInt(dy * 32), z: BASE.z + BigInt(dz * 32), plane })
const snap = (glow = 2): ChunkSnapshot => ({ g: 'volcanic', k: 14, m: 11, r: [[42, glow, 0, 1], [7, 40, 3, 0], [1, 9000, 12, 1]], d: '07'.repeat(24) + '00'.repeat(8), v: 1795799000 })
const cls = (h: Host): string => String(h.props.className ?? '')
const find = (m: Mounted, c: string): Host[] => m.all().filter((h) => cls(h).split(' ').includes(c))

/** A field with one chunk: Gridstone, a buried Glowcore (when `glow`), an open layer on top. */
function field(glow = true): string {
  const world = new TerrainWorld(BASE, { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } })
  const slot = world.slotAt(0, 0, 0, true)!
  const b = new Uint8Array(CELLS).fill(1)
  for (let o = 31 * 1024; o < CELLS; o++) b[o] = 0
  if (glow) { b[idx(10, 10, 10)] = 42; b[idx(12, 10, 10)] = 42 }
  world.setBlocks(slot.key, b, b.slice())
  slot.ground = { family: 'volcanic', maxK: 11, meanK: 7.6, top: 7 }
  const revisions = new Map([[slot.key, { revision: 2, surveyed: 1795799000 }]])
  setTerrainSession({ world, revisions, surveyedKeys: new Set([slot.key]), building: new Set() } as unknown as TerrainSession)
  return slot.key
}

beforeEach(() => {
  forgetAssays()
  resetSurveyCards()
  resetStarredChunks()
  setStarredDeps({ self: () => ME, live: () => false, storage: null, prefs: null })
  // You are in the middle of the base chunk, facing the sun, in dataspace.
  const head = { x: BASE.x + 16n, y: BASE.y + 16n, z: BASE.z + 16n }
  useCyberspace.setState({ walking: false, position: head, cursor: head, headPlane: 0, plane: 0, anchorPlane: 0 })
  useTerrain.setState({ active: true, loading: false, sheet: false, surveying: [], inventory: emptyInventory() })
  useGoal.setState({ goal: null })
})
afterEach(() => {
  closeSavedChunks()
  setTerrainSession(null)
  useTerrain.setState({ active: false, inventory: emptyInventory() })
  resetStarredChunks()
  setStarredDeps(null)
})

describe('the survey card\'s star', () => {
  it('a rare find asks to be starred; the star saves it with its card; again takes it off, with UNDO; one fixed line throughout', async () => {
    const key = field(true)
    openSurveyCard(key)
    const m = await mount(createElement(SurveyCard))
    try {
      const star = (): Host => find(m, 'survey-card__star')[0]
      const line = (): Host => find(m, 'survey-star')[0]
      expect(textOf(line())).toBe('Glowcore here. Star this chunk to find it again.')
      expect(cls(star())).toContain('is-asking')
      expect(star().props['aria-pressed']).toBe(false)
      ;(star().props.onClick as () => void)()
      await new Promise((r) => setTimeout(r, 10))
      expect(useStarredChunks.getState().keys.has(key)).toBe(true)
      expect(star().props['aria-pressed']).toBe(true)
      expect(cls(star())).not.toContain('is-asking')
      expect(textOf(line())).toBe('Glowcore here. Saved: SAVED CHUNKS')
      // Its card went with it: two Glowcore, the ground, the hardness.
      const e = localFor(ME).rec.e[key]
      expect(e.s?.r[0]).toEqual([42, 2, 0, 0])
      expect(e.s?.g).toBe('volcanic')
      expect(e.s?.k).toBe(11)
      // The Saved line opens SAVED CHUNKS at this chunk.
      await m.press('SAVED CHUNKS')
      expect(useSavedChunksUi.getState()).toEqual({ open: true, view: key, tab: 'chunks' })
      closeSavedChunks()
      // Again: off, with UNDO in the same line.
      ;(star().props.onClick as () => void)()
      await new Promise((r) => setTimeout(r, 10))
      expect(useStarredChunks.getState().keys.has(key)).toBe(false)
      expect(textOf(line())).toBe('Taken off your saved chunks.UNDO')
      await m.press('UNDO')
      expect(useStarredChunks.getState().keys.has(key)).toBe(true)
      // Always the one line element, one class: nothing on the card moves.
      expect(find(m, 'survey-star')).toHaveLength(1)
    } finally {
      await m.unmount()
    }
  })

  it('while you mine with a saved chunk\'s card open, its kept card is updated at most every ten seconds, and as the card closes', async () => {
    const key = field(true)
    starChunk(key, undefined)
    openSurveyCard(key)
    const m = await mount(createElement(SurveyCard))
    let unmounted = false
    try {
      await new Promise((r) => setTimeout(r, 20))
      // Kept as the card first counts.
      const first = localFor(ME).rec.e[key].s
      expect(first?.r[0][1]).toBe(2)
      // You mine both Glowcore: the card counts again (four times a second at most), the kept card waits.
      const slot = terrainSession!.world.slotByKey(key)!
      slot.blocks![idx(10, 10, 10)] = 0; slot.blocks![idx(12, 10, 10)] = 0; slot.version++
      await new Promise((r) => setTimeout(r, CARD_WATCH_MS + 120))
      expect(m.all().filter((h) => cls(h).split(' ').includes('survey-row')).map(textOf)[0]).toMatch(/^Glowcore/)
      expect(localFor(ME).rec.e[key].s?.r[0][1]).toBe(2)
      expect(SNAPSHOT_EVERY_MS).toBe(10_000)
      // Closing the card keeps its last count.
      closeSurveyCard()
      await m.unmount()
      unmounted = true
      expect(localFor(ME).rec.e[key].s?.r[0][1]).toBe(0)
    } finally {
      if (!unmounted) await m.unmount()
    }
  })

  it('a card with nothing rare offers the star quietly', async () => {
    const key = field(false)
    openSurveyCard(key)
    const m = await mount(createElement(SurveyCard))
    try {
      expect(textOf(find(m, 'survey-star')[0])).toBe('Star this chunk to find it again.')
      expect(cls(find(m, 'survey-card__star')[0])).not.toContain('is-asking')
    } finally {
      await m.unmount()
    }
  })
})

describe('SAVED CHUNKS', () => {
  it('the star on the bottom row (T) opens the list; the CODEX\'s STATS has no button for it (owner, 2026-12-21)', async () => {
    starChunk(at(0, 0, 3), snap())
    starChunk(at(2, 0, 0), snap())
    const m = await mount(createElement(MiningStats))
    try {
      expect(m.all().filter((h) => h.type === 'button' && textOf(h).includes('SAVED CHUNKS'))).toEqual([])
      toggleSavedChunks()
      expect(useSavedChunksUi.getState()).toEqual({ open: true, view: null, tab: 'chunks' })
    } finally {
      await m.unmount()
    }
  })

  it('lists each saved chunk with its name, finds, date and distance; the arrow at rest reads as facing the sun', async () => {
    starChunk(at(0, 0, 3), snap())
    starChunk(at(2, 0, 0), snap(0))
    renameChunk(at(2, 0, 0), 'Cinder ridge')
    openSavedChunks()
    const m = await mount(createElement(SavedChunks))
    try {
      const rows = find(m, 'saved-row')
      expect(rows).toHaveLength(2)
      const texts = rows.map(textOf)
      expect(texts.some((t) => t.includes('Glowcore ×2, Cinderrock ×40') && t.includes('Volcanic ground · Hardness 14 / 16') && t.includes('3 chunks'))).toBe(true)
      expect(texts.some((t) => t.includes('Cinder ridge') && t.includes('Cinderrock ×40') && t.includes('2 chunks'))).toBe(true)
      expect(texts.every((t) => /Saved \d{1,2} [A-Z][a-z]{2} \d{4}/.test(t))).toBe(true)
      // Ahead (+Z) points up the compass; to the right (+X) points right.
      const arrows = find(m, 'saved-arrow').map((h) => (h.props.style as Record<string, string>)['--deg'])
      expect(arrows.sort()).toEqual(['0deg', '90deg'])
    } finally {
      await m.unmount()
    }
  })

  it('the arrows follow the live camera: turned away from the sun, its chunk is behind you; the camera turning alone turns them', async () => {
    starChunk(at(0, 0, 3), snap())
    starChunk(at(2, 0, 0), snap(0))
    const g = globalThis as { requestAnimationFrame?: unknown; cancelAnimationFrame?: unknown }
    const real = { raf: g.requestAnimationFrame, cancel: g.cancelAnimationFrame }
    const frames: Array<(t: number) => void> = []
    g.requestAnimationFrame = (cb: (t: number) => void): number => frames.push(cb)
    g.cancelAnimationFrame = (): void => {}
    const Y = new Vector3(0, 1, 0)
    // The camera turned round: the black sun behind you.
    cameraPose.setFromAxisAngle(Y, Math.PI)
    openSavedChunks()
    const m = await mount(createElement(SavedChunks))
    const arrows = (): string[] => find(m, 'saved-arrow').map((h) => (h.props.style as Record<string, string>)['--deg']).sort()
    const frame = async (): Promise<void> => { for (const cb of frames.splice(0)) cb(0); await new Promise((r) => setTimeout(r, 5)) }
    try {
      await frame()
      // The sun's chunk (+Z) behind you; +X on your left.
      expect(arrows()).toEqual(['180deg', '270deg'])
      // Only the camera turns, a quarter to the right of facing the sun: +X ahead, the sun's chunk on your left.
      cameraPose.setFromAxisAngle(Y, -Math.PI / 2)
      await frame()
      expect(arrows()).toEqual(['0deg', '270deg'])
      // A turn under a degree draws nothing new.
      cameraPose.setFromAxisAngle(Y, -Math.PI / 2 - 0.01)
      await frame()
      expect(arrows()).toEqual(['0deg', '270deg'])
      // Looking straight down keeps the heading.
      cameraPose.setFromEuler(new Euler(-Math.PI / 2, -Math.PI / 2, 0, 'YXZ'))
      await frame()
      expect(arrows()).toEqual(['0deg', '270deg'])
    } finally {
      await m.unmount()
      cameraPose.identity()
      g.requestAnimationFrame = real.raf
      g.cancelAnimationFrame = real.cancel
    }
  })

  it('a chunk\'s view: where it is, TARGET and VIEW in that order, SET WAYPOINT and TARGET each toggle, REMOVE leaves UNDO in its place', async () => {
    const key = at(1, 2, 3)
    starChunk(key, snap())
    starChunk(at(0, 0, 9), snap())
    openSavedChunks(key)
    const m = await mount(createElement(SavedChunks))
    try {
      expect(m.says('WHERE IT IS')).toBe(true)
      expect(m.says('3 chunks')).toBe(true)
      expect(m.says('96 gibsons')).toBe(true)
      expect(m.says('Ahead')).toBe(true)
      expect(m.says('64 gibsons above you')).toBe(true)
      expect(m.says('Facing the sun')).toBe(false)
      expect(m.all().some((h) => h.type === 'svg' && cls(h).includes('saved-locator'))).toBe(true)
      // The saved card, in the field card's parts.
      expect(m.says('STARRED')).toBe(true)
      expect(m.says('FINDS')).toBe(true)
      expect(find(m, 'survey-row')).toHaveLength(3)

      // The main row: TARGET and VIEW, in that order, the words and icons of the rows (owner, 2026-12-03; PLOT gone, 2026-12-06).
      const main = m.all().filter((h) => h.type === 'button' && cls(h).includes('saved-act--main'))
      expect(main.map(textOf)).toEqual(['TARGET', 'VIEW'])
      // None of the old words is left on the screen.
      for (const old of ['NAVIGATE', 'HUD TARGET', 'GO', 'PLOT']) expect(m.buttons(old)).toHaveLength(0)
      await m.press('SET WAYPOINT')
      expect(useStarredChunks.getState().guide).toEqual({ key, waypoint: true, hud: false })
      expect(m.says('WAYPOINT ON')).toBe(true)
      await m.press('TARGET')
      expect(useStarredChunks.getState().guide).toEqual({ key, waypoint: true, hud: true })
      await m.press('WAYPOINT ON')
      expect(useStarredChunks.getState().guide).toEqual({ key, waypoint: false, hud: true })
      await m.press('TARGET')
      expect(useStarredChunks.getState().guide).toBeNull()

      await m.press('RENAME')
      const input = m.all().find((h) => h.type === 'input')!
      ;(input.props.onChange as (e: unknown) => void)({ target: { value: 'Glowcore cave' } })
      await new Promise((r) => setTimeout(r, 5))
      const form = m.all().find((h) => h.type === 'form')!
      ;(form.props.onSubmit as (e: unknown) => void)({ preventDefault: () => {} })
      await new Promise((r) => setTimeout(r, 10))
      expect(localFor(ME).rec.e[key].n).toBe('Glowcore cave')
      expect(m.says('Glowcore cave')).toBe(true)

      await m.press('REMOVE')
      expect(useStarredChunks.getState().keys.has(key)).toBe(false)
      expect(useSavedChunksUi.getState().view).toBeNull()
      expect(m.says('Removed Glowcore cave')).toBe(true)
      // The UNDO row takes the removed row's place: two rows still.
      expect(find(m, 'saved-row')).toHaveLength(2)
      await m.press('UNDO')
      expect(useStarredChunks.getState().keys.has(key)).toBe(true)
      expect(localFor(ME).rec.e[key].n).toBe('Glowcore cave')
    } finally {
      await m.unmount()
    }
  })

  it('no PLOT anywhere in SAVED: not on a chunk\'s row, its view or a place\'s row, and no code left to plot with (owner, 2026-12-06)', async () => {
    const key = at(1, 0, 2)
    starChunk(key, snap())
    useStarred.getState().add(placeSpot({ ...useCyberspace.getState().position, x: useCyberspace.getState().position.x + 64n }, 0), 7)
    const plotted = (m: Mounted): Host[] => m.all().filter((h) => h.type === 'button' && (/\bPLOT\b/.test(textOf(h)) || /^Plot /.test(String(h.props['aria-label'] ?? '')) || /PLOT/.test(String(h.props.title ?? ''))))
    try {
      for (const open of [() => openSavedChunks(), () => openSavedChunks(key), () => openSaved('places')]) {
        open()
        const m = await mount(createElement(SavedChunks))
        try {
          expect(m.all().some((h) => h.type === 'button' && cls(h).includes('saved-act'))).toBe(true)
          expect(plotted(m)).toEqual([])
        } finally { await m.unmount() }
        closeSavedChunks()
      }
      const acts = await import('../savedActs')
      const chunks = await import('../SavedChunks')
      const places = await import('../SavedPlaces')
      expect('plotTo' in acts).toBe(false)
      expect('PlotAct' in chunks).toBe(false)
      expect('plotPlace' in places).toBe(false)
    } finally {
      useStarred.setState({ places: [], removed: null })
    }
  })

  it('no PLOT marker: a goal shaped as PLOT left it is just a goal, never a marker; TARGET\'s own marker works as before', async () => {
    const key = at(1, 0, 2)
    starChunk(key, snap())
    const centre = { x: BASE.x + 32n + 16n, y: BASE.y + 16n, z: BASE.z + 64n + 16n }
    // A goal with the old field on it (never saved, but one may be in memory across a reload of this code): no marker,
    // nothing thrown, and standing in its chunk does not clear it the way PLOT's did.
    const plan = { kind: 'direct' } as unknown as GoalPlan
    useGoal.setState({ goal: { target: { ...centre }, plane: 0, label: 'Old plot', plan, plotted: true } as Goal })
    const h = mountHook(() => useTargets(), {})
    try {
      expect(h.current().some((x) => x.id === 'plot')).toBe(false)
      expect(h.current().some((x) => x.color === STAR_GOLD)).toBe(false)
      useCyberspace.setState({ position: { ...centre }, cursor: { ...centre } })
      await new Promise((r) => setTimeout(r, 10))
      expect(useGoal.getState().goal?.label).toBe('Old plot')
      useGoal.setState({ goal: null })
      // TARGET on a chunk's row: its gold marker at the chunk's centre, with its name, exactly as before.
      openSavedChunks()
      const m = await mount(createElement(SavedChunks))
      try {
        const target = m.all().find((h2) => h2.type === 'button' && /^Target /.test(String(h2.props['aria-label'] ?? '')))!
        ;(target.props.onClick as () => void)()
        await new Promise((r) => setTimeout(r, 10))
      } finally { await m.unmount() }
      expect(useStarredChunks.getState().guide).toEqual({ key, waypoint: false, hud: true })
      expect(h.current().filter((x) => x.color === STAR_GOLD)).toEqual([expect.objectContaining({ id: 'starred-chunk', label: 'GLOWCORE ×2, CINDERROCK ×40', at: centre })])
    } finally { await h.unmount() }
  })
})

describe('the HUD TARGET', () => {
  it('is in the target list in gold at the chunk\'s centre while on, in its own plane only, and gone when off', async () => {
    const key = at(4, 0, 0)
    starChunk(key, snap())
    const h = mountHook(() => useTargets(), {})
    try {
      expect(h.current().some((t) => t.id === 'starred-chunk')).toBe(false)
      useStarredChunks.setState({ guide: { key, waypoint: false, hud: true } })
      await new Promise((r) => setTimeout(r, 10))
      const t = h.current().find((x) => x.id === 'starred-chunk')
      expect(t).toMatchObject({ color: STAR_GOLD, label: 'GLOWCORE ×2, CINDERROCK ×40', at: { x: BASE.x + 128n + 16n, y: BASE.y + 16n, z: BASE.z + 16n } })
      // The scene in ideaspace: a dataspace chunk is not a place there.
      useCyberspace.setState({ anchorPlane: 1 })
      await new Promise((r) => setTimeout(r, 10))
      expect(h.current().some((x) => x.id === 'starred-chunk')).toBe(false)
      useCyberspace.setState({ anchorPlane: 0 })
      useStarredChunks.setState({ guide: { key, waypoint: true, hud: false } })
      await new Promise((r) => setTimeout(r, 10))
      expect(h.current().some((x) => x.id === 'starred-chunk')).toBe(false)
    } finally {
      await h.unmount()
    }
  })
})

/**
 * SAVED (owner, 2026-12-03: "maybe it brings up the saved chunks model and this model does double duty as a saved
 * coordinate model as well"): one sheet from either star, CHUNKS and PLACES, the one action on top by where you are.
 */
describe('SAVED: CHUNKS and PLACES', () => {
  const byLabel = (m: Mounted, re: RegExp): Host | undefined => m.all().find((h) => h.type === 'button' && re.test(String(h.props['aria-label'] ?? '')))
  const tap = async (h: Host | undefined): Promise<void> => { expect(h).toBeDefined(); (h!.props.onClick as () => void)(); await new Promise((r) => setTimeout(r, 10)) }
  beforeEach(() => { useStarred.setState({ places: [], removed: null }) })
  afterEach(() => { useStarred.setState({ places: [], removed: null }) })

  it('the star beside CHAT opens it on PLACES; MAIN\'s star and G + Space on CHUNKS; nothing else remembered', async () => {
    useTerrain.setState({ active: false })
    const head = useCyberspace.getState().position
    useCyberspace.setState({ cursor: { ...head, z: head.z + 96n } })
    const chip = await mount(createElement(StarChip))
    try {
      await tap(chip.all().find((h) => h.type === 'button' && cls(h).includes('starchip')))
      expect(useSavedChunksUi.getState()).toEqual({ open: true, view: null, tab: 'places' })
    } finally {
      await chip.unmount()
    }
    closeSavedChunks()
    toggleSavedChunks()
    expect(useSavedChunksUi.getState()).toEqual({ open: true, view: null, tab: 'chunks' })
    toggleSavedChunks()
    expect(useSavedChunksUi.getState().open).toBe(false)
  })

  it('MAIN: SAVE THIS CHUNK saves the chunk you stand in, on CHUNKS; REMOVE THIS CHUNK takes it off with UNDO', async () => {
    const here = at(0, 0, 0)
    openSaved('places')
    const m = await mount(createElement(SavedChunks))
    try {
      // Both, side by side, always (owner, 2026-12-03: "50%/50%").
      expect(m.buttons('SAVE THIS CHUNK')).toHaveLength(1)
      expect(m.buttons('SAVE THIS COORD')).toHaveLength(1)
      const pair = find(m, 'saved-heres')[0]
      expect(pair).toBeDefined()
      await m.press('SAVE THIS CHUNK')
      expect(useStarredChunks.getState().keys.has(here)).toBe(true)
      expect(useSavedChunksUi.getState().tab).toBe('chunks')
      expect(find(m, 'saved-row')).toHaveLength(1)
      expect(m.says('You are here')).toBe(true)
      await m.press('REMOVE THIS CHUNK')
      expect(useStarredChunks.getState().keys.has(here)).toBe(false)
      expect(m.says('UNDO')).toBe(true)
    } finally {
      await m.unmount()
    }
  })

  it('off your avatar: SAVE THIS COORD saves the spot, asks its nickname in place, and its row has TARGET, GLYPH and VIEW', async () => {
    useTerrain.setState({ active: false })
    const head = useCyberspace.getState().position
    const spot = { ...head, z: head.z + 96n }
    useCyberspace.setState({ cursor: spot })
    openSaved('chunks')
    const m = await mount(createElement(SavedChunks))
    try {
      expect(m.buttons('SAVE THIS CHUNK')).toHaveLength(1)
      await m.press('SAVE THIS COORD')
      expect(useStarred.getState().places).toHaveLength(1)
      expect(useSavedChunksUi.getState().tab).toBe('places')
      // The nickname, in the new row's place.
      const input = m.all().find((h) => h.type === 'input')!
      ;(input.props.onChange as (e: unknown) => void)({ target: { value: 'Quiet corner' } })
      await new Promise((r) => setTimeout(r, 5))
      const form = m.all().find((h) => h.type === 'form')!
      ;(form.props.onSubmit as (e: unknown) => void)({ preventDefault: () => {} })
      await new Promise((r) => setTimeout(r, 10))
      expect(useStarred.getState().places[0].nickname).toBe('Quiet corner')
      expect(m.says('Quiet corner')).toBe(true)
      expect(m.says('3 chunks')).toBe(true)
      expect(m.buttons('REMOVE THIS COORD')).toHaveLength(1)
      // A double tap on the button that just said SAVE: the row stays as one line with UNDO, and UNDO brings it back.
      await m.press('REMOVE THIS COORD')
      expect(useStarred.getState().places).toHaveLength(0)
      expect(m.says('Removed Quiet corner')).toBe(true)
      await m.press(/UNDO/)
      expect(useStarred.getState().places.map((p) => p.nickname)).toEqual(['Quiet corner'])
      expect(useStarred.getState().removed).toBeNull()
      // TARGET (owner, 2026-12-24), GLYPH, then VIEW, on its row (PLOT gone, owner, 2026-12-06; GLYPH left of VIEW, owner, 2026-12-19).
      expect(m.all().filter((h) => h.type === 'button' && cls(h).includes('saved-act--row')).map((h) => String(h.props['aria-label']))).toEqual(['Target Quiet corner', 'Make glyphs for Quiet corner', 'View Quiet corner'])
    } finally {
      await m.unmount()
    }
  })

  it('a place\'s row: VIEW views it at its zoom; a tap on the row renames, and REMOVE in the rename row takes it off', async () => {
    useTerrain.setState({ active: false })
    const head = useCyberspace.getState().position
    useCyberspace.setState({ cursor: { ...head, x: head.x + 64n } })
    useStarred.getState().toggle(starSpot(useCyberspace.getState())!, 7)
    useCyberspace.setState({ cursor: head })
    openSaved('places')
    const m = await mount(createElement(SavedChunks))
    try {
      // At your avatar SAVE THIS COORD is there too, for the gibson you stand on.
      expect(m.buttons('SAVE THIS COORD')).toHaveLength(1)
      expect(m.buttons('SAVE THIS COORD')[0].props.disabled).toBeFalsy()
      const p = useStarred.getState().places[0]
      // Three actions on the row: TARGET (the chunk's own button; owner, 2026-12-24), GLYPH, then VIEW, the eye (owner, 2026-12-03; PLOT gone, 2026-12-06; GLYPH, 2026-12-19).
      expect(m.all().filter((h) => h.type === 'button' && cls(h).includes('saved-act--row')).map(textOf)).toEqual(['TARGET', 'GLYPH', 'VIEW'])
      expect(m.all().filter((h) => h.type === 'button' && cls(h).includes('saved-act--row')).map((h) => String(h.props['aria-label']))).toEqual([expect.stringMatching(/^Target /), expect.stringMatching(/^Make glyphs for /), expect.stringMatching(/^View /)])
      await tap(byLabel(m, /Rename or remove it$/))
      // REMOVE stands first in the rename row, away from keep and cancel.
      const edit = m.all().filter((h) => h.type === 'button' && cls(h).includes('saved-act--row')).map((h) => String(h.props['aria-label']))
      expect(edit[0]).toMatch(/^Remove .* from your saved places/)
      expect(edit.slice(1)).toEqual(['Keep this name', 'Leave the name as it was'])
      await tap(byLabel(m, /^Remove .* from your saved places/))
      expect(useStarred.getState().places).toHaveLength(0)
      // A place here is on this device only: its row stays as one line with UNDO, which brings it back whole.
      expect(m.says(`Removed ${placeName(p)}`)).toBe(true)
      await m.press(/UNDO/)
      expect(useStarred.getState().places).toEqual([p])
      await new Promise((r) => setTimeout(r, 10))
      useViewDraft.getState().setText('')
      await tap(byLabel(m, /^View /))
      const s = useCyberspace.getState()
      expect(s.focus?.position).toEqual({ ...head, x: head.x + 64n })
      expect(s.scaleExp).toBe(7)
      expect(useSavedChunksUi.getState().open).toBe(false)
      // As a tap in the POSITION panel's list: the View field filled, and the place at the top of RECENT.
      expect(useViewDraft.getState().text).toBe(p.input)
      expect(readRecentViews()[0]).toMatchObject({ label: placeName(p), plane: p.plane })
    } finally {
      await m.unmount()
      useCyberspace.getState().clearFocus()
    }
  })

  it('SAVE THIS COORD with a rename open closes it and asks the new place\'s nickname', async () => {
    useTerrain.setState({ active: false })
    const head = useCyberspace.getState().position
    useCyberspace.setState({ cursor: { ...head, x: head.x + 64n } })
    useStarred.getState().add(starSpot(useCyberspace.getState())!, 7)
    useCyberspace.setState({ cursor: { ...head, z: head.z + 96n } })
    openSaved('places')
    const m = await mount(createElement(SavedChunks))
    try {
      await tap(byLabel(m, /Rename or remove it$/))
      expect(m.all().filter((h) => h.type === 'input')).toHaveLength(1)
      await m.press('SAVE THIS COORD')
      expect(useStarred.getState().places).toHaveLength(2)
      const inputs = m.all().filter((h) => h.type === 'input')
      expect(inputs).toHaveLength(1)
      expect(inputs[0].props.placeholder).toBe('Nickname (optional)')
    } finally {
      await m.unmount()
    }
  })

  it('a tap on another row while the new place asks its nickname: the prompt closes, keeping what was typed, and the tap is acted on', async () => {
    useTerrain.setState({ active: false })
    const head = useCyberspace.getState().position
    useCyberspace.setState({ cursor: { ...head, x: head.x + 64n } })
    useStarred.getState().add(starSpot(useCyberspace.getState())!, 7)
    useCyberspace.setState({ cursor: { ...head, z: head.z + 96n } })
    openSaved('places')
    const m = await mount(createElement(SavedChunks))
    try {
      await m.press('SAVE THIS COORD')
      const asked = m.all().filter((h) => h.type === 'input')
      expect(asked[0].props.placeholder).toBe('Nickname (optional)')
      ;(asked[0].props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'Rooftop' } })
      await new Promise((r) => setTimeout(r, 10))
      // The older place's row: its rename opens, and the new place keeps the name typed so far.
      await tap(byLabel(m, /Rename or remove it$/))
      expect(useStarred.getState().places.some((p) => p.nickname === 'Rooftop')).toBe(true)
      const inputs = m.all().filter((h) => h.type === 'input')
      expect(inputs).toHaveLength(1)
      expect(inputs[0].props.placeholder).not.toBe('Nickname (optional)')
    } finally {
      await m.unmount()
    }
  })

  it('a chunk\'s row: TARGET, GLYPH and VIEW in that order; TARGET on and off', async () => {
    const key = at(1, 0, 2)
    starChunk(key, snap())
    openSavedChunks()
    const m = await mount(createElement(SavedChunks))
    try {
      expect(m.all().filter((h) => h.type === 'button' && cls(h).includes('saved-act--row')).map(textOf)).toEqual(['TARGET', 'GLYPH', 'VIEW'])
      await tap(byLabel(m, /^Target /))
      expect(useStarredChunks.getState().guide).toEqual({ key, waypoint: false, hud: true })
      await tap(byLabel(m, /^Take the target off /))
      expect(useStarredChunks.getState().guide).toBeNull()
    } finally {
      await m.unmount()
    }
  })

  it('the top and the tabs keep their height: 48px action, 44px tabs, 44px row actions', () => {
    const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8')
    const rule = (sel: string): string => { const i = css.indexOf(`\n${sel} {`); expect(i).toBeGreaterThan(-1); return css.slice(i, css.indexOf('}', i)) }
    expect(rule('.saved-here')).toContain('height: 48px;')
    expect(rule('.saved-heres')).toContain('grid-template-columns: repeat(2, minmax(0, 1fr));')
    expect(rule('.saved-tab')).toContain('height: 44px;')
    expect(rule('.saved-acts')).toContain('grid-template-columns: 44px;')
    expect(rule('.saved-acts--two')).toContain('grid-template-columns: 44px 44px;')
    expect(rule('.saved-acts--three')).toContain('grid-template-columns: 44px 44px 44px;')
    expect(rule('.saved-glyph__save')).toContain('height: 44px;')
  })
})

/**
 * The owner's SAVED redesign (2026-12-03): no action ever lands in an old mode, both saves always on top, the star
 * gold only for where you are, where you are outlined in the list, PLACES first on a saved place, and T.
 */
describe('SAVED never leaves MAIN or VIEW for an old mode', () => {
  const byLabel = (m: Mounted, re: RegExp): Host | undefined => m.all().find((h) => h.type === 'button' && re.test(String(h.props['aria-label'] ?? '')))
  const tap = async (h: Host | undefined): Promise<void> => { expect(h).toBeDefined(); (h!.props.onClick as () => void)(); await new Promise((r) => setTimeout(r, 10)) }
  let sync: ReturnType<typeof useHyperspace.getState>['sync']
  /** MAIN, walking: the case where the old GO dropped WALK for the old HOP. */
  const walkingInMain = (): void => {
    const head = useCyberspace.getState().position
    useCyberspace.setState({ walking: true, cursor: { ...head } })
    useTerrain.setState({ active: true })
    useCyberspace.getState().clearFocus()
    expect(currentPadMode()).toBe('terrain')
  }
  const neverOld = (): void => {
    expect(NEW_MODES).toContain(currentPadMode())
    expect(useBuilder.getState().active).toBe(false)
    expect(useScan.getState().active).toBe(false)
  }
  beforeEach(() => {
    useStarred.setState({ places: [], removed: null })
    sync = { ...useHyperspace.getState().sync }
    useHyperspace.setState({ sync: { ...sync, status: 'ready' }, tipHeight: 0 })
  })
  afterEach(() => {
    vi.restoreAllMocks()
    useStarred.setState({ places: [], removed: null })
    useHyperspace.setState({ sync, tipHeight: null })
    useCyberspace.setState({ walking: false })
    useCyberspace.getState().clearFocus()
  })

  it('a chunk\'s row: TARGET keeps MAIN and its walk, VIEW opens VIEW; never an old mode', async () => {
    const exit = vi.spyOn(useWalk.getState(), 'exit')
    const key = at(1, 0, 2)
    starChunk(key, snap())
    for (const act of [/^Target /, /^View /]) {
      walkingInMain()
      openSavedChunks()
      const m = await mount(createElement(SavedChunks))
      try {
        const before = exit.mock.calls.length
        await tap(byLabel(m, act))
        neverOld()
        // VIEW opens VIEW the bottom row's way (MAIN's walk ends there, as VIEW's own button ends it); the rest never end the walk.
        if (String(act) === String(/^View /)) expect(currentPadMode()).toBe('view')
        else { expect(currentPadMode()).toBe('terrain'); expect(useCyberspace.getState().walking).toBe(true); expect(exit.mock.calls.length).toBe(before) }
      } finally { await m.unmount() }
    }
  })

  it('a chunk\'s view: TARGET and SET WAYPOINT keep MAIN; VIEW opens VIEW; never an old mode', async () => {
    const exit = vi.spyOn(useWalk.getState(), 'exit')
    const key = at(1, 0, 2)
    starChunk(key, snap())
    for (const act of ['TARGET', 'SET WAYPOINT', 'VIEW']) {
      walkingInMain()
      openSavedChunks(key)
      const m = await mount(createElement(SavedChunks))
      try {
        const before = exit.mock.calls.length
        await m.press(act)
        neverOld()
        expect(currentPadMode()).toBe(act === 'VIEW' ? 'view' : 'terrain')
        if (act !== 'VIEW') { expect(useCyberspace.getState().walking).toBe(true); expect(exit.mock.calls.length).toBe(before) }
      } finally { await m.unmount() }
    }
  })

  it('a place\'s row: VIEW opens VIEW from MAIN\'s walk, the cursor on the place; never an old mode', async () => {
    const head = useCyberspace.getState().position
    const spot = { ...head, x: head.x + 64n }
    useCyberspace.setState({ cursor: spot })
    useStarred.getState().add(starSpot(useCyberspace.getState())!, 7)
    walkingInMain()
    openSaved('places')
    const m = await mount(createElement(SavedChunks))
    try {
      await tap(byLabel(m, /^View /))
      neverOld()
      expect(currentPadMode()).toBe('view')
      expect(useCyberspace.getState().focus?.position).toEqual(spot)
    } finally { await m.unmount() }
  })
})

describe('SAVED: where you are', () => {
  beforeEach(() => { useStarred.setState({ places: [], removed: null }) })
  afterEach(() => { useStarred.setState({ places: [], removed: null }) })

  it('MAIN: SAVE THIS COORD saves the gibson you stand on, both saves side by side', async () => {
    const head = { ...useCyberspace.getState().position }
    openSaved('chunks')
    const m = await mount(createElement(SavedChunks))
    try {
      const pair = find(m, 'saved-heres')[0]
      expect(pair.props.role).toBe('group')
      expect(m.all().filter((h) => h.type === 'button' && cls(h).includes('saved-here')).map(textOf)).toEqual(['SAVE THIS CHUNK', 'SAVE THIS COORD'])
      await m.press('SAVE THIS COORD')
      expect(useStarred.getState().places.map((p) => p.input)).toEqual([placeSpot(head, 0).input])
      expect(m.buttons('REMOVE THIS COORD')).toHaveLength(1)
      expect(m.buttons('SAVE THIS CHUNK')).toHaveLength(1)
    } finally { await m.unmount() }
  })

  it('MAIN\'s star is gold only while the chunk you are in or the coordinate you are on is saved', async () => {
    const star = await mount(createElement(DockStar))
    const btn = (): Host => find(star, 'terraindock__btn--star')[0]
    try {
      expect(cls(btn())).not.toContain('is-saved')
      // Another chunk saved: still plain.
      starChunk(at(1, 0, 2), snap())
      await new Promise((r) => setTimeout(r, 5))
      expect(cls(btn())).not.toContain('is-saved')
      // The chunk you stand in: gold.
      starChunk(at(0, 0, 0), snap())
      await new Promise((r) => setTimeout(r, 5))
      expect(cls(btn())).toContain('is-saved')
      resetStarredChunks()
      setStarredDeps({ self: () => ME, live: () => false, storage: null, prefs: null })
      await new Promise((r) => setTimeout(r, 5))
      expect(cls(btn())).not.toContain('is-saved')
      // The coordinate you are on: gold.
      useStarred.getState().add(hereOfForTest(), 7)
      await new Promise((r) => setTimeout(r, 5))
      expect(cls(btn())).toContain('is-saved')
      // Moving off it (the cursor elsewhere, another chunk): plain again.
      const head = useCyberspace.getState().position
      useCyberspace.setState({ cursor: { ...head, z: head.z + 96n } })
      await new Promise((r) => setTimeout(r, 5))
      expect(cls(btn())).not.toContain('is-saved')
    } finally { await star.unmount() }
  })

  it('the chunk you are in and the coordinate you are on are outlined in gold in the list', async () => {
    starChunk(at(1, 0, 2), snap())
    starChunk(at(0, 0, 0), snap())
    openSaved('chunks')
    const m = await mount(createElement(SavedChunks))
    try {
      const rows = find(m, 'saved-row')
      expect(rows).toHaveLength(2)
      expect(rows.filter((r) => cls(r).includes('is-here'))).toHaveLength(1)
      expect(String(rows.find((r) => cls(r).includes('is-here'))!.props['aria-label'])).toMatch(/You are here/)
    } finally { await m.unmount() }
    // A place elsewhere and the one you are on.
    const head = useCyberspace.getState().position
    useCyberspace.setState({ cursor: { ...head, x: head.x + 64n } })
    useStarred.getState().add(starSpot(useCyberspace.getState())!, 7)
    useCyberspace.setState({ cursor: head })
    useStarred.getState().add(hereOfForTest(), 7)
    openSaved('places')
    const p = await mount(createElement(SavedChunks))
    try {
      const rows = find(p, 'saved-row')
      expect(rows).toHaveLength(2)
      expect(rows.filter((r) => cls(r).includes('is-here'))).toHaveLength(1)
    } finally { await p.unmount() }
    const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8')
    expect(css).toContain('.saved-row.is-here { --border-c: #ffd76a; --border-w: 2px; }')
  })

  it('SAVED opens on PLACES while you are on a saved coordinate, else on CHUNKS', () => {
    toggleSavedChunks()
    expect(useSavedChunksUi.getState().tab).toBe('chunks')
    toggleSavedChunks()
    expect(useSavedChunksUi.getState().open).toBe(false)
    useStarred.getState().add(hereOfForTest(), 7)
    toggleSavedChunks()
    expect(useSavedChunksUi.getState()).toMatchObject({ open: true, tab: 'places' })
  })

  it('T (savedByKey) opens SAVED and shuts it; with the bag open it does nothing', () => {
    savedByKey()
    expect(useSavedChunksUi.getState().open).toBe(true)
    savedByKey()
    expect(useSavedChunksUi.getState().open).toBe(false)
    useTerrain.setState({ sheet: true })
    savedByKey()
    expect(useSavedChunksUi.getState().open).toBe(false)
    useTerrain.setState({ sheet: false })
  })

  it('T never closes SAVED under a dialog stacked on it, and never opens SAVED over one', async () => {
    openSaved('chunks')
    const m = await mount(createElement(SavedChunks))
    try {
      // SAVED itself is on the modal layer: alone, T shuts it.
      savedByKey()
      expect(useSavedChunksUi.getState().open).toBe(false)
      openSaved('chunks')
      await new Promise((r) => setTimeout(r, 10))
      const off = registerEscape('modal', () => {})
      try {
        savedByKey()
        expect(useSavedChunksUi.getState().open).toBe(true)
      } finally { off() }
      closeSavedChunks()
      await new Promise((r) => setTimeout(r, 10))
      const off2 = registerEscape('modal', () => {})
      try {
        savedByKey()
        expect(useSavedChunksUi.getState().open).toBe(false)
      } finally { off2() }
    } finally { await m.unmount() }
  })

  it('one rule for every star: hereSaved lights it for the chunk or the place you are on, and picks the tab', () => {
    expect(hereSaved()).toEqual({ saved: false, chunk: false, place: false, tab: 'chunks' })
    starChunk(at(0, 0, 0), snap())
    expect(hereSaved()).toEqual({ saved: true, chunk: true, place: false, tab: 'chunks' })
    useStarred.getState().add(hereOfForTest(), 7)
    expect(hereSaved()).toEqual({ saved: true, chunk: true, place: true, tab: 'places' })
  })

  it('PLACES empty says what SAVE THIS COORD saves now: your gibson, or the spot at the center in VIEW', async () => {
    openSaved('places')
    const m = await mount(createElement(SavedChunks))
    try {
      expect(m.says('No saved places yet. SAVE THIS COORD saves the gibson you stand on, or in VIEW the spot at the center of the screen.')).toBe(true)
    } finally { await m.unmount() }
  })

  it('on a phone a long name takes two lines in the row\'s same height, in place of the date, its actions in a row under it', () => {
    const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8')
    const at = css.indexOf('@media (max-width: 480px) {\n  .saved-list {')
    expect(at).toBeGreaterThan(-1)
    const block = css.slice(at, css.indexOf('\n}', at))
    expect(block).toContain('-webkit-line-clamp: 2;')
    expect(block).toContain('.saved-item .saved-row__date { display: none; }')
    // The row's picture stays (its best find's block); the actions take a row of their own under it, 34px tall
    // (savedRowsLayout.test.tsx measures it in a real browser).
    expect(block).not.toContain(':first-child { display: none; }')
    expect(block).toContain('.saved-item { grid-template-columns: minmax(0, 1fr); gap: 2px; }')
    expect(block).toContain('height: 34px;')
    expect(css).toMatch(/\.saved-row \{[^}]*height: 64px;/)
  })
})
