/**
 * mainView.test.ts - the tutorial's engine pieces for MAIN and VIEW (plan
 * tour-main-view 2.3), on the real stores:
 *
 * - the waits 'main', 'view', 'saved-chunk' and 'scan-on', each counting at
 *   once when already true and otherwise when it happens;
 * - `needsMain`: a step that needs MAIN goes back to the step that asks for
 *   it, SKIP there passes over it, leaving MAIN mid-step goes back;
 * - the homes: MAIN at your head, VIEW at your avatar (from MAIN as its VIEW
 *   button opens it), and a step's home reads its scene's target as 'keep';
 * - the VIEW aim: VIEW on the dig chunk or the plot at 2^0, only from inside
 *   the covering region;
 * - facing the green box from MAIN, once;
 * - gravity held on any step flagged `holdsGravity`;
 * - the script stands on them from its first card, and a run saved on any
 *   step before that picks up where the player can go on.
 */

import { useMouseLock } from '../../hooks/useMouseLock'
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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

import { useCyberspace, VIEW_FOCUS_LABEL } from '../../store/useCyberspace'
import { useWalk } from '../../store/useWalk'
import { ADVANCE_MS, registerTutorialHome, registerTutorialWatcher, useTutorial } from '../../store/useTutorial'
import { setTerrainSession, useTerrain } from '../../store/useTerrain'
import { useScan } from '../../store/useScan'
import { currentPadMode, enterTerrainMode, recall } from '../../store/padMode'
import { openFreeView, pressView, useViewToggle } from '../../store/viewToggle'
import { following, useFollowView } from '../../store/followView'
import { useStarredChunks } from '../../store/starredChunks'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { chunkKey, chunkOf } from '../../lib/terrain/coords'
import { faceWalkToward, takeWalkFace, walkFacePending } from '../../lib/walkLook'
import type { Position, ViewAxes } from '../../lib/space'
import { setTutorialSwitch } from '../gate'
import { TUTORIAL_SCRIPT } from '../script'
import type { TutorialStep } from '../types'
import { CITY_HEIGHT, CITY_LABEL, CITY_SCALE_EXP, cityPlace, cityPort, cityViewUp, useTutorialStage } from '../director'
import { useShards } from '../../store/useShards'
import { useBuilder } from '../../store/useBuilder'
import { buildCursorOf } from '../../lib/buildCursor'
import { useHyperspace } from '../../store/useHyperspace'
import { holdsGravity } from '../terrainRoute'
import { aimInView, digChunkKey, digLanding, inMain, inView, useDigLanding, standInMain, standInView, STRAY_TAP_MS } from '../mainView'
import { chestCell, digChunk, toWorld, tutorialLayout, type TutorialLayout } from '../layout'
import { courseToWorld, PLOT_STAND } from '../course'
import { guideBagsFor, onGuideBags } from '../guideBags'
import type { Stage } from '../stage'
import { CONTROLS, backToChestNote, HOP_FROM_BEHIND, hopFromMainNote, KEEP_HOLDING, FREE_MOUSE, FREE_MOUSE_NEXT, ownEyesNote, viewNextNote } from '../controls'
import { liftHopHold, pressHopHold, useHopHold } from '../../store/hopHold'
import { saveGravity } from '../../store/walkGravity'
import { EARTH_SCALE_EXP } from '../../lib/hyperspace/interest'

const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const tut = () => useTutorial.getState()
const stepId = (): string | undefined => tut().script.steps[tut().index]?.id
const settle = (ms = 40): Promise<void> => new Promise((r) => setTimeout(r, ms))
const PLAIN: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }

let run = 0
let A = ''
let layout: TutorialLayout

function as(pubkey: string, at: Position = HEAD): void {
  useCyberspace.setState({ identity: { pubkey, npub: '' }, position: { ...at }, cursor: { ...at }, anchor: { ...at }, plane: 0, anchorPlane: 0, headPlane: 0, scaleExp: 0, focus: null, walking: false, spectate: null, exploreIndex: null, transit: null, live: false })
}

/** MAIN as the pad reads it (TERRAIN on, walking), without a terrain session: for the waits and `needsMain`. */
function fakeMain(on: boolean): void {
  useTerrain.setState({ active: on })
  useCyberspace.setState({ walking: on })
}

/** A run of `steps`, started on the first (or `at`). */
function runOf(steps: TutorialStep[], at?: string, staged: TutorialLayout | null = layout): void {
  useTutorial.setState({ script: { steps } })
  tut().start(at ? { at } : undefined)
  // The director's start clears the stage while it stages anew: the test's layout stands in for it.
  useTutorialStage.setState({ layout: staged })
}

/** The same, laid out where the player stands, so what the director stages in its own time is this layout too. */
function runHere(steps: TutorialStep[]): void {
  useTutorial.setState({ script: { steps } })
  tut().start({ restart: true })
  useTutorialStage.setState({ layout })
}

beforeEach(async () => {
  if (tut().active) tut().pause()
  useShards.setState({ pending: null })
  if (useTerrain.getState().active) await useTerrain.getState().exit()
  setTerrainSession(null)
  useTerrain.setState({ active: false, loading: false })
  if (useScan.getState().active) useScan.getState().exit()
  useViewToggle.setState({ fromMain: false, terrainFrom: null })
  useFollowView.setState({ on: false, away: false })
  faceWalkToward(null)
  run++
  A = run.toString(16).padStart(64, 'e')
  useWalk.setState({ gravity: false })
  useTutorial.setState({ script: TUTORIAL_SCRIPT, doneChoices: [] })
  layout = tutorialLayout({ ...HEAD }, 0)
  useTutorialStage.setState({ stage: null, layout, error: null })
  useNewcomer.setState({ pubkey: null, record: { seen: [] } })
  useStarredChunks.setState({ keys: new Set(), entries: [] })
  setTutorialSwitch(true)
  as(A)
})

afterEach(() => {
  if (tut().active) tut().pause()
  useTutorial.setState({ script: TUTORIAL_SCRIPT })
})

describe('the tutorial stands on MAIN and VIEW (owner, 2026-12-22: "the tutorial has controls/ui that isnt in the app anymore")', () => {
  const step = (id: string): TutorialStep => TUTORIAL_SCRIPT.steps.find((s) => s.id === id)!

  it('every hop step is VIEW\'s with HOP HERE lined up, the course and the blocks are MAIN\'s', () => {
    for (const id of ['welcome', 'box', 'to-chunk', 'back-to-course', 'to-course']) expect(step(id).home, id).toBe('view')
    for (const id of ['choice', 'build-place']) expect(step(id).home, id).toBe('main')
    expect(step('to-chunk').effect).toBe('view-aim-chunk')
    expect(step('back-to-course').effect).toBe('view-aim-plot')
    expect(step('walk').wait).toBe('main')
    for (const id of ['gravity', 'run']) expect(step(id).needsMain, id).toBe('walk')
    // The old WALK mode is asked for nowhere.
    for (const s of TUTORIAL_SCRIPT.steps) { expect(s.needsWalk, s.id).toBeUndefined(); expect(s.wait, s.id).not.toBe('walk') }
  })

  it('gravity is held off on every step before the one that teaches it', () => {
    const ids = TUTORIAL_SCRIPT.steps.map((s) => s.id)
    for (const s of TUTORIAL_SCRIPT.steps.slice(0, ids.indexOf('gravity'))) expect(holdsGravity(s), s.id).toBe(true)
    expect(holdsGravity(step('gravity'))).toBe(false)
  })
})

describe('past the basics (2026-12-08): MAIN let through, never the blocks cards\' rules', () => {
  it('the choices, every route and the last word are onMain, hold no gravity and are no blocks card', async () => {
    const { holdsGravity, inTerrainRoute } = await import('../terrainRoute')
    const { terrainTaught } = await import('../../store/modeOrder')
    const past = TUTORIAL_SCRIPT.steps.filter((s) => s.choices || s.branch || s.id === 'done')
    expect(past.map((s) => s.id)).toContain('build-place')
    for (const s of past) {
      expect(s.onMain, s.id).toBe(true)
      expect(s.allows, s.id).toBeUndefined()
      expect(holdsGravity(s), s.id).toBe(false)
      expect(inTerrainRoute(s), s.id).toBe(false)
      const index = TUTORIAL_SCRIPT.steps.indexOf(s)
      expect(terrainTaught({ active: true, index, script: TUTORIAL_SCRIPT }), s.id).toBe(true)
    }
  })
})

describe('past the basics, through the real pad (review, 2026-12-08)', () => {
  it('the pad is the one every player has, on every step', async () => {
    const { effectiveModes, MAIN_VIEW_MODES } = await import('../../store/modeOrder')
    for (const { id } of TUTORIAL_SCRIPT.steps) {
      tut().start({ at: id })
      expect(effectiveModes(), id).toBe(MAIN_VIEW_MODES)
    }
  })

  it('on BUILD SOMETHING, VIEW pressed in MAIN stays VIEW: the step never pulls the player back', async () => {
    await import('../buildRoute')
    tut().start({ at: 'choice' })
    await settle(40)
    tut().choose('build')
    await settle(40)
    expect(stepId()).toBe('build-place')
    expect(inMain()).toBe(true)
    const from = useTerrain.getState().from
    pressView()
    await settle(60)
    // Behind you first: PLACE rests there, and the card says the way back.
    expect(following()).toBe(true)
    expect(tut().stepNote).toBe(ownEyesNote(false))
    expect(tut().stepHighlight).toBe(CONTROLS.view.at)
    openFreeView()
    await settle(60)
    expect(inView()).toBe(true)
    expect(useTerrain.getState().active).toBe(false)
    expect(useTerrain.getState().from).toBe(from)
    // The first card past the basics loads everything they use.
  }, 20_000)

  it('BACK from the choices is the workshop card, in MAIN at your head as the course leaves it', async () => {
    tut().start({ at: 'choice' })
    await settle(40)
    expect(useTerrain.getState().active).toBe(true)
    tut().back()
    await settle(40)
    expect(stepId()).toBe('workshop')
    expect(inMain()).toBe(true)
    expect(useCyberspace.getState().viewing()).toBe(false)
    expect(useHyperspace.getState().viewOwned).toBe(false)
    expect(useCyberspace.getState().cursor).toEqual(HEAD)
  }, 20_000)

  /** The city's view up, and only a look. */
  const looksAtCity = (): void => {
    const cs = useCyberspace.getState()
    const city = cityPlace()
    // A port: its block's merkle root read as a coordinate, in ideaspace.
    expect(city.plane).toBe(1)
    expect(cs.viewing()).toBe(true)
    expect(cs.focus?.position).toEqual(city.position)
    expect(cs.focus?.plane).toBe(city.plane)
    expect(cs.scaleExp).toBe(CITY_SCALE_EXP)
    expect(useHyperspace.getState()).toMatchObject({ viewOwned: true, viewedStop: CITY_HEIGHT })
    // Only a look: the player stands where they stood, with nothing lined up to move.
    expect(cs.position).toEqual(HEAD)
    expect(cs.pendingTarget).toBeNull()
  }

  it('the Cyber City (owner, 2026-12-10): a free look at the port of block 500,000 right after the first chest, and the view goes with the card', async () => {
    const ids = TUTORIAL_SCRIPT.steps.map((s) => s.id)
    expect(ids[ids.indexOf('take') + 1]).toBe('city-first')
    tut().start({ at: 'city-first' })
    await settle(40)
    looksAtCity()
    tut().next()
    await settle(40)
    expect(stepId()).toBe('inventory')
    // The city's view went with its card (review of #1218): nothing aims at the city.
    expect(useHyperspace.getState().viewOwned).toBe(false)
    expect(useCyberspace.getState().viewing()).toBe(false)
    expect(useCyberspace.getState().cursor).toEqual(HEAD)
  })

  it('the Cyber City from "Where next?", where a run saved on its old card picks up too, and FINISH back to the choices in MAIN', async () => {
    expect(TUTORIAL_SCRIPT.steps.find((s) => s.id === 'choice')!.choices!.find((c) => c.id === 'city')?.step).toBe('city')
    tut().start({ at: 'city' })
    await settle(40)
    expect(stepId()).toBe('city')
    looksAtCity()
    tut().next()
    await settle(40)
    expect(stepId()).toBe('choice')
    expect(useHyperspace.getState().viewOwned).toBe(false)
    expect(inMain()).toBe(true)
  })

  it('the Cyber City: its place is the port of block 500,000 as the city was laid out on it (cyber-city-kit deploy, 2026-12-10)', () => {
    // From the city's deploy record, not from the merkle root the code reads: the two agree.
    expect(cityPort()).toEqual({
      position: { x: 10436878108191043394653125n, y: 6482171450978586118754129n, z: 26980298092821694634499123n },
      plane: 1,
    })
    expect(cityPlace().position.y - cityPort().position.y).toBe(32n)
  })

  it('the Cyber City: the ✕ (SKIP TUTORIAL) or a pause on its card ends its view, the player back at their head', async () => {
    for (const close of [() => tut().end('skipped'), () => tut().pause()]) {
      tut().start({ at: 'city' })
      await settle(40)
      expect(stepId()).toBe('city')
      expect(cityViewUp()).toBe(true)
      close()
      await settle(40)
      expect(tut().active).toBe(false)
      expect(useCyberspace.getState().viewing()).toBe(false)
      expect(useHyperspace.getState().viewOwned).toBe(false)
      expect(useCyberspace.getState().cursor).toEqual(HEAD)
    }
  })

  it('the Cyber City: a placement lined up never goes to the city; the view waits for it, or ends for it, and cancels nothing', async () => {
    // Lined up before the card (PLACE in the workshop, then NEXT): no view until it is placed or cancelled.
    const pending = { type: 'message', text: 'hold' } as const
    useShards.setState({ pending })
    try {
      tut().start({ at: 'city' })
      await settle(40)
      expect(stepId()).toBe('city')
      expect(cityViewUp()).toBe(false)
      expect(buildCursorOf(useCyberspace.getState()).position).toEqual(HEAD)
      expect(useShards.getState().pending).toBe(pending)
    } finally {
      useShards.setState({ pending: null })
      if (useBuilder.getState().active) useBuilder.getState().exit()
    }
    await settle(40)
    expect(cityViewUp()).toBe(true)
    tut().pause()
  })

  /** The build cursor, and the look BUILD stands on: never the city's. */
  const aimedHome = (): void => {
    const cs = useCyberspace.getState()
    expect(buildCursorOf(cs).position).toEqual(HEAD)
    expect(cs.focus?.label).not.toBe(CITY_LABEL)
    expect(cityViewUp()).toBe(false)
  }

  it('the Cyber City: NUDGE on the card, then ITEMS and PLACE, aims the placement at the player, not the nudged city cursor', async () => {
    tut().start({ at: 'city' })
    await settle(40)
    expect(cityViewUp()).toBe(true)
    const city = cityPlace().position
    useCyberspace.setState({ cursor: { ...city, x: city.x + 8n } })
    try {
      useShards.setState({ pending: { type: 'message', text: 'hold' } })
      await settle(40)
      aimedHome()
      expect(useShards.getState().pending).not.toBeNull()
    } finally {
      useShards.setState({ pending: null })
      if (useBuilder.getState().active) useBuilder.getState().exit()
    }
    tut().pause()
  })

  it('the Cyber City: B on the card opens BUILD at the player; a cursor move and a line-up stay there; NEXT leaves no look on the city', async () => {
    tut().start({ at: 'city' })
    await settle(40)
    expect(cityViewUp()).toBe(true)
    try {
      useBuilder.getState().enter('build')
      await settle(40)
      expect(useBuilder.getState().active).toBe(true)
      aimedHome()
      // A cursor moved in BUILD, then something lined up: sent home again, wherever it was.
      const city = cityPlace().position
      useCyberspace.setState({ cursor: { ...city, z: city.z + 16n } })
      useShards.setState({ pending: { type: 'message', text: 'hold' } })
      await settle(40)
      aimedHome()
      useShards.setState({ pending: null })
      await settle(40)
      tut().next()
      await settle(40)
      expect(stepId()).toBe('choice')
      aimedHome()
    } finally {
      useShards.setState({ pending: null })
      if (useBuilder.getState().active) useBuilder.getState().exit()
    }
  })

  it('TRAVEL TO EARTH from the choices (owner item #53c, 2026-12-10): the Earth card opens on the whole globe at its scale, never at 2^0 at the core', async () => {
    await import('../earthRoute')
    // From the Cyber City, as the tour comes: the choices card stands the player in MAIN, which walks at 2^0.
    tut().start({ at: 'city' })
    await settle(40)
    tut().next()
    await settle(40)
    expect(stepId()).toBe('choice')
    expect(inMain()).toBe(true)
    expect(useCyberspace.getState().scaleExp).toBe(0)
    tut().choose('hyperspace')
    await settle(60)
    expect(stepId()).toBe('earth')
    const cs = useCyberspace.getState()
    expect(cs.viewing()).toBe(true)
    expect(cs.focus?.label).toBe('EARTH')
    // MAIN closed before the look, so its zoom given back never lands on top of Earth's.
    expect(cs.scaleExp).toBe(EARTH_SCALE_EXP)
    expect(useTerrain.getState().active).toBe(false)
    expect(inView()).toBe(true)
    // The next cards keep the globe: picking a stop is a tap on it.
    tut().next()
    await settle(40)
    expect(stepId()).toBe('earth-pick')
    expect(useCyberspace.getState().scaleExp).toBe(EARTH_SCALE_EXP)
    expect(useCyberspace.getState().focus?.label).toBe('EARTH')
    // And the board card after it (SKIP here: no stop picked), the globe still framed.
    tut().next()
    await settle(40)
    expect(stepId()).toBe('earth-board')
    expect(useCyberspace.getState().scaleExp).toBe(EARTH_SCALE_EXP)
    expect(useCyberspace.getState().focus?.label).toBe('EARTH')
    // BACK to the choices: MAIN again, at its 2^0, nothing of Earth's look left.
    for (let i = 0; i < 3; i++) { tut().back(); await settle(40) }
    await settle(20)
    expect(stepId()).toBe('choice')
    expect(inMain()).toBe(true)
    expect(useCyberspace.getState().scaleExp).toBe(0)
    expect(useHyperspace.getState().viewOwned).toBe(false)
  }, 20_000)

})

describe('the waits', () => {
  const waiting = (wait: TutorialStep['wait']): TutorialStep[] => [
    { id: 'w', title: 'W', caption: 'w', wait },
    { id: 'after', title: 'A', caption: 'a' },
  ]

  it("'main': at once in MAIN at your head, else when MAIN opens; never in VIEW", async () => {
    fakeMain(true)
    runOf(waiting('main'))
    expect(tut().done).toBe(true)
    tut().pause()

    fakeMain(false)
    runOf(waiting('main'))
    expect(tut().done).toBe(false)
    useCyberspace.getState().viewHere()
    expect(inView()).toBe(true)
    expect(tut().done).toBe(false)
    useCyberspace.getState().clearFocus(true)
    expect(tut().done).toBe(false)
    fakeMain(true)
    await settle(0)
    expect(tut().done).toBe(true)
    await settle(ADVANCE_MS + 40)
    expect(stepId()).toBe('after')
  })

  it("'view': VIEW counts, and so does SCAN, VIEW's visor; MAIN does not", () => {
    fakeMain(true)
    runOf(waiting('view'))
    expect(tut().done).toBe(false)
    fakeMain(false)
    expect(tut().done).toBe(false)
    useCyberspace.getState().viewHere()
    expect(currentPadMode()).toBe('view')
    expect(tut().done).toBe(true)
    tut().pause()

    useScan.setState({ active: true })
    expect(currentPadMode()).toBe('scan')
    runOf(waiting('view'))
    expect(tut().done).toBe(true)
    useScan.setState({ active: false })
  })

  it("'saved-chunk': the dig chunk among the saved chunks, not another; at once when saved already", () => {
    const key = digChunkKey()
    const dig = digChunk(layout)!
    expect(key).toBe(chunkKey(chunkOf(dig.stand.x, dig.stand.y, dig.stand.z, 0)))
    runOf(waiting('saved-chunk'))
    useStarredChunks.setState({ keys: new Set([chunkKey(chunkOf(HEAD.x, HEAD.y, HEAD.z, 0))]) })
    expect(tut().done).toBe(false)
    useStarredChunks.setState({ keys: new Set([key!]) })
    expect(tut().done).toBe(true)
    tut().pause()

    runOf(waiting('saved-chunk'))
    expect(tut().done).toBe(true)
  })

  it("'saved-chunk' waits for the stage: no layout, no key", () => {
    useTutorialStage.setState({ layout: null })
    expect(digChunkKey()).toBe(null)
    const key = digChunkKey(layout)!
    useStarredChunks.setState({ keys: new Set([key]) })
    runOf(waiting('saved-chunk'), undefined, null)
    expect(tut().done).toBe(false)
    useTutorialStage.setState({ layout })
    expect(tut().done).toBe(true)
  })

  it("'scan-on': SCAN's visor on, now or later", () => {
    runOf(waiting('scan-on'))
    expect(tut().done).toBe(false)
    useScan.setState({ active: true })
    expect(tut().done).toBe(true)
    tut().pause()
    runOf(waiting('scan-on'))
    expect(tut().done).toBe(true)
    useScan.setState({ active: false })
  })
})

describe('needsMain', () => {
  const steps: TutorialStep[] = [
    { id: 'walk', title: 'W', caption: 'w', wait: 'main' },
    { id: 'gravity', title: 'G', caption: 'g', needsMain: 'walk' },
    { id: 'run', title: 'R', caption: 'r', needsMain: 'walk' },
    { id: 'after', title: 'A', caption: 'a' },
  ]

  it('shown out of MAIN goes back to the step that asks for it, and SKIP there passes over every step that needs it', () => {
    runOf(steps, 'run')
    expect(stepId()).toBe('walk')
    tut().next()
    expect(stepId()).toBe('after')
  })

  it('shown in MAIN stays, and leaving MAIN mid-step goes back', async () => {
    fakeMain(true)
    runOf(steps, 'run')
    expect(stepId()).toBe('run')
    // A pass through another state on the way back into MAIN is not leaving it.
    fakeMain(false)
    fakeMain(true)
    await settle(0)
    expect(stepId()).toBe('run')
    fakeMain(false)
    await settle(0)
    expect(stepId()).toBe('walk')
  })

  it("keeps the walk its step's scene would end: MAIN walks", () => {
    fakeMain(true)
    runOf([
      { id: 'walk', title: 'W', caption: 'w', wait: 'main' },
      { id: 'gravity', title: 'G', caption: 'g', needsMain: 'walk', scene: { target: 'self', highlight: '.x' } },
    ], 'gravity')
    expect(stepId()).toBe('gravity')
    expect(useCyberspace.getState().walking).toBe(true)
  })
})

describe('the homes', () => {
  it('MAIN at your head: from the in-between state, and from a VIEW opened from MAIN, back to MAIN', async () => {
    expect(currentPadMode()).toBe('hop')
    expect(standInMain()).toBe(true)
    await settle(40)
    expect(currentPadMode()).toBe('terrain')
    expect(inMain()).toBe(true)
    expect(standInView()).toBe(true)
    expect(currentPadMode()).toBe('view')
    expect(useViewToggle.getState().fromMain).toBe(true)
    expect(useCyberspace.getState().focus?.position).toEqual(HEAD)
    expect(standInMain()).toBe(true)
    await settle(40)
    expect(currentPadMode()).toBe('terrain')
    expect(useViewToggle.getState().fromMain).toBe(false)
  })

  it('VIEW at your avatar: a VIEW looking elsewhere comes back to you', () => {
    useCyberspace.getState().viewAt({ x: HEAD.x + 40n, y: HEAD.y, z: HEAD.z }, 0, VIEW_FOCUS_LABEL)
    expect(standInView()).toBe(true)
    expect(useCyberspace.getState().focus?.position).toEqual(HEAD)
  })

  it('a step with a home stands the player there, its scene read as keep', () => {
    const asked: string[] = []
    registerTutorialHome('view', () => { asked.push('view') })
    try {
      // A look the scene's 'self' would clear: kept, since the home owns where the player stands.
      useCyberspace.getState().viewHere()
      runOf([{ id: 'look', title: 'L', caption: 'l', home: 'view', scene: { target: 'self', highlight: '.x' } }])
      expect(asked).toEqual(['view'])
      expect(useCyberspace.getState().focus).not.toBe(null)
    } finally {
      registerTutorialHome('view', () => { standInView() })
    }
  })

  it('the real MAIN home waits out a ride rather than be refused, then stands in MAIN (review, 2026-12-08)', async () => {
    useCyberspace.setState({ transit: {} as never })
    runOf([{ id: 'main', title: 'M', caption: 'm', home: 'main', onMain: true }])
    await settle(40)
    expect(inMain()).toBe(false)
    useCyberspace.setState({ transit: null })
    await settle(40)
    expect(inMain()).toBe(true)
  })

  it('the MAIN home waiting on a ride does nothing once the tour has ended', async () => {
    useCyberspace.setState({ transit: {} as never })
    runOf([{ id: 'main', title: 'M', caption: 'm', home: 'main', onMain: true }])
    await settle(40)
    tut().pause()
    useCyberspace.setState({ transit: null })
    await settle(40)
    expect(inMain()).toBe(false)
    expect(useTerrain.getState().active).toBe(false)
  })

  it('the MAIN home waits again when a ride starts before it runs, then stands in MAIN', async () => {
    useCyberspace.setState({ transit: {} as never })
    runOf([{ id: 'main', title: 'M', caption: 'm', home: 'main', onMain: true }])
    await settle(40)
    // Cleared, then a new ride in the same tick, before the deferred stand runs.
    useCyberspace.setState({ transit: null })
    useCyberspace.setState({ transit: {} as never })
    await settle(40)
    expect(inMain()).toBe(false)
    useCyberspace.setState({ transit: null })
    await settle(40)
    expect(inMain()).toBe(true)
  })

  it('the real VIEW home, through the engine', () => {
    runOf([{ id: 'look', title: 'L', caption: 'l', home: 'view' }])
    expect(inView()).toBe(true)
  })
})

describe('the VIEW aim', () => {
  it('from MAIN opens VIEW on the dig chunk at 2^0, the cursor there, VIEW again going back to MAIN', async () => {
    expect(enterTerrainMode()).toBe(true)
    await settle(40)
    useCyberspace.setState({ scaleExp: 3 })
    const stand = digChunk(layout)!.stand
    expect(aimInView(stand, layout)).toBe(true)
    const cs = useCyberspace.getState()
    expect(currentPadMode()).toBe('view')
    expect(cs.cursor).toEqual(stand)
    expect(cs.scaleExp).toBe(0)
    expect(cs.plane).toBe(0)
    expect(useViewToggle.getState().fromMain).toBe(true)
  })

  it('never from outside the covering region, another plane, or mid-proof', () => {
    const plot = toWorld(layout.frame, PLOT_STAND.f, PLOT_STAND.r, PLOT_STAND.u)
    as(A, { x: HEAD.x + (1n << 40n), y: HEAD.y, z: HEAD.z })
    expect(aimInView(plot, layout)).toBe(false)
    expect(useCyberspace.getState().focus).toBe(null)
    as(A)
    useCyberspace.setState({ headPlane: 1 })
    expect(aimInView(plot, layout)).toBe(false)
    useCyberspace.setState({ headPlane: 0, proof: { ...useCyberspace.getState().proof, status: 'computing' } })
    expect(aimInView(plot, layout)).toBe(false)
    useCyberspace.setState({ proof: { ...useCyberspace.getState().proof, status: 'idle' } })
    expect(aimInView(plot, layout)).toBe(true)
    expect(useCyberspace.getState().cursor).toEqual(plot)
  })

  it("the effects aim once the stage is in: 'view-aim-plot' and 'view-aim-chunk'", async () => {
    registerTutorialWatcher('test-never' as never, () => () => {})
    const waits = 'test-never' as never
    runOf([{ id: 'back', title: 'B', caption: 'b', effect: 'view-aim-plot', wait: waits }], undefined, null)
    expect(inView()).toBe(false)
    useTutorialStage.setState({ layout })
    await settle(0)
    expect(inView()).toBe(true)
    expect(useCyberspace.getState().cursor).toEqual(toWorld(layout.frame, PLOT_STAND.f, PLOT_STAND.r, PLOT_STAND.u))
    tut().pause()
    useCyberspace.getState().clearFocus(true)

    runHere([{ id: 'out', title: 'O', caption: 'o', effect: 'view-aim-chunk', wait: waits }])
    await settle(0)
    expect(useCyberspace.getState().cursor).toEqual(digLanding(layout))
  })
})

describe('the landing in the dig chunk (2026-12-30)', () => {
  it('is the plain one until the ground is known, then the lit place in it, and a view already on the plain one moves over', async () => {
    useDigLanding.setState({ key: null, at: null, face: null })
    const plain = digChunk(layout)!.stand
    expect(digLanding(layout)).toEqual(plain)
    registerTutorialWatcher('test-never' as never, () => () => {})
    runHere([{ id: 'out', title: 'O', caption: 'o', effect: 'view-aim-chunk', wait: 'test-never' as never }])
    await vi.waitFor(() => expect(useDigLanding.getState().at).not.toBeNull(), 10_000)
    await settle(0)
    const lit = digLanding(layout)!
    expect(lit).not.toEqual(plain)
    expect(chunkKey(chunkOf(lit.x, lit.y, lit.z, 0))).toBe(digChunkKey(layout))
    expect(useCyberspace.getState().cursor).toEqual(lit)
    // A place found later: the view moves over while the cursor is where it was put, and never once the player has it.
    useDigLanding.setState({ at: plain })
    await settle(0)
    expect(useCyberspace.getState().cursor).toEqual(plain)
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + STRAY_TAP_MS + 1 })
    try {
      const mine = { ...plain, x: plain.x + 2n }
      useCyberspace.setState({ cursor: mine })
      useDigLanding.setState({ at: lit })
      await settle(0)
      expect(useCyberspace.getState().cursor).toEqual(mine)
    } finally { vi.useRealTimers() }
  }, 20_000)
})

describe('the chest is found by being in the green box, not by VIEW looking into it', () => {
  const box = (): Position => { const c = chestCell(layout); return toWorld(layout.frame, c.f, c.r, c.u) }
  const BOX_STEP: TutorialStep[] = [{ id: 'box', title: 'B', caption: 'b', home: 'view', effect: 'aim-box', wait: 'see-chest' }, { id: 'after', title: 'A', caption: 'a' }]
  const staged = async (): Promise<Stage> => {
    for (let i = 0; i < 300 && !useTutorialStage.getState().stage; i++) await settle(10)
    return useTutorialStage.getState().stage!
  }

  it('kept from discovery with the hop lined up, handed over as the player gets there, and looked for again then', async () => {
    runHere(BOX_STEP)
    const { ids: { boxLookup }, bags } = await staged()
    await settle(0)
    expect(bags.some((b) => b.tags.some((t) => t[1] === boxLookup))).toBe(true)
    expect(inView()).toBe(true)
    expect(guideBagsFor([boxLookup])).toHaveLength(0)
    let scans = 0
    const off = onGuideBags(() => { scans++ })
    useCyberspace.setState({ position: box() })
    off()
    expect(guideBagsFor([boxLookup])).toHaveLength(1)
    expect(scans).toBe(1)
  })

  it('there before the stage is in (a reload after the hop): handed over at once; leaving the card always lets it go', async () => {
    runHere(BOX_STEP)
    useTutorialStage.setState({ layout: null })
    useCyberspace.setState({ position: box() })
    const first = await staged()
    expect(guideBagsFor([first.ids.boxLookup])).toHaveLength(1)
    tut().pause()
    as(A)
    runHere(BOX_STEP)
    const { ids: { boxLookup } } = await staged()
    expect(guideBagsFor([boxLookup])).toHaveLength(0)
    tut().goTo('after')
    expect(guideBagsFor([boxLookup])).toHaveLength(1)
  })
})

describe('HOP HERE kept ready on a hop step', () => {
  // Waiting for good: a step already done is not lined up again.
  registerTutorialWatcher('test-never' as never, () => () => {})
  const HOP: TutorialStep[] = [{ id: 'out', title: 'O', caption: 'o', home: 'view', effect: 'view-aim-chunk', wait: 'test-never' as never }]
  const cursor = (): Position => useCyberspace.getState().cursor

  it('a phone that draws the new view late still has the tap for the step before put right', async () => {
    const frames: FrameRequestCallback[] = []
    const draw = (): void => { for (const f of frames.splice(0)) f(0) }
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f))
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() })
    try {
      runHere(HOP)
      await settle(0)
      const stand = digLanding(layout)!
      const tap = async (): Promise<void> => { useCyberspace.setState({ cursor: { ...stand, y: stand.y + 9n } }); await settle(0) }
      // Nothing drawn for longer than the time given: the player still sees PLACE there.
      vi.setSystemTime(Date.now() + STRAY_TAP_MS * 2)
      await tap()
      expect(cursor()).toEqual(stand)
      draw(); draw()
      vi.setSystemTime(Date.now() + STRAY_TAP_MS - 1)
      await tap()
      expect(cursor()).toEqual(stand)
      vi.setSystemTime(Date.now() + 1)
      await tap()
      expect(cursor()).not.toEqual(stand)
    } finally { vi.useRealTimers(); vi.unstubAllGlobals() }
  })

  it('RECALL, or a hop that landed somewhere else, lines it up again; a cursor the player moved is theirs', async () => {
    runHere(HOP)
    await settle(0)
    const stand = digLanding(layout)!
    expect(cursor()).toEqual(stand)
    // One more tap on the step before's button, as the view changed under it: put right.
    useCyberspace.setState({ cursor: { ...stand, y: stand.y + 9n } })
    await settle(0)
    expect(cursor()).toEqual(stand)
    // Later on, the player's own aim.
    const now = Date.now()
    vi.useFakeTimers({ toFake: ['Date'], now: now + STRAY_TAP_MS + 1 })
    const mine = { ...stand, x: stand.x + 2n }
    useCyberspace.setState({ cursor: mine })
    await settle(0)
    expect(cursor()).toEqual(mine)
    vi.useRealTimers()
    // Brought home: HOP HERE is hidden there, so it is lined up again.
    useCyberspace.setState({ cursor: { ...HEAD } })
    await settle(0)
    expect(cursor()).toEqual(stand)
    // A hop that landed well outside the tutorial's own region: near enough still.
    const far = { ...HEAD, x: HEAD.x ^ (1n << 13n) }
    useCyberspace.setState({ position: far, cursor: { ...far }, anchor: { ...far } })
    await settle(0)
    expect(cursor()).toEqual(stand)
    // A hop that landed a gibson off.
    const missed = { ...HEAD, x: HEAD.x + 1n }
    useCyberspace.setState({ position: missed, cursor: { ...missed }, anchor: { ...missed } })
    await settle(0)
    expect(cursor()).toEqual(stand)
  })

  it('gone to MAIN on the step, the player is left there, and the card says how to get to HOP HERE', async () => {
    runHere(HOP)
    await settle(0)
    enterTerrainMode()
    if (!inMain()) { useCyberspace.setState({ cursor: { ...HEAD } }); standInMain() }
    await settle(20)
    expect(inMain()).toBe(true)
    expect(tut().stepNote).toBe(hopFromMainNote(false))
    expect(tut().stepHighlight).toBe(CONTROLS.go.at)
    pressView()
    await settle(20)
    expect(following()).toBe(true)
    expect(tut().stepNote).toBe(HOP_FROM_BEHIND)
    expect(tut().stepHighlight).toBe(null)
    openFreeView()
    await settle(20)
    expect(tut().stepNote).toBe(null)
    expect(cursor()).toEqual(digLanding(layout))
  })

  it('the way back to first person: behind you is not there yet, and the card says VIEW', async () => {
    runHere([{ ...TUTORIAL_SCRIPT.steps.find((s) => s.id === 'walk')!, home: undefined }])
    await settle(0)
    expect(tut().stepNote).toBe(null)
    // RECALL, from the free VIEW the hop left them in.
    standInView()
    await settle(0)
    expect(tut().done).toBe(false)
    recall()
    await settle(20)
    expect(following()).toBe(true)
    expect(tut().done).toBe(false)
    expect(tut().stepNote).toBe(viewNextNote(false))
    pressView()
    await settle(20)
    expect(following()).toBe(false)
    expect(tut().done).toBe(true)
  })

  it('a tap beside the first chest took the view away: RECALL, then VIEW, bring them back facing it', async () => {
    runHere([{ ...TUTORIAL_SCRIPT.steps.find((s) => s.id === 'take')!, home: undefined }])
    standInView()
    await settle(0)
    expect(tut().stepNote).toBe(null)
    // One gibson over: the chest is still there to see.
    useCyberspace.setState({ cursor: { ...HEAD, x: HEAD.x + 1n } })
    await settle(0)
    expect(tut().stepNote).toBe(null)
    useCyberspace.setState({ cursor: { ...HEAD, x: HEAD.x + 30n } })
    await settle(0)
    expect(tut().stepNote).toBe(backToChestNote(false))
    expect(tut().stepHighlight).toBe(CONTROLS.recall.at)
    // RECALL brings the cursor back to you, still in VIEW (owner, 2026-12-27): the chest in sight again, nothing to say.
    recall()
    await settle(20)
    expect(useCyberspace.getState().viewing()).toBe(true)
    expect(following()).toBe(false)
    expect(tut().stepNote).toBe(null)
    expect(tut().stepHighlight).toBe(null)
    // RECALL again, behind you: VIEW is the way to your own eyes.
    recall()
    await settle(20)
    expect(following()).toBe(true)
    expect(tut().stepNote).toBe(ownEyesNote(false))
    faceWalkToward(null)
    pressView()
    await settle(20)
    expect(tut().stepNote).toBe(null)
    expect(tut().stepHighlight).toBe(null)
    expect(walkFacePending()).toBe(true)
  })

  it('a reload on the chest steps in MAIN faces it once the stage is in, however late', async () => {
    fakeMain(true)
    runOf([{ ...TUTORIAL_SCRIPT.steps.find((s) => s.id === 'take')!, home: undefined }], undefined, null)
    // What is queued already, and no longer: the director stages in its own time, and on a busy machine that was done within a timer's turn.
    await Promise.resolve()
    expect(walkFacePending()).toBe(false)
    useTutorialStage.setState({ layout })
    await settle(0)
    expect(walkFacePending()).toBe(true)
    // Once: the look is the player's after it.
    faceWalkToward(null)
    useTutorialStage.setState({ layout: { ...layout } })
    await settle(0)
    expect(walkFacePending()).toBe(false)
  })

  it('a tap, by finger or by Space, is answered; holding again clears it; a full bar never says it', async () => {
    runHere(HOP)
    await settle(0)
    for (const via of ['pointer', 'key'] as const) {
      pressHopHold(Date.now(), via)
      expect(useHopHold.getState().phase).toBe('holding')
      liftHopHold(via)
      expect(tut().stepNote, via).toBe(KEEP_HOLDING)
      expect(tut().done).toBe(false)
      pressHopHold(Date.now(), via)
      expect(tut().stepNote, via).toBe(null)
      liftHopHold(via)
    }
    // A page too slow to fill the bar on time: held long enough by the clock, let go before it filled, and no hop went.
    pressHopHold(Date.now() - 2500, 'pointer')
    liftHopHold('pointer')
    expect(tut().stepNote).toBe(KEEP_HOLDING)
    pressHopHold(Date.now(), 'key')
    useHopHold.setState({ phase: 'done' })
    expect(tut().stepNote).toBe(null)
    useHopHold.setState({ phase: null })
    expect(tut().stepNote).toBe(null)
  })

  it('nothing is touched under a placement, and the step gone, nothing listens', async () => {
    runHere(HOP)
    await settle(0)
    useShards.setState({ pending: { type: 'message', text: 'hold' } as never })
    await settle(0)
    useCyberspace.setState({ cursor: { ...HEAD } })
    await settle(0)
    expect(cursor()).toEqual(HEAD)
    useShards.setState({ pending: null })
    if (useBuilder.getState().active) useBuilder.getState().exit()
    tut().pause()
    useCyberspace.setState({ cursor: { ...HEAD } })
    await settle(0)
    expect(cursor()).toEqual(HEAD)
  })
})

describe('a run saved before the tutorial moved to MAIN and VIEW picks up where a player can go on', () => {
  it('on every step: MAIN or VIEW is up, never the old pad, and the step is itself or the one that leads to it', async () => {
    await import('../terrainRoute')
    const LEADS: Record<string, string> = { survey: 'open-terrain', mine: 'open-terrain', 'place-blocks': 'open-terrain', gravity: 'walk', run: 'walk' }
    for (const { id } of TUTORIAL_SCRIPT.steps) {
      if (tut().active) tut().pause()
      // As a page load leaves the player: at their avatar, in no mode.
      if (useTerrain.getState().active) await useTerrain.getState().exit()
      setTerrainSession(null)
      useTerrain.setState({ active: false, loading: false })
      if (useScan.getState().active) useScan.getState().exit()
      if (useHyperspace.getState().viewOwned) useHyperspace.setState({ viewOwned: false, viewedStop: null })
      as(A)
      tut().start({ at: id })
      useTutorialStage.setState({ layout })
      await settle(30)
      // A route is taken from its first card again, as it always was.
      if (!TUTORIAL_SCRIPT.steps.find((s) => s.id === id)!.branch) expect(stepId(), id).toBe(LEADS[id] ?? id)
      // The steps with a home stand in it; no other hides what it points at (HOP HERE is VIEW's, the rest MAIN's or the menu's).
      const home = tut().script.steps[tut().index]!.home
      if (home === 'view') expect(inView(), id).toBe(true)
      if (home === 'main') expect(inMain(), id).toBe(true)
      if (id === 'walk' || LEADS[id] === 'walk' || LEADS[id] === 'open-terrain' || id === 'open-terrain') expect(['view', 'terrain', 'hop'], id).toContain(currentPadMode())
    }
  })

  it('a player who finished or put it off is left alone', async () => {
    const { writeProgress, readProgress } = await import('../gate')
    for (const ended of ['finished', 'skipped'] as const) {
      writeProgress(A, { step: 'to-course', ended } as never)
      expect(tut().active).toBe(false)
      expect(readProgress(A)?.ended).toBe(ended)
    }
  })
})

describe('facing the box', () => {
  it('turns MAIN toward the green box once the player stands in MAIN, and only once', () => {
    runOf([{ id: 'box', title: 'B', caption: 'b', effect: 'face-box' }])
    expect(walkFacePending()).toBe(false)
    fakeMain(true)
    expect(walkFacePending()).toBe(true)
    const c = chestCell(layout)
    const box = toWorld(layout.frame, c.f, c.r, c.u)
    const d = [Number(box.x - HEAD.x), Number(box.y - HEAD.y), Number(box.z - HEAD.z)]
    const len = Math.hypot(d[0], d[1], d[2])
    const along = takeWalkFace(PLAIN)!
    // The line from the eye back to the camera: the way to the box, reversed.
    for (let i = 0; i < 3; i++) expect(along[i]).toBeCloseTo(-d[i] / len)
    // Taken: the look is the player's from now on.
    fakeMain(false)
    fakeMain(true)
    expect(walkFacePending()).toBe(false)
  })

  it('the gravity step turns MAIN down the course, whichever way VIEW left the look', () => {
    fakeMain(true)
    runOf([{ id: 'gravity', title: 'G', caption: 'g', effect: 'face-course' }])
    const ahead = courseToWorld(layout.frame, [0, 1, 20])
    const d = [Number(ahead.x - HEAD.x), Number(ahead.y - HEAD.y), Number(ahead.z - HEAD.z)]
    const len = Math.hypot(d[0], d[1], d[2])
    const along = takeWalkFace(PLAIN)!
    for (let i = 0; i < 3; i++) expect(along[i]).toBeCloseTo(-d[i] / len)
  })

  it('a facing not taken when the step goes is asked away', () => {
    fakeMain(true)
    runOf([{ id: 'box', title: 'B', caption: 'b', effect: 'face-box' }, { id: 'after', title: 'A', caption: 'a' }])
    expect(walkFacePending()).toBe(true)
    tut().next()
    expect(walkFacePending()).toBe(false)
  })
})

describe('a card worked with the pointer while MAIN holds the mouse', () => {
  it.each([['workshop', FREE_MOUSE], ['inventory', FREE_MOUSE_NEXT]])('%s says how to free it, for as long as it is held', async (at, words) => {
    useMouseLock.setState({ locked: true })
    tut().start({ at })
    await settle()
    expect(tut().stepNote).toBe(words)
    useMouseLock.setState({ locked: false })
    expect(tut().stepNote).toBe(null)
  })
})

describe('gravity held behind a step flag', () => {
  afterEach(() => saveGravity(false))

  it('holds gravity off on a flagged step, from one to the next, and gives the device its choice back after', () => {
    saveGravity(true)
    useWalk.setState({ gravity: true })
    const flagged: TutorialStep = { id: 'one', title: '1', caption: '1', holdsGravity: true }
    expect(holdsGravity(flagged)).toBe(true)
    expect(holdsGravity({ id: 'x', title: 'x', caption: 'x' })).toBe(false)
    runOf([flagged, { id: 'two', title: '2', caption: '2', holdsGravity: true }, { id: 'three', title: '3', caption: '3' }])
    expect(useWalk.getState().gravity).toBe(false)
    tut().next()
    expect(stepId()).toBe('two')
    expect(useWalk.getState().gravity).toBe(false)
    tut().next()
    expect(stepId()).toBe('three')
    expect(useWalk.getState().gravity).toBe(true)
  })
})
