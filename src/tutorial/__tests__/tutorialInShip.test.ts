/**
 * tutorialInShip.test.ts: the tutorial and a ship (tutorial/mainView.ts onFoot, terrainRoute.ts leaveShip, store/useShip.ts), on the real stores.
 *
 * - starting, restarting or resuming a run takes the player out of the ship, as its slot tapped does;
 * - the gravity the tutorial holds off is the choice kept for getting out, so it never pulls a ship, and the device's
 *   own choice is back once nothing holds it;
 * - a player may get in while a card is up: a card about walking then waits until they are on foot again.
 */

import { useMouseLock } from '../../hooks/useMouseLock'
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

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
import { useTutorial } from '../../store/useTutorial'
import { setTerrainSession, terrainSession, useTerrain } from '../../store/useTerrain'
import { useFollowView } from '../../store/followView'
import { loadGravity, saveGravity } from '../../store/walkGravity'
import { enterShip, exitShip, gravityChoice, setGravityChoice, setThrottle, useShip } from '../../store/useShip'
import { SAILFIN } from '../../lib/ships/shipDef'
import { emptyInventory, withShip } from '../../lib/terrain/terrainDb'
import { setTutorialSwitch } from '../gate'
import { TUTORIAL_SCRIPT } from '../script'
import { headOnDeck, useTutorialStage } from '../director'
import { onFoot, ownEyes } from '../mainView'
import '../terrainRoute'
import { tutorialLayout } from '../layout'
import { courseToWorld } from '../course'
import type { TutorialStep, TutorialWait } from '../types'

const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const tut = () => useTutorial.getState()
const settle = (ms = 40): Promise<void> => new Promise((r) => setTimeout(r, ms))
const layout = tutorialLayout({ ...HEAD }, 0)
const waits = (wait: TutorialWait, more: Partial<TutorialStep> = {}): TutorialStep => ({ id: 'one', title: '1', caption: '1', wait, ...more })
const plain = (id: string, more: Partial<TutorialStep> = {}): TutorialStep => ({ id, title: id, caption: id, ...more })

let n = 0

/** MAIN with what it kept read, so nothing puts the hotbar back later, then in the seat; `gravity`: a player who had it on. */
async function sit(gravity = false): Promise<void> {
  main()
  await terrainSession?.ready
  main()
  expect(enterShip(SAILFIN)).toBe(true)
  // Set in the seat: there is no ground here, and gravity on in the air over none switches itself off.
  if (gravity) { saveGravity(true); setGravityChoice(true) }
}
/** In MAIN at your own head, the Sailfin yours and in hand. */
function main(): void {
  useTerrain.setState({ active: true, sheet: false, inventory: { ...withShip({ ...emptyInventory(), hotbar: [0, 5, 0, 0, 0, 0, 0, 0, 0] }, SAILFIN), slot: 0 } })
  useCyberspace.setState({ walking: true })
}
/** Out of the seat and out of WALK, for the same reason. */
const out = (): void => { exitShip(); useCyberspace.setState({ walking: false }) }
const seated = (): string | null => useShip.getState().seated?.id ?? null
/** What the finish waits for (director.ts 'see-finish'), part by part, so a failure names the part that was missing. */
function finishParts(): Record<string, unknown> {
  const w = useWalk.getState()
  const { stage, layout: at } = useTutorialStage.getState()
  const cs = useCyberspace.getState()
  return { done: tut().done, step: tut().active ? tut().index : 'not active', stage: !!stage, falling: w.falling, behind: w.behind, running: w.running, open: w.open, onFoot: onFoot(), onDeck: headOnDeck(cs, at), headPlane: cs.headPlane }
}
const FINISHED = { done: true, step: 0, stage: true, falling: false, behind: 0, running: null, open: null, onFoot: true, onDeck: true, headPlane: 0 }
/**
 * The run's own stage, once the director has laid it (director.ts stageFor, started by the run's start): its course is
 * at the player's spawn, and it lands a few hundred ms after the start, later on a slow machine. Bounded: a stage that
 * never comes fails with the director's own error. Under vitest's 5 s test timeout, so it is this error that is read.
 */
async function staged(ms = 4_000): Promise<NonNullable<ReturnType<typeof useTutorialStage.getState>['layout']>> {
  const ready = (): boolean => { const st = useTutorialStage.getState(); return !!st.stage && !!st.layout }
  if (!ready()) {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => { off(); reject(new Error(`the tutorial was not staged within ${ms} ms (error: ${useTutorialStage.getState().error})`)) }, ms)
      const off = useTutorialStage.subscribe(() => { if (ready()) { clearTimeout(timer); off(); resolve() } })
    })
  }
  return useTutorialStage.getState().layout!
}
function runOf(steps: TutorialStep[], opts?: { at?: string; restart?: boolean }): void {
  useTutorial.setState({ script: { steps } })
  tut().start(opts)
  useTutorialStage.setState({ layout })
}

beforeEach(() => {
  if (tut().active) tut().pause()
  exitShip()
  setTerrainSession(null)
  useTerrain.setState({ active: false, loading: false, inventory: emptyInventory() })
  useFollowView.setState({ on: false, away: false })
  saveGravity(false)
  useWalk.setState({ gravity: false, falling: false, behind: 0, running: null, open: null })
  useTutorialStage.setState({ stage: null, layout, error: null })
  setTutorialSwitch(true)
  const at = { ...HEAD }
  useCyberspace.setState({ identity: { pubkey: (++n).toString(16).padStart(64, 'd'), npub: '' }, position: at, cursor: { ...at }, anchor: { ...at }, plane: 0, anchorPlane: 0, headPlane: 0, scaleExp: 0, focus: null, walking: false, spectate: null, exploreIndex: null, transit: null, live: false })
})

afterEach(() => {
  if (tut().active) tut().pause()
  exitShip()
  useTerrain.setState({ active: false, inventory: emptyInventory() })
  useMouseLock.setState(useMouseLock.getInitialState())
  saveGravity(false)
  useWalk.setState({ hardGravity: false })
  useTutorial.setState({ script: TUTORIAL_SCRIPT })
})

describe('a run starts on foot', () => {
  it.each([['started', undefined], ['started again', { restart: true }], ['picked up on a later card', { at: 'two' }]])('%s in flight: out of the ship, at a stop', async (_, opts) => {
    await sit()
    setThrottle(2)
    runOf([plain('one'), plain('two')], opts)
    expect(tut().active).toBe(true)
    expect(seated()).toBe(null)
    expect(useShip.getState().step).toBe(0)
    // Still in the hotbar, and it can be got into again.
    main()
    expect(enterShip(SAILFIN)).toBe(true)
  })
})

describe('gravity', () => {
  it('started in a ship with gravity on: held off once out, and the device\'s own choice is back after', async () => {
    await sit(true)
    // As an earlier run left it, on a card that holds nothing.
    useTutorial.setState({ index: 1 })
    runOf([plain('one', { holdsGravity: true }), plain('two')])
    expect(seated()).toBe(null)
    expect(loadGravity()).toBe(true)
    expect(useWalk.getState().gravity).toBe(false)
    out()
    tut().next()
    expect(useWalk.getState().gravity).toBe(true)
  })

  it('picked up on a card that does not hold it: held as you get out, then the device\'s own choice', async () => {
    await sit(true)
    useTutorial.setState({ index: 1 })
    runOf([plain('one'), plain('two', { resumes: true })], { at: 'two' })
    expect(seated()).toBe(null)
    expect(useWalk.getState().gravity).toBe(false)
    out()
    await settle()
    expect(loadGravity()).toBe(true)
    expect(useWalk.getState().gravity).toBe(true)
  })

  it('NEXT in the seat never puts gravity on the ship: it is on once you get out', async () => {
    saveGravity(true)
    useWalk.setState({ gravity: true })
    runOf([plain('one', { holdsGravity: true }), plain('two')])
    await sit()
    tut().next()
    expect(useWalk.getState().gravity).toBe(false)
    expect(gravityChoice()).toBe(true)
    useCyberspace.setState({ walking: false })
    out()
    expect(useWalk.getState().gravity).toBe(true)
  })

  it.each([['gravity on before the tutorial', true, false], ['gravity on, Hard Mode', true, true], ['gravity off before it', false, false]])('%s, switched on in the seat on a card that holds it, then started again: held as you get out, no fall', async (_, before, hardGravity) => {
    saveGravity(before)
    useWalk.setState({ gravity: before, hardGravity })
    runOf([plain('one', { holdsGravity: true }), plain('two', { holdsGravity: true }), plain('three')])
    tut().next()
    await sit()
    // The player's own switch, as the key and the button press it.
    useWalk.getState().setGravity(true)
    expect(gravityChoice()).toBe(true)
    tut().start({ restart: true })
    expect(seated()).toBe(null)
    expect([useWalk.getState().gravity, useWalk.getState().falling]).toEqual([false, false])
    await settle()
    expect([useWalk.getState().gravity, useWalk.getState().falling]).toEqual([false, false])
    // Their choice is kept, and is back on the first card that holds nothing.
    expect(loadGravity()).toBe(true)
    out()
    tut().goTo('three')
    expect(useWalk.getState().gravity).toBe(true)
  })

  it.each([['', false], [', Hard Mode', true]])('switched on in the seat, the card closed, then RESTART TUTORIAL as the menu has it%s: held as you get out, no fall', async (_, hardGravity) => {
    saveGravity(true)
    useWalk.setState({ gravity: true, hardGravity })
    runOf([plain('one', { holdsGravity: true }), plain('two', { holdsGravity: true })])
    await sit()
    useWalk.getState().setGravity(true)
    tut().end('skipped')
    expect(gravityChoice()).toBe(true)
    tut().start({ restart: true })
    expect(seated()).toBe(null)
    await settle()
    expect([useWalk.getState().gravity, useWalk.getState().falling, loadGravity()]).toEqual([false, false, true])
  })

  it('BACK in the seat to a card that holds it: off when you get out, and back after', async () => {
    runOf([plain('one', { holdsGravity: true }), plain('two')])
    tut().next()
    await sit(true)
    expect(gravityChoice()).toBe(true)
    tut().goTo('one')
    out()
    expect(useWalk.getState().gravity).toBe(false)
    tut().next()
    expect(useWalk.getState().gravity).toBe(true)
  })
})

describe('in and out of the ship on the blocks cards, GRAVITY on', () => {
  const BLOCKS = ['to-chunk', 'open-terrain', 'survey', 'mine', 'place-blocks', 'back-to-course']
  // The app's own cards, as far as gravity goes: which of them hold it is the script's to say.
  const cards = (): TutorialStep[] => TUTORIAL_SCRIPT.steps.filter((s) => [...BLOCKS, 'gravity'].includes(s.id)).map(({ id, title, caption, allows, holdsGravity }) => ({ id, title, caption, allows, holdsGravity }))

  it('started again from the seat, then in and out on every one: never on in the air, and on again at the GRAVITY card', async () => {
    await sit(true)
    runOf(cards(), { restart: true })
    expect(tut().script.steps.map((s) => s.id)).toEqual([...BLOCKS, 'gravity'])
    expect(seated()).toBe(null)
    for (const id of BLOCKS) {
      tut().goTo(id)
      expect([id, 'on foot', useWalk.getState().gravity]).toEqual([id, 'on foot', false])
      main()
      expect(enterShip(SAILFIN)).toBe(true)
      expect([id, 'kept for getting out', gravityChoice()]).toEqual([id, 'kept for getting out', false])
      exitShip()
      expect([id, 'out again', useWalk.getState().gravity]).toEqual([id, 'out again', false])
    }
    expect(loadGravity()).toBe(true)
    out()
    tut().goTo('gravity')
    expect(useWalk.getState().gravity).toBe(true)
  })

  it('NEXT from card to card without leaving the seat: still off when you get out on the last of them', async () => {
    saveGravity(true)
    useWalk.setState({ gravity: true })
    runOf(cards(), { restart: true })
    await sit()
    for (const id of BLOCKS.slice(1)) { tut().next(); expect(tut().script.steps[tut().index]!.id).toBe(id) }
    exitShip()
    expect(useWalk.getState().gravity).toBe(false)
    expect(loadGravity()).toBe(true)
  })
})

describe('a card about walking waits until you are on foot', () => {
  it.each(['main', 'terrain-open'] as const)('%s: not from the seat, and at once on getting out', async (wait) => {
    runOf([plain('before'), waits(wait, { stay: true })])
    await sit()
    tut().goTo('one')
    await settle()
    expect({ ownEyes: ownEyes(), onFoot: onFoot(), done: tut().done }).toEqual({ ownEyes: true, onFoot: false, done: false })
    exitShip()
    await settle()
    expect({ ownEyes: ownEyes(), onFoot: onFoot(), done: tut().done }).toEqual({ ownEyes: true, onFoot: true, done: true })
  })

  it('the finish: flown onto its deck, the card comes once you get out', async () => {
    // A RESTART, so the run is laid out where the player stands (useTutorial hereAnchor), here at HEAD.
    runOf([waits('see-finish', { stay: true })], { restart: true })
    await sit()
    // On the deck the run itself staged, as a player is: a layout only set by hand here was replaced when the staging
    // landed, a few hundred ms in, which on a slow runner came inside this test (suite 51839042607).
    const at = await staged()
    expect(at.frame).toEqual(layout.frame)
    const deck = courseToWorld(at.frame, [0, 10, 31])
    useCyberspace.setState({ events: [{ id: 'e', tags: [] } as never], position: deck, cursor: { ...deck } })
    expect(headOnDeck(useCyberspace.getState(), at)).toBe(true)
    expect(seated()).toBe('sailfin')
    await settle()
    expect(finishParts()).toEqual({ ...FINISHED, done: false, onFoot: false })
    exitShip()
    // Done in the same step as getting out (it waits on no timer): read at once, then again a moment later.
    expect(finishParts()).toEqual(FINISHED)
    await settle()
    expect(finishParts()).toEqual(FINISHED)
  })
})
