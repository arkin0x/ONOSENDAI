/**
 * demoMainView.test.ts - the /demo tour on MAIN and VIEW (tour-main-view PLAN.md 3.1, PR 2): /demo is off the teaching
 * list, every step's scene leaves the pad in VIEW at your avatar, in MAIN on the walk step, or on a look at the step's
 * own place, and never in the old HOP (HOP at your head with nothing under way); the two hops, verify and chain, are
 * HOP HERE held; the MAIN or VIEW watcher and the MAIN and VIEW hints leave the tour alone, and EXIT goes to MAIN.
 *
 * MAIN's own opening (padMode enterTerrainMode, the field and its relays) is stood in for, as tvFromMain.test.ts does:
 * it turns TERRAIN and the walk on as the real one does. Nothing is sent: the relay is a stub, and the proof a full bar
 * asks for is caught before any worker.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  ;(globalThis as { WebSocket?: unknown }).WebSocket = class {
    static OPEN = 1
    readyState = 0
    onopen = null; onclose = null; onerror = null; onmessage = null
    send(): void {}
    close(): void {}
    addEventListener(): void {}
    removeEventListener(): void {}
  }
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})

const published = vi.hoisted(() => [] as unknown[])
vi.mock('../../lib/relay', () => ({
  publish: vi.fn(async (ev: unknown) => { published.push(ev); return { ok: true } }),
  publishMany: vi.fn(async (_r: string[], ev: unknown) => { published.push(ev); return { ok: true } }),
  query: vi.fn(async () => []),
  queryEach: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
  subscribe: vi.fn(() => () => {}),
}))
vi.mock('../../lib/chains', async (orig) => ({
  ...(await orig() as object),
  fetchChain: vi.fn(async () => []),
  fetchChainEvents: vi.fn(async () => []),
  confirmChainEvents: vi.fn(async () => []),
}))
const posted = vi.hoisted(() => [] as Array<{ mode: string; to: unknown }>)
vi.mock('../../lib/workers', async (orig) => ({
  ...(await orig() as object),
  postProof: (m: { mode: string; to: unknown }) => { posted.push(m) },
  cancelProof: () => {},
}))
vi.mock('../padMode', async (importOriginal) => {
  const real = await importOriginal<typeof import('../padMode')>()
  const { useTerrain } = await import('../useTerrain')
  const { useCyberspace } = await import('../useCyberspace')
  return {
    ...real,
    // MAIN as padMode opens it: out of any view, TERRAIN on and walking under it.
    enterTerrainMode: () => {
      if (real.currentPadMode() === 'terrain') return true
      if (useCyberspace.getState().focus !== null) useCyberspace.getState().clearFocus()
      useCyberspace.setState({ walking: true })
      useTerrain.setState({ active: true })
      return true
    },
  }
})

import type { NostrEvent } from 'nostr-tools'
import { samePosition, useCyberspace, VIEW_FOCUS_LABEL } from '../useCyberspace'
import { hintFor, isTourKey, oldHopStanding, TOUR_KEY_KEY, tourHeads, useDemo } from '../useDemo'
import { useTerrain } from '../useTerrain'
import { useWalk } from '../useWalk'
import { useHyperspace } from '../useHyperspace'
import { useTutorial } from '../useTutorial'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { currentPadMode } from '../padMode'
import { customModesApply, effectiveModes, MAIN_VIEW_MODES } from '../modeOrder'
import { hopInProgress, watchMainOrView } from '../mainOrView'
import { mainReachable, pressView } from '../viewToggle'
import { HOP_HOLD_MS, hopRefusal, resetHopHold, startHopHold, useHopHold } from '../hopHold'
import { HINTS_PREFIX, offerHints, watchModeHints } from '../modeHints'
import { kvGet, kvRemove } from '../../lib/kvStore'
import { placeSpawn } from '../fixtures/placeSpawn'
import { coordPlace } from '../../lib/coordRoute'
import { moveDirection } from '../../lib/moves'
import { DEMO_DISTRICT, DEMO_SCRIPT } from '../../demo/script'

const S = () => useCyberspace.getState()
const stepIndex = (id: string) => DEMO_SCRIPT.steps.findIndex((s) => s.id === id)
const flush = async (): Promise<void> => { for (let i = 0; i < 4; i++) await Promise.resolve() }

/** The old HOP at your head: nothing under way, no look. */
function inOldHop(): void {
  useTerrain.setState({ active: false })
  useCyberspace.setState({ walking: false })
  if (S().focus) S().clearFocus()
  useHyperspace.setState({ viewOwned: false })
  useCyberspace.setState({ cursor: { ...S().position }, plane: S().headPlane, anchorPlane: S().headPlane })
}
/** MAIN at your avatar, as the watcher opens it: TERRAIN on, walking. */
function inMain(): void {
  inOldHop()
  useCyberspace.setState({ walking: true })
  useTerrain.setState({ active: true })
}
/** VIEW on a spot off your avatar. */
function inViewElsewhere(): void {
  inOldHop()
  S().viewAt({ ...S().position, x: S().position.x + 6n }, S().headPlane, VIEW_FOCUS_LABEL, 3)
}

/** A hop event of your own, as the proof a full bar asked for lands on your chain. */
function hopLands(n: number): void {
  const cs = S()
  const ev: NostrEvent = { id: String(n % 10).repeat(64), pubkey: cs.identity.pubkey, created_at: n, kind: 3333, tags: [['A', 'hop'], ['mn', '0'.repeat(16)], ['mp', '00']], content: '', sig: '' }
  useCyberspace.setState({ events: [...cs.events, ev] })
}

/** HOP HERE held until the bar is full (fake time), then the real timers back. */
async function holdHopHere(): Promise<void> {
  vi.useFakeTimers()
  expect(startHopHold()).toBe(true)
  expect(useHopHold.getState().phase).toBe('holding')
  vi.advanceTimersByTime(HOP_HOLD_MS + 10)
  vi.useRealTimers()
  await new Promise((r) => setTimeout(r, 0))
}

const realRead = tourHeads.read
const realExit = useTerrain.getState().exit
let stopWatching: (() => void) | null = null

beforeEach(async () => {
  posted.length = 0
  published.length = 0
  tourHeads.read = async () => null
  // MAIN closing as useTerrain `exit` closes it, at once: TERRAIN off, the walk ended (its own exit).
  useTerrain.setState({ exit: async () => { useTerrain.setState({ active: false }); useWalk.getState().exit() } })
  useNewcomer.setState({ record: { seen: [] } })
  useTutorial.setState({ active: false })
  if (useDemo.getState().active) useDemo.getState().exit()
  S().cancel()
  useCyberspace.setState({ proof: { ...S().proof, status: 'idle', message: null } })
  inOldHop()
  await placeSpawn()
  // The spawn alone: an earlier test's hops landing are not this one's (the chain step's gate reads them).
  useCyberspace.setState({ events: S().events.filter((e) => e.tags.some((t) => t[0] === 'A' && t[1] === 'spawn')) })
})

afterEach(() => {
  stopWatching?.()
  stopWatching = null
  if (useDemo.getState().active) useDemo.getState().exit()
  resetHopHold()
  vi.useRealTimers()
  S().cancel()
  tourHeads.read = realRead
  useTerrain.setState({ exit: realExit, active: false })
  useCyberspace.setState({ walking: false })
})

describe('/demo off the teaching list', () => {
  it('the tour stands on MAIN and VIEW: the player\'s own list applies', () => {
    useDemo.getState().start()
    expect(customModesApply()).toBe(true)
    expect(effectiveModes()).toBe(MAIN_VIEW_MODES)
  })

  it('no step\'s words name COMMIT, WALK as a button, or the Controls panel', () => {
    for (const s of DEMO_SCRIPT.steps) {
      for (const text of [s.caption, s.captionNew, s.captionWaiting, s.captionReturning, s.hint].filter((t): t is string => !!t)) {
        expect(text, s.id).not.toMatch(/COMMIT|Controls panel|\bWALK\b|under the pad/)
      }
    }
    const hop = DEMO_SCRIPT.steps.filter((s) => s.wait === 'hop' || s.wait === 'own-hop')
    expect(hop.map((s) => s.id)).toEqual(['verify', 'chain'])
    // Every way on is named with its key (owner's UI rules: every shortcut gets a printed key hint).
    for (const s of hop) expect(s.hint, s.id).toMatch(/hold HOP HERE \(or Enter\)/i)
    expect(DEMO_SCRIPT.steps.find((s) => s.id === 'walk')!.hint).toBe('Tap VIEW (V or Tab).')
  })

  it('a touch screen reads the buttons, a mouse and keys the keys (hintFinger)', () => {
    const at = (id: string) => DEMO_SCRIPT.steps.find((s) => s.id === id)!
    for (const id of ['verify', 'chain', 'walk']) {
      expect(hintFor(at(id), false), id).toBe(at(id).hint)
      expect(hintFor(at(id), true), id).toBe(at(id).hintFinger)
      expect(at(id).hintFinger, id).not.toMatch(/W A S D|Enter|\bTab\b|\(V/)
    }
    expect(hintFor(at('chain'), true)).toBe('Tap where to go, or use NUDGE. Then hold HOP HERE.')
    // A step with no touch words reads its one hint either way.
    expect(hintFor(at('district'), true)).toBe(at('district').hint)
  })

  it('a newcomer-view player is on MAIN and VIEW too while the tour runs, and back on the newcomer view after', () => {
    useNewcomer.setState({ record: { stage: 'newcomer', choice: 'newcomer', seen: [] } as never })
    expect(customModesApply()).toBe(false)
    useDemo.getState().start('walk')
    expect(customModesApply()).toBe(true)
    expect(effectiveModes()).toBe(MAIN_VIEW_MODES)
    expect(currentPadMode()).toBe('view')
    // "Tap VIEW to walk": VIEW again is MAIN.
    expect(mainReachable()).toBe(true)
    expect(pressView()).toBe('terrain')
    expect(useDemo.getState().done).toBe(true)
    useDemo.getState().exit()
    expect(customModesApply()).toBe(false)
    expect(currentPadMode()).toBe('hop') // the newcomer view's own pad, as before the tour
    useNewcomer.setState({ record: { seen: [] } })
  })
})

describe('every step\'s scene: VIEW or MAIN, never the old HOP (tour-main-view PLAN.md 3.1)', () => {
  const from: Array<[string, () => void]> = [['the old HOP', inOldHop], ['MAIN', inMain], ['a VIEW elsewhere', inViewElsewhere]]
  for (const [name, setUp] of from) {
    it(`from ${name}, each of the ${DEMO_SCRIPT.steps.length} steps`, () => {
      useDemo.getState().start()
      for (let i = 0; i < DEMO_SCRIPT.steps.length; i++) {
        setUp()
        useDemo.getState().goTo(i)
        const step = DEMO_SCRIPT.steps[i]
        const id = step.id
        const cs = S()
        const mode = currentPadMode()
        expect(oldHopStanding(), `${id} from ${name}`).toBe(false)
        expect(mode === 'hop' && cs.focus === null && !useHyperspace.getState().viewOwned, `${id} from ${name}`).toBe(false)
        const target = step.scene.target
        if (target === 'self') {
          if (id === 'walk' && name === 'MAIN') {
            // The walk step, walking already: MAIN stays.
            expect(mode, id).toBe('terrain')
          } else {
            expect(mode, `${id} from ${name}`).toBe('view')
            expect(cs.focus?.drive, id).toBe(true)
            expect(cs.focus?.position, id).toEqual(cs.position)
            expect(cs.anchorPlane, id).toBe(step.scene.plane ?? cs.headPlane)
          }
        } else if (target === 'keep') {
          // Kept from wherever the step was entered: a VIEW, MAIN, or the look the step before set; never the old HOP.
          expect(['view', 'terrain'].includes(mode) || cs.focus !== null, `${id} from ${name}`).toBe(true)
        } else if (target === 'spawn' || target === 'district' || (typeof target === 'object' && 'coord' in target)) {
          // A place: a plain look at it (GO TO IT's kind), RETURN home.
          const hex = target === 'spawn' ? cs.identity.pubkey : target === 'district' ? DEMO_DISTRICT.coord : (target as { coord: string }).coord
          expect(cs.focus?.position, id).toEqual(coordPlace(hex).position)
          expect(cs.viewing(), id).toBe(false)
        } else {
          // A block's stop or someone's chain, still on its way: VIEW meanwhile (or the VIEW it was entered in).
          expect(['view', 'terrain'].includes(mode) || cs.focus !== null || useHyperspace.getState().viewOwned, `${id} from ${name}`).toBe(true)
        }
      }
    })
  }

  it('a tour started on any step stands in VIEW, MAIN or a look, never the old HOP', () => {
    for (const step of DEMO_SCRIPT.steps) {
      if (useDemo.getState().active) useDemo.getState().exit()
      inOldHop()
      useDemo.getState().start(step.id)
      expect(oldHopStanding(), step.id).toBe(false)
    }
  })

  it('your avatar moving under the tour\'s VIEW (the saved chain landing late) takes the VIEW with it; a hop of your own does not', () => {
    useDemo.getState().start('welcome')
    const was = { ...S().position }
    const moved = { ...was, y: was.y + 40n }
    useCyberspace.setState({ position: moved, cursor: { ...S().cursor } })
    expect(S().focus?.position).toEqual(moved)
    expect(S().cursor).toEqual(moved)
    // A hop from VIEW: the cursor was on the new place already, and the VIEW stays where it was.
    const target = { ...moved, z: moved.z + 3n }
    S().aimView(target, S().anchorPlane)
    useCyberspace.setState({ position: target })
    expect(S().focus?.position).toEqual(moved)
    useCyberspace.setState({ position: was, cursor: { ...was } })
  })
})

describe('the two hops are HOP HERE held', () => {
  it('verify: the cursor set in VIEW, HOP HERE held hops there, and the hop landing lets the tour go on', async () => {
    useDemo.getState().start('verify')
    expect(useDemo.getState().done).toBe(false)
    expect(currentPadMode()).toBe('view')
    const aimed = { ...S().cursor }
    expect(samePosition(aimed, S().position)).toBe(false)
    expect(hopRefusal()).toBeNull()
    await holdHopHere()
    expect(useHopHold.getState().phase).toBe('done')
    expect(posted).toHaveLength(1)
    expect(posted[0].to).toEqual(aimed)
    // VIEW stays up through the hop (store/useCyberspace.ts commit, hopHome).
    expect(currentPadMode()).toBe('view')
    expect(useDemo.getState().done).toBe(false)
    S().cancel()
    hopLands(2)
    expect(useDemo.getState().done).toBe(true)
    useDemo.getState().next()
    expect(DEMO_SCRIPT.steps[useDemo.getState().index].id).toBe('relays')
    // Nothing reached a relay: the tour runs LOCAL.
    expect(S().live).toBe(false)
    expect(published).toEqual([])
  })

  it('chain: the cursor moved somewhere new in VIEW, HOP HERE held, and the new move opens the gate', async () => {
    useDemo.getState().start('verify')
    hopLands(2) // the verify step's hop, made
    useDemo.getState().goTo(stepIndex('chain'))
    expect(useDemo.getState().done).toBe(false)
    expect(currentPadMode()).toBe('view')
    useDemo.getState().next()
    expect(DEMO_SCRIPT.steps[useDemo.getState().index].id).toBe('chain') // held until a move
    const right = moveDirection(S().axes(), 'right')
    const there = { ...S().position, [right.axis]: S().position[right.axis] + BigInt(2 * right.dir) }
    S().aimView(there, S().anchorPlane)
    await holdHopHere()
    expect(posted).toHaveLength(1)
    expect(posted[0].to).toEqual(there)
    S().cancel()
    hopLands(3)
    expect(useDemo.getState().done).toBe(true)
    useDemo.getState().next()
    expect(DEMO_SCRIPT.steps[useDemo.getState().index].id).toBe('portable')
    expect(published).toEqual([])
  })
})

describe('the walk step is MAIN', () => {
  it('VIEW again walks, which counts; the next step goes back to VIEW at your avatar', () => {
    useDemo.getState().start('walk')
    expect(currentPadMode()).toBe('view')
    expect(useDemo.getState().done).toBe(false)
    expect(pressView()).toBe('terrain')
    expect(useDemo.getState().done).toBe(true)
    useDemo.getState().next() // region-keys
    expect(currentPadMode()).toBe('view')
    expect(S().walking).toBe(false)
    expect(S().focus?.position).toEqual(S().position)
    // And VIEW again walks there too: MAIN is one press away all through the tour.
    expect(pressView()).toBe('terrain')
  })
})

describe('what the teaching list gave /demo for free, kept by name', () => {
  it('the MAIN or VIEW watcher leaves the tour alone, and opens MAIN once it ends', async () => {
    stopWatching = watchMainOrView(async () => {})
    useDemo.getState().start('welcome')
    await flush()
    // The old HOP standing mid-tour (a scene cleared by hand): the tour's to set, not the watcher's.
    inOldHop()
    expect(hopInProgress()).toBe(true)
    await flush()
    expect(currentPadMode()).toBe('hop')
    useDemo.getState().exit()
    await flush()
    expect(currentPadMode()).toBe('terrain')
  })

  it('a key the tour made itself never gets the hints after the tour: it learned the modes there', async () => {
    const pubkey = S().identity.pubkey
    kvRemove(HINTS_PREFIX + pubkey)
    vi.useFakeTimers()
    const stop = watchModeHints(10)
    try {
      useDemo.getState().start('welcome')
      localStorage.setItem(TOUR_KEY_KEY, pubkey) // the tour's own key (decided at start for a key with no chain yet)
      expect(isTourKey()).toBe(true)
      useDemo.getState().exit()
      vi.advanceTimersByTime(50)
      expect(JSON.parse(kvGet(HINTS_PREFIX + pubkey) ?? '[]')).toEqual(['view', 'hop'])
    } finally {
      stop()
      vi.useRealTimers()
      localStorage.removeItem(TOUR_KEY_KEY)
      kvRemove(HINTS_PREFIX + pubkey)
    }
  })

  it('the VIEW hint waits for the tour', () => {
    // A returning player (a chain of their own) who has not seen the hint.
    const pubkey = S().identity.pubkey
    kvRemove(HINTS_PREFIX + pubkey)
    useDemo.getState().start('welcome')
    useTerrain.setState({ active: true, message: null })
    offerHints()
    expect(useTerrain.getState().message).toBeNull()
    useDemo.getState().exit()
    useTerrain.setState({ active: true, message: null })
    offerHints()
    expect(useTerrain.getState().message).toBe('TAB · VIEW')
    useTerrain.setState({ active: false, message: null })
  })
})
