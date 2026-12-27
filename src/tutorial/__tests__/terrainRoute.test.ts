/**
 * terrainRoute.test.ts - the blocks steps in the middle of the first run
 * (owner, 2026-12-01: "replace planting a moon blossom with hopping out a
 * chunk and surveying and mining a few blocks, placing them, then going to
 * the WALK section"), on the real terrain store:
 *
 * - the cards sit between ITEMS and the course, with every key printed
 *   beside its button, and the words name actions, not modes;
 * - each card is done by the real thing: back in MAIN, a survey (or
 *   ground surveyed already, said on the next card), three blocks mined,
 *   three placed; then VIEW opens for the way back;
 * - the first card cannot be skipped; SKIP passes the others;
 * - a reload resumes on the card it was on: MAIN shut sends it to the
 *   first card, and MAIN again comes back;
 * - while the run is up nobody can survey a chunk the course stands in;
 * - a newcomer mid-tour has MAIN and VIEW, as every player has.
 */

import '../../test/quietClock'
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    get length() { return mem.size },
    key: (i: number) => [...mem.keys()][i] ?? null,
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

import { useCyberspace } from '../../store/useCyberspace'
import { useWalk } from '../../store/useWalk'
import { ADVANCE_MS, useTutorial } from '../../store/useTutorial'
import { setTerrainSession, terrainSession, useTerrain } from '../../store/useTerrain'
import { currentPadMode, enterTerrainMode } from '../../store/padMode'
import { pressView } from '../../store/viewToggle'
import { MAIN_VIEW_MODES, effectiveModes } from '../../store/modeOrder'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { chunkKey, chunkOf } from '../../lib/terrain/coords'
import { EMPTY } from '../../lib/terrain/blocks'
import { readProgress, setTutorialSwitch } from '../gate'
import { TUTORIAL_SCRIPT } from '../script'
import { CORE_BLOCK } from '../../lib/gravityWell/wellRules'
import { HAMMER_ID } from '../../lib/terrain/terrainDb'
import { collectHammer, resetHammerDrop, useHammerDrop } from '../../store/hammerFind'
import { alreadyNote, BLOCKS, COURSE_CHUNK, outOfBlocks, pickABlock, SURVEY_INSTEAD, minedNote, placedNote, terrainRouteMemory } from '../terrainRoute'
import { useTutorialStage } from '../director'
import { CONTROLS, hopFromMainNote } from '../controls'
import { digChunk, holdsTutorial, inDigChunk, tutorialLayout } from '../layout'
import { loadGravity, saveGravity } from '../../store/walkGravity'
import type { Position } from '../../lib/space'
import { NO_BROADCAST, noBroadcast, withNoBroadcast } from '../../lib/noBroadcast'
import { signedLayerTags } from '../../store/terrainShare'

const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const CARDS = ['open-terrain', 'survey', 'mine', 'place-blocks']
const T = () => useTerrain.getState()
const tut = () => useTutorial.getState()
const stepId = (): string | undefined => tut().script.steps[tut().index]?.id
const stepOf = (id: string) => TUTORIAL_SCRIPT.steps.find((s) => s.id === id)!
const settle = (ms = 40): Promise<void> => new Promise((r) => setTimeout(r, ms))

let run = 0
let A = ''

function as(pubkey: string, at: Position = HEAD): void {
  useCyberspace.setState({ identity: { pubkey, npub: '' }, position: { ...at }, cursor: { ...at }, anchor: { ...at }, plane: 0, walking: false, spectate: null, exploreIndex: null, transit: null, live: false })
}

/** Gone as a reload leaves it: no exit, nothing folded. */
function reload(): void {
  setTerrainSession(null)
  useTerrain.setState({ active: false, loading: false })
  useCyberspace.setState({ walking: false })
}

const headKey = (): string => chunkKey(chunkOf(HEAD.x, HEAD.y, HEAD.z, 0))

/** A solid cell with a solid one under it, in the chunk round the head and clear of where you stand: mined, then put back on the face below. */
function cellToMine(): [number, number, number] {
  const s = terrainSession!
  for (let y = 1; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) {
    if (x === 16 && y === 16 && z === 16) continue
    if (s.world.blockCs(x, y, z) !== EMPTY && s.world.blockCs(x, y - 1, z) !== EMPTY) return [x, y, z]
  }
  throw new Error('no solid cell')
}
/** `n` such cells in different columns, natural ground all (a placed block is not taken by hand: owner, 2026-12-26). */
function cellsToMine(n: number): Array<[number, number, number]> {
  const s = terrainSession!
  const out: Array<[number, number, number]> = []
  for (let z = 0; z < 32 && out.length < n; z++) for (let x = 0; x < 32 && out.length < n; x++) for (let y = 1; y < 32; y++) {
    if (x === 16 && z === 16) break
    if (s.world.blockCs(x, y, z) !== EMPTY && s.world.blockCs(x, y - 1, z) !== EMPTY && s.world.naturalCs(x, y, z)) { out.push([x, y, z]); break }
  }
  if (out.length < n) throw new Error('not enough solid cells')
  return out
}
const mineAt = (c: [number, number, number]): boolean => T().mine({ cell: c, normal: [0, 1, 0], distance: 1 })
const placeAt = (c: [number, number, number]): boolean => T().place({ cell: [c[0], c[1] - 1, c[2]], normal: [0, 1, 0], distance: 1 })

/** MAIN, by the button the card names: the lit VIEW (GO where the pad stands in VIEW opened over nothing). */
function backToMain(): void {
  if (currentPadMode() === 'view') pressView()
  if (!T().active) enterTerrainMode()
}

/** The run on the card that brings the block tools out, VIEW open as the hop out leaves it. */
function atTools(): void {
  tut().start({ at: 'open-terrain' })
  expect(stepId()).toBe('open-terrain')
  useCyberspace.getState().viewHere()
}

/** The tools out, and on to the survey card. */
async function toolsOut(): Promise<void> {
  atTools()
  backToMain()
  await settle(60)
  expect(T().active).toBe(true)
  await settle(ADVANCE_MS + 60)
  expect(stepId()).toBe('survey')
}

beforeEach(async () => {
  if (tut().active) tut().pause()
  if (T().active) await T().exit()
  reload()
  run++
  A = run.toString(16).padStart(64, 'c')
  useWalk.setState({ gravity: false })
  useTutorial.setState({ script: TUTORIAL_SCRIPT, doneChoices: [] })
  useTutorialStage.setState({ stage: null, layout: null, error: null })
  useCyberspace.setState({ events: [] })
  useNewcomer.setState({ pubkey: null, record: { seen: [] } })
  setTutorialSwitch(true)
  resetHammerDrop()
  as(A)
})

describe('the cards', () => {
  it('sit between ITEMS and the course, and are no route', () => {
    const ids = TUTORIAL_SCRIPT.steps.map((st) => st.id)
    expect(ids.slice(ids.indexOf('inventory'), ids.indexOf('to-course') + 1)).toEqual(['inventory', 'to-chunk', ...CARDS, 'back-to-course', 'to-course'])
    for (const id of CARDS) {
      const s = stepOf(id)
      expect(s.allows, id).toEqual(['terrain'])
      expect(s.branch, id).toBeUndefined()
      expect(s.modal, id).toBeUndefined()
    }
    // The hop out and the way back are VIEW's, and no blocks card.
    expect(stepOf('to-chunk').allows).toBeUndefined()
    expect(stepOf('back-to-course').allows).toBeUndefined()
    expect(stepOf('to-chunk').skipTo).toBe('back-to-course')
    expect(stepOf('open-terrain').skipTo).toBe('back-to-course')
    expect(stepOf('open-terrain').gate).toBeUndefined()
    // MAIN's own button, not one on the card.
    expect(stepOf('open-terrain').action).toBeUndefined()
  })

  it('print every key beside its button, name actions not modes, and say no em dash', () => {
    const said = (id: string): string => { const s = stepOf(id); return [s.title, s.caption, s.captionFinger, s.captionDone, s.hint, s.hintFinger, s.explain, s.action?.label].filter(Boolean).join(' ') }
    const mouse = (id: string): string => { const s = stepOf(id); return `${s.caption} ${s.hint}` }
    const finger = (id: string): string => { const s = stepOf(id); return `${s.captionFinger ?? s.caption} ${s.hintFinger ?? s.hint}` }
    expect(mouse('open-terrain')).toContain('Click RECALL (X), then press V for VIEW')
    expect(finger('open-terrain')).toContain('Tap RECALL, then VIEW')
    // SURVEY and PLACE are thumb buttons: with a mouse there are only their keys.
    expect(mouse('survey')).toContain('Hold G for 5 seconds')
    expect(mouse('survey')).not.toContain('SURVEY')
    expect(finger('survey')).toContain('Hold SURVEY for 5 seconds')
    expect(mouse('mine')).toContain('Click a block to mine it (or Q)')
    expect(finger('mine')).toContain('Tap a block to mine it')
    for (const words of [mouse('mine'), finger('mine')]) expect(words).toContain(`Mine ${BLOCKS}`)
    expect(mouse('place-blocks')).toContain('right click (or E)')
    expect(finger('place-blocks')).toContain('PLACE')
    // A finger has no keys to press.
    for (const id of CARDS) expect(finger(id), id).not.toMatch(/\([A-Z]\)|\bclick\b|\bpress [A-Z]\b/i)
    // Owner, 2026-12-01: the modes are being redesigned; the cards say what to do, never which mode to be in.
    for (const id of ['to-chunk', ...CARDS, 'back-to-course']) {
      expect(said(id), id).not.toMatch(/TERRAIN|BUILD mode|\bmode\b/)
      expect(said(id), id).not.toContain('—')
    }
    for (const touch of [true, false]) for (const line of [alreadyNote('you', touch), alreadyNote('someone', touch), outOfBlocks(touch), pickABlock(touch)]) {
      expect(line).not.toContain('—')
      if (touch) expect(line).not.toMatch(/\([A-Z1]|click/i)
    }
    for (const line of [COURSE_CHUNK, minedNote(1), placedNote(1)]) expect(line).not.toContain('—')
  })
})

describe('each card is done by the real thing', () => {
  it('tools out, survey, three mined, three placed, then VIEW for the way back', async () => {
    atTools()
    expect(tut().done).toBe(false)
    // VIEW, the lit button, goes back to MAIN.
    backToMain()
    await settle(60)
    expect(T().active).toBe(true)
    expect(tut().done).toBe(true)
    await settle(ADVANCE_MS + 60)
    expect(stepId()).toBe('survey')

    // Unsurveyed ground waits for SURVEY; the survey counts it.
    await terrainSession!.ready
    await settle(600)
    expect(tut().done).toBe(false)
    await T().survey(headKey())
    expect(tut().done).toBe(true)
    expect(terrainRouteMemory().alreadyBy).toBe(null)
    tut().next()
    expect(stepId()).toBe('mine')
    expect(tut().stepNote).toBe(null)

    // Three mined, counted on the card. The third is the player's third take: the Hammer falls out of it, where it stood
    // (owner, 2026-12-26), and the card is done all the same.
    const cells = cellsToMine(BLOCKS + 2)
    for (let i = 1; i <= BLOCKS; i++) {
      expect(mineAt(cells[i - 1]!)).toBe(true)
      if (i < BLOCKS) { expect(tut().done).toBe(false); expect(tut().stepNote).toBe(minedNote(i)); expect(useHammerDrop.getState().drop).toBeNull() }
    }
    expect(tut().done).toBe(true)
    const third = cells[BLOCKS - 1]!
    expect(useHammerDrop.getState().drop?.at).toEqual([third[0] + 0.5, third[1] + 0.5, third[2] + 0.5])
    expect(T().inventory.hotbar).not.toContain(HAMMER_ID)
    // Picked up (it flies to you): on the bar, the block in hand still in hand, and the card still the mine card's.
    const inHand = T().inventory.hotbar[T().inventory.slot]
    collectHammer()
    expect(T().inventory.hotbar).toContain(HAMMER_ID)
    expect(T().inventory.hotbar[T().inventory.slot]).toBe(inHand)
    expect(stepId()).toBe('mine')
    expect(tut().done).toBe(true)
    tut().next()
    expect(stepId()).toBe('place-blocks')

    // The block mined last is in hand: PLACE glows (the scene's own), and the count goes up.
    expect(tut().stepHighlight).toBe(null)
    expect(tut().stepNote).toBe(null)
    expect(placeAt(third)).toBe(true)
    // Out of that block: another in the hotbar is asked for, or more mined; either way the three get placed.
    for (let i = 2; i <= BLOCKS; i++) {
      const at = cells[BLOCKS - i]!
      const inv = T().inventory
      const pick = inv.hotbar.findIndex((id, k) => id > EMPTY && id !== HAMMER_ID && (inv.counts[id] ?? 0) > 0 && k >= 0)
      if (pick >= 0) T().selectSlot(pick)
      else expect(mineAt(cells[BLOCKS + i - 2]!)).toBe(true)
      expect(placeAt(at)).toBe(true)
    }
    expect(tut().done).toBe(true)
    // On by itself to the way back, in VIEW, where HOP HERE is.
    await settle(ADVANCE_MS + 60)
    expect(stepId()).toBe('back-to-course')
    expect(T().active).toBe(false)
    expect(currentPadMode()).toBe('view')
    expect(readProgress(A)?.step).toBe('back-to-course')
  })

  it('an empty hand with blocks in the hotbar is asked to pick one, and that slot glows', async () => {
    await toolsOut()
    await terrainSession!.ready
    await T().survey(headKey())
    tut().goTo('place-blocks')
    const c = cellToMine()
    expect(mineAt(c)).toBe(true)
    // The hand moved to an empty slot.
    const held = T().inventory.slot
    T().selectSlot(held === 8 ? 7 : held + 1)
    await settle(0)
    expect(tut().stepNote).toBe(pickABlock())
    expect(tut().stepHighlight).toBe(`.terrain-hotbar > .terrain-slot:nth-child(${held + 1})`)
    T().selectSlot(held)
    expect(tut().stepNote).toBe(null)
    expect(tut().stepHighlight).toBe(null)
  })

  it('gravity cores in hand are no block to place: the slot with the mined blocks glows instead', async () => {
    await toolsOut()
    await terrainSession!.ready
    await T().survey(headKey())
    tut().goTo('place-blocks')
    expect(mineAt(cellToMine())).toBe(true)
    const inv = T().inventory
    const mined = inv.slot
    const cores = mined === 8 ? 7 : mined + 1
    useTerrain.setState({ inventory: { ...inv, hotbar: inv.hotbar.map((id, i) => (i === cores ? CORE_BLOCK : id)), counts: { ...inv.counts, [CORE_BLOCK]: 32 }, slot: cores } })
    await settle(0)
    expect(tut().stepNote).toBe(pickABlock())
    expect(tut().stepHighlight).toBe(`.terrain-hotbar > .terrain-slot:nth-child(${mined + 1})`)
  })

  it('ground surveyed already counts at once, and the mine card says so', async () => {
    // Surveyed on an earlier visit, outside the tour.
    await T().enter()
    await terrainSession!.ready
    await T().survey(headKey())
    await T().exit()
    await toolsOut()
    await terrainSession!.ready
    await settle(120)
    expect(tut().done).toBe(true)
    expect(terrainRouteMemory().alreadyBy).toBe('you')
    tut().next()
    expect(stepId()).toBe('mine')
    expect(tut().stepNote).toBe(alreadyNote('you'))
    // Off the cards, the finding is forgotten.
    tut().goTo('to-course')
    expect(terrainRouteMemory().alreadyBy).toBe(null)
  })
})

describe('skip, back, resume', () => {
  it('SKIP on the hop out passes every blocks card, to the way back; BACK from there brings the tools out first', async () => {
    tut().start({ at: 'to-chunk' })
    expect(tut().done).toBe(false)
    tut().next()
    expect(stepId()).toBe('back-to-course')
    tut().back()
    await settle(0)
    expect(stepId()).toBe('open-terrain')
    expect(terrainRouteMemory().returnTo).toBe('place-blocks')
  })

  it('with the blocks cards skipped, the third block taken after the first survey drops the Hammer, where it stood', async () => {
    tut().start({ at: 'to-chunk' })
    tut().next()
    expect(stepId()).toBe('back-to-course')
    tut().pause()
    enterTerrainMode()
    await settle(60)
    expect(T().active).toBe(true)
    await terrainSession!.ready
    await T().survey(headKey())
    const cells = cellsToMine(3)
    expect(mineAt(cells[0]!)).toBe(true)
    expect(mineAt(cells[1]!)).toBe(true)
    expect(useHammerDrop.getState().drop).toBeNull()
    expect(mineAt(cells[2]!)).toBe(true)
    expect(useHammerDrop.getState().drop?.at).toEqual([cells[2]![0] + 0.5, cells[2]![1] + 0.5, cells[2]![2] + 0.5])
    collectHammer()
    expect(T().inventory.hammer).toBe('found')
    expect(T().inventory.hotbar).toContain(HAMMER_ID)
  })

  it('SKIP on the block tools passes every blocks card (they may not open: never a wall); BACK goes to the hop out and puts them away', async () => {
    atTools()
    tut().next()
    expect(stepId()).toBe('back-to-course')
    atTools()
    backToMain()
    await settle(60)
    tut().back()
    expect(stepId()).toBe('to-chunk')
    expect(T().active).toBe(false)
  })

  it('away from the dig chunk, a card sends the hop out first, then comes back to where it was', async () => {
    tut().start({ at: 'to-chunk' })
    await settle(300)
    // A layout whose dig chunk the head is not in, and the chain read (the player's whereabouts known).
    const layout = tutorialLayout({ ...HEAD, x: HEAD.x - 4096n }, 0)
    const dig = digChunk(layout)!
    expect(inDigChunk(dig, HEAD)).toBe(false)
    useTutorialStage.setState({ layout })
    useCyberspace.setState({ events: [{ id: 'x' } as never], headPlane: 0 })
    // SKIP on the hop, then BACK from the way back: the place card, the tools shut, and the player by the course.
    tut().next()
    expect(stepId()).toBe('back-to-course')
    tut().back()
    await settle(0)
    expect(stepId()).toBe('to-chunk')
    expect(terrainRouteMemory().returnTo).toBe('place-blocks')
    // The hop out lands: the tools card, then the place card again.
    useCyberspace.setState({ position: { ...dig.stand }, cursor: { ...dig.stand } })
    await settle(ADVANCE_MS + 100)
    expect(stepId()).toBe('open-terrain')
    expect(terrainRouteMemory().returnTo).toBe('place-blocks')
    backToMain()
    await settle(60)
    expect(stepId()).toBe('place-blocks')
  })

  it('a develop on the cards asks for a survey: open ground has nothing to mine', async () => {
    await toolsOut()
    await terrainSession!.ready
    await settle(300)
    const before = T().tally.surveyed
    await T().develop(headKey())
    expect(T().message).toBe(SURVEY_INSTEAD)
    expect(T().tally.surveyed).toBe(before)
    expect(tut().done).toBe(false)
  })

  it('gravity is off on the cards, and the device\'s choice comes back after them, untouched', async () => {
    saveGravity(true)
    useWalk.setState({ gravity: true })
    try {
      atTools()
      expect(useWalk.getState().gravity).toBe(false)
      expect(loadGravity()).toBe(true)
      tut().goTo('survey')
      expect(useWalk.getState().gravity).toBe(false)
      // Still off for the hops back and the walk, on MAIN's floorless space, until the step that teaches it.
      tut().goTo('back-to-course')
      expect(useWalk.getState().gravity).toBe(false)
      tut().goTo('finish')
      expect(useWalk.getState().gravity).toBe(true)
      // Ended on a card: back too.
      atTools()
      expect(useWalk.getState().gravity).toBe(false)
      tut().end('skipped')
      expect(useWalk.getState().gravity).toBe(true)
    } finally { saveGravity(false); useWalk.setState({ gravity: false }) }
  })

  it('SKIP passes a card still waiting, and the ✕ ends the run', async () => {
    await toolsOut()
    expect(tut().done).toBe(false)
    tut().next()
    expect(stepId()).toBe('mine')
    tut().end('skipped')
    expect(tut().active).toBe(false)
    expect(readProgress(A)?.ended).toBe('skipped')
  })

  it('a reload resumes on the card it was on: the tools put away, it brings them out first, then comes back', async () => {
    await toolsOut()
    tut().next()
    expect(stepId()).toBe('mine')
    expect(readProgress(A)?.step).toBe('mine')
    tut().pause()
    reload()
    tut().start({ at: readProgress(A)!.step })
    await settle(0)
    expect(stepId()).toBe('open-terrain')
    expect(terrainRouteMemory().returnTo).toBe('mine')
    backToMain()
    await settle(60)
    expect(stepId()).toBe('mine')
  })

  it('the tools put away in the moment after a card was done goes on to the next card, not back to it', async () => {
    await toolsOut()
    await terrainSession!.ready
    await T().survey(headKey())
    expect(tut().done).toBe(true)
    await T().exit()
    await settle(0)
    expect(stepId()).toBe('open-terrain')
    expect(terrainRouteMemory().returnTo).toBe('mine')
  })

  it('the tools put away in the moment after the last card was done goes straight on to the way back', async () => {
    await toolsOut()
    tut().goTo('place-blocks')
    useTutorial.setState({ done: true })
    await T().exit()
    await settle(0)
    expect(stepId()).toBe('back-to-course')
    expect(terrainRouteMemory().returnTo).toBe(null)
  })

  it('the tools put away mid-way go back to bringing them out, and on to the same card', async () => {
    await toolsOut()
    tut().next()
    tut().next()
    expect(stepId()).toBe('place-blocks')
    await T().exit()
    await settle(0)
    expect(stepId()).toBe('open-terrain')
    backToMain()
    await settle(60)
    expect(stepId()).toBe('place-blocks')
  })
})

describe('the course stays clear of rock', () => {
  it('while the run is up, a chunk the course stands in cannot be surveyed; any other can; with no run, any can', async () => {
    // The tutorial laid out just behind the head, so the head's chunk holds the box.
    const layout = [8n, -8n, 0n].map((dz) => tutorialLayout({ ...HEAD, z: HEAD.z - dz }, 0)).find((l) => holdsTutorial(l.frame, chunkOf(HEAD.x, HEAD.y, HEAD.z, 0)))!
    expect(layout).toBeDefined()
    await toolsOut()
    await terrainSession!.ready
    // Set after the run's own staging (the director lays it out at the identity's spawn) has settled.
    await settle(300)
    useTutorialStage.setState({ layout })
    const before = T().tally.surveyed
    await T().survey(headKey())
    expect(T().tally.surveyed).toBe(before)
    expect(T().message).toBe(COURSE_CHUNK)
    expect(tut().done).toBe(false)
    // Without a run the chunk is the player's to survey.
    tut().pause()
    await T().survey(headKey())
    expect(T().tally.surveyed).toBe(before + 1)
  })

  it('every block layer and move signed on the cards carries the no-broadcast tag; after the run, none does', async () => {
    const tagged = (): boolean => signedLayerTags({ lookupId: 'a'.repeat(64), author: A, encrypted: 'AAAA' }).some((t) => t[0] === NO_BROADCAST)
    const move = (): boolean => noBroadcast(withNoBroadcast({ kind: 3333, tags: [] }, A))
    for (const id of ['to-chunk', ...CARDS, 'back-to-course']) {
      tut().start({ at: id })
      expect(stepId()).toBe(id)
      expect(tagged(), id).toBe(true)
      expect(move(), id).toBe(true)
    }
    tut().end('skipped')
    expect(tagged()).toBe(false)
    expect(move()).toBe(false)
  })
})

describe('a newcomer mid-tour', () => {
  beforeEach(() => { useNewcomer.setState({ pubkey: A, record: { stage: 'newcomer', seen: [] } }) })

  it('has MAIN and VIEW from the first card to the last, as every player has', async () => {
    for (const id of ['welcome', 'box', 'to-chunk', 'open-terrain', 'back-to-course', 'walk', 'choice', 'done']) {
      tut().start({ at: id })
      expect(effectiveModes(), id).toBe(MAIN_VIEW_MODES)
    }
    tut().start({ at: 'to-chunk' })
    expect(enterTerrainMode()).toBe(true)
    await settle(60)
    expect(T().active).toBe(true)
    // In MAIN on a hop step: the card says how to get to HOP HERE.
    expect(tut().stepNote).toBe(hopFromMainNote(false))
    expect(tut().stepHighlight).toBe(CONTROLS.go.at)
  })
})
