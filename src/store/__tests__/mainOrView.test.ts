/**
 * mainOrView.test.ts - past the tour the old HOP is never left standing empty (store/mainOrView.ts; review of #1093,
 * 2026-12-03): whenever the pad is in HOP and nothing is in progress it goes on to MAIN, or to VIEW on the cursor when
 * the flow left it off your avatar (GOAL and NAVIGATE, a hyperspace look, RETURN). Each path that used to strand the
 * player in HOP is driven here; the in-progress states and the teaching list are left alone.
 *
 * MAIN's own opening (padMode enterTerrainMode, the field and its relays) is stood in for: it turns TERRAIN on as the
 * real one does when the field is ready, or refuses while `fieldReady` is false.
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

vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../../lib/contacts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/contacts')>()),
  followsOf: async () => [],
  fetchContacts: async () => [],
}))

const field = vi.hoisted(() => ({ ready: true, opened: 0, noFall: undefined as boolean | undefined }))
vi.mock('../padMode', async (importOriginal) => {
  const real = await importOriginal<typeof import('../padMode')>()
  const { useTerrain } = await import('../useTerrain')
  const { useCyberspace } = await import('../useCyberspace')
  return {
    ...real,
    // MAIN as padMode opens it: out of any view, TERRAIN on and walking under it; refused while the field is not in.
    enterTerrainMode: (opts?: { noFall?: boolean }) => {
      if (real.currentPadMode() === 'terrain') return true
      if (!field.ready) return false
      if (useCyberspace.getState().focus !== null) useCyberspace.getState().clearFocus()
      useCyberspace.setState({ walking: true })
      useTerrain.setState({ active: true })
      field.opened++
      field.noFall = opts?.noFall
      return true
    },
  }
})

import { following } from '../followView'
import { useCyberspace, VIEW_FOCUS_LABEL } from '../useCyberspace'
import { useTerrain } from '../useTerrain'
import { useShards } from '../useShards'
import { useHyperspace } from '../useHyperspace'
import { usePortals, walkAgainAfterPortal } from '../usePortals'
import { useGoal } from '../useGoal'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { useTeachingList } from '../modeOrder'
import { currentPadMode } from '../padMode'
import { oldPadHeld, RETRY_MS, strandedInHop, strandedInWalk, useOldPadHeld, watchMainOrView } from '../mainOrView'
import { setMenuOpen, toggleMenuOpen, useMenuOpen } from '../../hooks/useMenuOpen'
import { openFreeView, pressView, useViewToggle } from '../viewToggle'
import { useViewBag } from '../../terrain/TerrainDock'
import { mountHook, settle } from '../../test/hookRoot'
import { useWalk } from '../useWalk'
import { useTryEye } from '../tryEye'
import { useBuilder } from '../useBuilder'
import { applyArrivalMode, takeArrivalMode } from '../arrivalMode'

const S = () => useCyberspace.getState()
const flush = async (): Promise<void> => { for (let i = 0; i < 4; i++) await Promise.resolve() }
/** HOP at your head, nothing on: the state each flow below used to end in. */
function hopAtHead(): void {
  useTerrain.setState({ active: false })
  useCyberspace.setState({ walking: false, focus: null, spectate: null, exploreIndex: null, transit: null, plan: null, cursor: { ...S().position }, plane: S().headPlane })
}
const off = (n: bigint) => ({ ...S().position, x: S().position.x + n })

let stop: (() => void) | null = null
let release: () => void = () => {}
/** Arm the watcher; `held` keeps the chain-and-head check out until `release()`. */
function arm(held = false): void {
  const gate = new Promise<void>((r) => { release = r })
  if (!held) release()
  stop = watchMainOrView(() => gate)
}

beforeEach(() => {
  field.ready = true
  field.opened = 0
  useNewcomer.setState({ record: { seen: [] } }); useTeachingList.setState({ on: false })
  useShards.setState({ pending: null, deployStatus: 'idle' })
  useHyperspace.setState({ viewOwned: false })
  usePortals.setState({ entering: false })
  useCyberspace.setState({ identity: { pubkey: 'a'.repeat(64), npub: '' }, proof: { ...S().proof, status: 'idle' } })
  hopAtHead()
})

afterEach(() => {
  stop?.()
  stop = null
  vi.useRealTimers()
  hopAtHead()
})

describe('start-up', () => {
  it('waits for the chain and its head, then starts in MAIN, whatever the address (a head check out past 15 s included)', async () => {
    arm(true)
    await flush()
    expect(currentPadMode()).toBe('hop')
    release()
    await flush()
    expect(currentPadMode()).toBe('terrain')
    // Nobody pressed anything: the walk is told so, and moves nobody before their first press (useWalk enter).
    expect(field.noFall).toBe(true)
  })

  it('a touch before the chain loaded (the cursor moved in HOP) opens VIEW there instead, HOP HERE ready', async () => {
    arm(true)
    useCyberspace.setState({ cursor: off(4n) })
    release()
    await flush()
    expect(currentPadMode()).toBe('view')
    expect(S().focus?.label).toBe(VIEW_FOCUS_LABEL)
    expect(S().cursor).toEqual(off(4n))
  })

  it('MAIN not ready yet (the field loading): tries again in a while, never on every change', async () => {
    vi.useFakeTimers()
    field.ready = false
    arm()
    await flush()
    expect(currentPadMode()).toBe('hop')
    field.ready = true
    useCyberspace.setState({ plan: null, focus: null })
    await flush()
    expect(field.opened).toBe(0)
    await vi.advanceTimersByTimeAsync(RETRY_MS + 10)
    expect(currentPadMode()).toBe('terrain')
  })
})

describe('the flows that used to end in HOP', () => {
  beforeEach(async () => {
    arm()
    await flush()
    expect(currentPadMode()).toBe('terrain')
  })

  it('respawn or WALK ending under MAIN (TERRAIN closes with the walk): MAIN again', async () => {
    vi.useFakeTimers()
    useCyberspace.setState({ walking: false })
    useTerrain.setState({ active: false })
    await vi.advanceTimersByTimeAsync(RETRY_MS + 10)
    expect(currentPadMode()).toBe('terrain')
  })

  it('an identity switch (TERRAIN closes for the new one): MAIN once the new chain is in', async () => {
    vi.useFakeTimers()
    useTerrain.setState({ active: false })
    useCyberspace.setState({ walking: false, identity: { pubkey: 'b'.repeat(64), npub: '' } })
    await vi.advanceTimersByTimeAsync(RETRY_MS + 10)
    expect(currentPadMode()).toBe('terrain')
  })

  it('a portal\'s ride: left alone while entering and proving, MAIN once it lands', async () => {
    vi.useFakeTimers()
    usePortals.setState({ entering: true })
    useCyberspace.setState({ walking: false, proof: { ...S().proof, status: 'computing' } })
    useTerrain.setState({ active: false })
    await vi.advanceTimersByTimeAsync(RETRY_MS * 3)
    expect(currentPadMode()).toBe('hop')
    useCyberspace.setState({ proof: { ...S().proof, status: 'idle' } })
    usePortals.setState({ entering: false })
    await vi.advanceTimersByTimeAsync(RETRY_MS + 10)
    expect(currentPadMode()).toBe('terrain')
  })

  it('RETURN from a plain look (GO TO IT, a tapped deployment): MAIN back on your avatar, VIEW when a goal set the cursor', async () => {
    vi.useFakeTimers()
    useTerrain.setState({ active: false })
    useCyberspace.setState({ walking: false })
    S().focusOn(off(9n), 0, 'A THING')
    await vi.advanceTimersByTimeAsync(RETRY_MS * 2)
    // The look is in progress: left alone.
    expect(S().focus?.label).toBe('A THING')
    expect(currentPadMode()).toBe('hop')
    S().clearFocus()
    await vi.advanceTimersByTimeAsync(RETRY_MS + 10)
    expect(currentPadMode()).toBe('terrain')
    // The ride's look ended with the cursor left on a goal's last mile: VIEW there.
    useTerrain.setState({ active: false })
    useCyberspace.setState({ walking: false })
    useHyperspace.setState({ viewOwned: true })
    useCyberspace.setState({ cursor: off(6n) })
    useHyperspace.setState({ viewOwned: false })
    await vi.advanceTimersByTimeAsync(RETRY_MS + 10)
    expect(currentPadMode()).toBe('view')
    expect(S().cursor).toEqual(off(6n))
    // MAIN's VIEW, with the hotbar and the BAG (owner, 2026-12-18: "I have no hotbar ... The bag is also gone").
    expect(useViewToggle.getState().fromMain).toBe(true)
  })

  it('X in MAIN with nothing to stop, or any other way MAIN closes into HOP: MAIN again', async () => {
    vi.useFakeTimers()
    // X ends the walk TERRAIN is (useTerrain: WALK ending under TERRAIN ends TERRAIN).
    useCyberspace.setState({ walking: false })
    useTerrain.setState({ active: false })
    await vi.advanceTimersByTimeAsync(RETRY_MS + 10)
    expect(currentPadMode()).toBe('terrain')
  })

  it('WALK left standing as a mode of its own (a portal\'s landing re-entering WALK, TERRAIN closed with the walk kept): MAIN, which walks', async () => {
    vi.useFakeTimers()
    useTerrain.setState({ active: false })
    expect(currentPadMode()).toBe('walk')
    expect(strandedInWalk()).toBe(true)
    await vi.advanceTimersByTimeAsync(RETRY_MS + 10)
    expect(currentPadMode()).toBe('terrain')
    expect(S().walking).toBe(true)
  })

  it('WALK left alone: SET EYE\'s TRY WALK (the workshop\'s preview) and a ride on a moving object', async () => {
    vi.useFakeTimers()
    useTryEye.setState({ shard: {} as never })
    useTerrain.setState({ active: false })
    await vi.advanceTimersByTimeAsync(RETRY_MS + 10)
    expect(currentPadMode()).toBe('walk')
    useWalk.setState({ riding: true })
    useTryEye.setState({ shard: null })
    await vi.advanceTimersByTimeAsync(RETRY_MS + 10)
    expect(currentPadMode()).toBe('walk')
    useWalk.setState({ riding: false })
    await vi.advanceTimersByTimeAsync(RETRY_MS + 10)
    expect(currentPadMode()).toBe('terrain')
  })

  it('NAVIGATE on a saved chunk (GOAL\'s walking leg): VIEW on the target with HOP HERE ready, never HOP', async () => {
    const target = off(12n)
    useHyperspace.setState({ sync: { ...useHyperspace.getState().sync, status: 'ready' }, tipHeight: 0 })
    useGoal.getState().planTo(target, 0, 'CHUNK')
    await flush()
    expect(currentPadMode()).toBe('view')
    expect(S().cursor).toEqual(target)
    useGoal.setState({ goal: null })
  })

  it('a VIEW opened from the old HOP (a ride\'s last mile, a goal from a look) has the hotbar and the BAG, as from MAIN', async () => {
    // Owner, 2026-12-18, VIEW on a far village after a HOSAKA ride: "I have no hotbar ... The bag is also gone from this
    // overlay." The pad was in HOP when VIEW opened, so VIEW was not counted as MAIN's and useViewBag kept both off.
    useViewToggle.setState({ fromMain: false, terrainFrom: null })
    S().focusOn(off(30n), 0, 'GO TO IT')
    expect(currentPadMode()).toBe('hop')
    const target = off(40n)
    useHyperspace.setState({ sync: { ...useHyperspace.getState().sync, status: 'ready' }, tipHeight: 0 })
    useGoal.getState().planTo(target, 0, 'HEARTHLIGHT')
    await flush()
    expect(currentPadMode()).toBe('view')
    expect(S().cursor).toEqual(target)
    expect(useViewToggle.getState().fromMain).toBe(true)
    const bag = mountHook(() => useViewBag(), {})
    await settle()
    expect(bag.current()).toBe(true)
    await bag.unmount()
    // VIEW again still goes to MAIN, one press.
    pressView()
    expect(currentPadMode()).toBe('terrain')
    useGoal.setState({ goal: null })
  })
})

describe('left alone', () => {
  it('spectating, history under a look, a ride, a move proving, a deploy lined up: no move', () => {
    expect(strandedInHop()).toBe(true)
    // Your own history alone is MAIN's, never the old HOP's (owner, 2026-12-14: no mode bar, only a reload got out):
    // stranded, so the watcher brings it back to the latest and MAIN. Under a look it is the look's, left alone.
    useCyberspace.setState({ exploreIndex: 0 })
    expect(strandedInHop()).toBe(true)
    useCyberspace.setState({ focus: { position: { ...S().position }, plane: S().plane, label: 'A SHARD' } })
    expect(strandedInHop()).toBe(false)
    useCyberspace.setState({ exploreIndex: null, focus: null, proof: { ...S().proof, status: 'computing' } })
    expect(strandedInHop()).toBe(false)
    useCyberspace.setState({ proof: { ...S().proof, status: 'idle' } })
    useShards.setState({ pending: { type: 'message', text: 'hi' } as never })
    expect(strandedInHop()).toBe(false)
    useShards.setState({ pending: null })
    useCyberspace.setState({ transit: {} as never })
    expect(strandedInHop()).toBe(false)
    useCyberspace.setState({ transit: null, spectate: 'c'.repeat(64) as never })
    expect(strandedInHop()).toBe(false)
    useCyberspace.setState({ spectate: null })
    expect(strandedInHop()).toBe(true)
  })

  it('the teaching list (the newcomer view, the tour, /demo) keeps HOP as a mode', async () => {
    useNewcomer.setState({ record: { stage: 'newcomer', choice: 'newcomer', seen: [] } as never }); useTeachingList.setState({ on: true })
    expect(strandedInHop()).toBe(false)
    arm()
    await flush()
    expect(currentPadMode()).toBe('hop')
    // WALK too stays the teaching list's mode.
    useCyberspace.setState({ walking: true })
    expect(strandedInWalk()).toBe(false)
    await flush()
    expect(currentPadMode()).toBe('walk')
  })
})

describe('a portal\'s landing, entered from MAIN', () => {
  it('past the tour opens MAIN again, never WALK as a mode of its own', async () => {
    expect(currentPadMode()).toBe('hop')
    await walkAgainAfterPortal()
    expect(currentPadMode()).toBe('terrain')
  })
})

// Review of #1105: the watcher heard only the pad's own stores, so moving past the tour (SKIP on a HOP step, the tour's
// end, Settings' "Show everything") left the pad in HOP, a teaching BUILD or WALK until something else changed.
describe('moving off the teaching list', () => {
  // As Settings' switch does it: the watcher hears the newcomer view, which had the list with it.
  const offTheList = (): void => { useTeachingList.setState({ on: false }); useNewcomer.setState({ record: { seen: [] } }) }
  afterEach(() => {
    useTeachingList.setState({ on: false })
    useShards.setState({ pending: null })
    useBuilder.getState().exit()
  })

  it('the list goes with the pad in HOP, and MAIN follows at once', async () => {
    useTeachingList.setState({ on: true })
    arm()
    await flush()
    expect(currentPadMode()).toBe('hop')
    offTheList()
    await flush()
    expect(currentPadMode()).toBe('terrain')
  })

  it('left in BUILD with nothing lined up: BUILD ends, MAIN or VIEW on its cursor', async () => {
    useTeachingList.setState({ on: true })
    useBuilder.getState().enter('build')
    expect(currentPadMode()).toBe('build')
    arm()
    await flush()
    expect(currentPadMode()).toBe('build')
    offTheList()
    await flush()
    expect(useBuilder.getState().active).toBe(false)
    expect(['terrain', 'view']).toContain(currentPadMode())
  })

  it('left in BUILD with a deploy lined up: kept, as a placing session in VIEW', async () => {
    useTeachingList.setState({ on: true })
    useBuilder.getState().enter('build')
    useShards.setState({ pending: { type: 'message', text: 'hi' } as never })
    arm()
    await flush()
    offTheList()
    await flush()
    expect(useBuilder.getState().active).toBe(true)
    expect(useBuilder.getState().quiet).toBe(true)
    expect(useShards.getState().pending).not.toBeNull()
    expect(currentPadMode()).toBe('view')
  })

  it('Settings\' "Show everything" (the newcomer view left) in HOP: MAIN', async () => {
    useNewcomer.setState({ record: { stage: 'newcomer', choice: 'newcomer', seen: [] } as never }); useTeachingList.setState({ on: true })
    arm()
    await flush()
    expect(currentPadMode()).toBe('hop')
    useNewcomer.setState({ record: { seen: [] } }); useTeachingList.setState({ on: false })
    await flush()
    expect(currentPadMode()).toBe('terrain')
  })

  it('WALK with a deploy lined up is left alone: MAIN would only refuse it, every second', () => {
    useCyberspace.setState({ walking: true })
    expect(strandedInWalk()).toBe(true)
    useShards.setState({ pending: { type: 'message', text: 'hi' } as never })
    expect(strandedInWalk()).toBe(false)
    useCyberspace.setState({ walking: false })
  })
})

describe('?mode=view on arrival wins over the watcher', () => {
  const loc = (search: string) => ({ pathname: '/', search, hash: '' })
  const hist = { replaceState: () => {}, state: null }
  afterEach(() => { takeArrivalMode(loc(''), hist) })

  it('holds HOP while the address\'s mode is pending, and goes on to MAIN once it is dropped', async () => {
    vi.useFakeTimers()
    takeArrivalMode(loc('?mode=view'), hist)
    arm()
    await vi.advanceTimersByTimeAsync(10)
    expect(currentPadMode()).toBe('hop')
    takeArrivalMode(loc(''), hist)
    await vi.advanceTimersByTimeAsync(RETRY_MS + 10)
    expect(currentPadMode()).toBe('terrain')
  })

  it('a MAIN already open at your avatar is untouched: VIEW opens from it, as MAIN\'s VIEW button does', async () => {
    arm()
    await flush()
    expect(currentPadMode()).toBe('terrain')
    expect(applyArrivalMode('view')).toBe(true)
    expect(following()).toBe(true)
  })
})

// Owner, 2026-12-05: "refresh > menu > close menu > old ui and then it zooms into first person and gets MAIN ui". The
// watcher waited for the relays' check of the head (up to 15 s) with the old HOP pad on screen. Now it waits for the
// saved chain only, and the old pad is not drawn while MAIN or VIEW is about to open (oldPadHeld, App).
describe('past the tour the old pad never shows: a load, the menu opened and closed, Escape', () => {
  /** The modes whose pad is the old one (the teaching list's). */
  const OLD = ['hop', 'walk', 'build', 'scan']
  /** App's menu and its pad, as App reads them: the menu open or shut, and whether the pad is held back. */
  const harness = () => mountHook(() => { const [open] = useMenuOpen(false); return { open, held: useOldPadHeld() } }, {})
  let h: ReturnType<typeof harness> | null = null
  /** The old pad on screen now: the pad in an old mode and not held back. Checked after every step. */
  const steps: string[] = []
  const look = async (step: string): Promise<void> => {
    await settle()
    const shown = OLD.includes(currentPadMode()) && !h!.current().held
    steps.push(`${step}: ${currentPadMode()}${h!.current().held ? ' (held)' : ''}`)
    expect(shown, `${step}: the old ${currentPadMode()} pad on screen (${steps.join(', ')})`).toBe(false)
  }
  afterEach(async () => { vi.useRealTimers(); await h?.unmount(); h = null; steps.length = 0; setMenuOpen(false) })

  it('MAIN: the menu opened and closed before the chain is in, then after; Escape and M too; every step checked', async () => {
    arm(true)
    h = harness()
    await look('loaded, the chain not in')
    expect(currentPadMode()).toBe('hop')
    setMenuOpen(true)
    await look('menu opened')
    expect(h.current().open).toBe(true)
    setMenuOpen(false)
    await look('menu closed')
    release()
    await flush()
    await look('the chain in')
    expect(currentPadMode()).toBe('terrain')
    setMenuOpen(true)
    await look('menu opened in MAIN')
    // Escape folds the menu as its close does (App useEscape('menu')).
    setMenuOpen(false)
    await look('menu closed by Escape in MAIN')
    toggleMenuOpen()
    await look('M opens it')
    toggleMenuOpen()
    await look('M closes it')
    expect(currentPadMode()).toBe('terrain')
  })

  it('VIEW: the menu opened and closed, Escape and M, stays VIEW; back to MAIN with VIEW again', async () => {
    arm()
    h = harness()
    await flush()
    await look('loaded')
    expect(openFreeView()).toBe('view')
    await look('VIEW')
    setMenuOpen(true)
    await look('menu opened in VIEW')
    setMenuOpen(false)
    await look('menu closed in VIEW')
    toggleMenuOpen()
    await look('M opens it in VIEW')
    toggleMenuOpen()
    await look('M closes it in VIEW')
    expect(currentPadMode()).toBe('view')
    pressView()
    await flush()
    await look('VIEW again')
    expect(currentPadMode()).toBe('terrain')
  })

  it('MAIN closing into HOP (a respawn, X with nothing to stop): held back until MAIN opens again', async () => {
    vi.useFakeTimers()
    arm()
    h = harness()
    await vi.advanceTimersByTimeAsync(10)
    expect(currentPadMode()).toBe('terrain')
    useCyberspace.setState({ walking: false })
    useTerrain.setState({ active: false })
    expect(currentPadMode()).toBe('hop')
    expect(oldPadHeld()).toBe(true)
    await vi.advanceTimersByTimeAsync(RETRY_MS + 10)
    expect(currentPadMode()).toBe('terrain')
  })

  it('a try refused (MAIN would not open) gives the old pad back as the way on, never no controls', async () => {
    vi.useFakeTimers()
    field.ready = false
    arm()
    await vi.advanceTimersByTimeAsync(10)
    expect(currentPadMode()).toBe('hop')
    expect(oldPadHeld()).toBe(false)
    field.ready = true
    await vi.advanceTimersByTimeAsync(RETRY_MS + 10)
    expect(currentPadMode()).toBe('terrain')
    expect(oldPadHeld()).toBe(false)
  })

  it('the teaching list keeps its HOP pad: nothing held', () => {
    useNewcomer.setState({ record: { stage: 'newcomer', choice: 'newcomer', seen: [] } as never }); useTeachingList.setState({ on: true })
    expect(currentPadMode()).toBe('hop')
    expect(oldPadHeld()).toBe(false)
  })

  it('the default start waits for the saved chain only, not the relays\' check of the head', async () => {
    useCyberspace.setState({ selfCheck: { pubkey: S().identity.pubkey, status: 'checking' } as never })
    stop = watchMainOrView()
    for (let i = 0; i < 40 && currentPadMode() !== 'terrain'; i++) await new Promise((r) => setTimeout(r, 5))
    expect(S().selfCheck.status).toBe('checking')
    expect(currentPadMode()).toBe('terrain')
  })
})
