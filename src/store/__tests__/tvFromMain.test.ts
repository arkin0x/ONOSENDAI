/**
 * tvFromMain.test.ts - Cyberspace TV past the tour (tour-main-view PLAN.md PR 1, problems 1 and 4): every player past
 * the tour stands in MAIN, which walks, and TV refused to start while walking ("Not during WALK"). TV now starts from
 * MAIN and from VIEW, comes back to where it started, keeps the blockers that own the camera or have something on its
 * way (store/useTv.ts tvBlocked), and the MAIN or VIEW watcher (store/mainOrView.ts) never opens MAIN or VIEW under TV,
 * tuning included, which would end it.
 *
 * MAIN's own opening and closing (padMode enterTerrainMode, useTerrain `exit`, the field and its relays) are stood in
 * for, as mainOrView.test.ts does: they turn TERRAIN and the walk on and off as the real ones do. Nothing is sent: the
 * relay is a stub, and TV's only write (its anonymous watching ping) lands in it.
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
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/contacts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/contacts')>()),
  followsOf: async () => [],
  fetchContacts: async () => [],
}))

const field = vi.hoisted(() => ({ opened: 0 }))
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
      field.opened++
      return true
    },
  }
})

import type { Filter } from 'nostr-tools'
import type { RelayAnswer } from '../../lib/relayOutcome'
import { positionHex, type NostrEvent } from '../../lib/events'
import { V2_EPOCH } from '../../lib/tv/tape'
import { useCyberspace, VIEW_FOCUS_LABEL } from '../useCyberspace'
import { useTerrain } from '../useTerrain'
import { useWalk } from '../useWalk'
import { useShards } from '../useShards'
import { useBuilder } from '../useBuilder'
import { usePortals } from '../usePortals'
import { useDemo } from '../useDemo'
import { useTutorial } from '../useTutorial'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { currentPadMode } from '../padMode'
import { useTeachingList, customModesApply } from '../modeOrder'
import { hopInProgress, strandedInHop, watchMainOrView } from '../mainOrView'
import { watchFirstArrival } from '../useTutorial'
import { TUTORIAL_SCRIPT } from '../../tutorial/script'
import { setTutorialSwitch } from '../../tutorial/gate'
import { cityViewUp } from '../../tutorial/director'
import '../../tutorial/mainView'
import '../../tutorial/terrainRoute'
import '../../tutorial/buildRoute'
import { NEXT_START_KEY, startTvInPlace, TV_FOCUS_LABEL, setTvAsk, tvBlocked, useTv } from '../useTv'
import { useHopHold } from '../hopHold'

// A short tape: one avatar's trip, so TV gets its first shot and takes the camera.
const A = '1'.repeat(64)
let n = 0
const id = (): string => (n++).toString(16).padStart(64, 'f')
const at = (x: bigint) => positionHex({ x, y: 5n, z: 7n }, 0)
const T0 = V2_EPOCH + 1000
const tape: NostrEvent[] = [
  { id: id(), pubkey: A, created_at: T0, kind: 3333, tags: [['A', 'spawn'], ['C', A]], content: '', sig: '' },
  ...[0, 1, 2].map((i): NostrEvent => ({ id: id(), pubkey: A, created_at: T0 + 100 + 2 * i, kind: 3333, tags: [['A', 'hop'], ['e', '0'.repeat(64), '', 'genesis'], ['e', '0'.repeat(64), '', 'previous'], ['c', at(1000n + BigInt(i))], ['C', at(1001n + BigInt(i))], ['proof', 'a'.repeat(64)]], content: '', sig: '' })),
]
/** How long the relay takes to answer, ms (fake time): long keeps TV tuning. */
let lag = 0
async function ask(f: Filter): Promise<RelayAnswer[]> {
  if (lag > 0) await new Promise((r) => setTimeout(r, lag))
  return [{ url: 'wss://relay.test', outcome: 'answered', events: tape
    .filter((e) => (!f.kinds || f.kinds.includes(e.kind)) && (f.since === undefined || e.created_at >= f.since) && (f.until === undefined || e.created_at <= f.until) && (!f.authors || f.authors.includes(e.pubkey)))
    .sort((a, b) => b.created_at - a.created_at)
    .slice(0, f.limit ?? Infinity) }]
}

const S = () => useCyberspace.getState()
const ME = 'a'.repeat(64)
const off = (k: bigint) => ({ ...S().position, x: S().position.x + k })
async function run(ms: number): Promise<void> {
  for (let t = 0; t < ms; t += 100) await vi.advanceTimersByTimeAsync(100)
}
const flush = async (): Promise<void> => { for (let i = 0; i < 4; i++) await Promise.resolve() }

/** MAIN at your avatar, as the watcher opens it: TERRAIN on, walking, nothing landing. */
function inMain(): void {
  useCyberspace.setState({ focus: null, walking: true, cursor: { ...S().position }, plane: S().headPlane })
  useTerrain.setState({ active: true })
}
/** VIEW on a spot off your avatar, HOP HERE ready there. */
function inView(): void {
  useTerrain.setState({ active: false })
  useCyberspace.setState({ walking: false })
  S().viewAt(off(6n), S().plane, VIEW_FOCUS_LABEL, 3)
}

let stopWatching: (() => void) | null = null
/** The watcher armed, with the chain and its head in. */
async function arm(): Promise<void> {
  stopWatching = watchMainOrView(async () => {})
  await flush()
}

const realExit = useTerrain.getState().exit

beforeEach(() => {
  lag = 0
  field.opened = 0
  published.length = 0
  localStorage.removeItem(NEXT_START_KEY)
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'performance'] })
  let calls = 0
  vi.spyOn(Math, 'random').mockImplementation(() => (calls++ % 2 === 0 ? 0 : 0.999))
  setTvAsk(ask)
  // MAIN closing as useTerrain `exit` closes it, at once: TERRAIN off, the walk ended (its own exit), the zoom kept.
  useTerrain.setState({ exit: async () => { useTerrain.setState({ active: false }); useWalk.getState().exit() } })
  useNewcomer.setState({ record: { seen: [] } }); useTeachingList.setState({ on: false })
  useTutorial.setState({ active: false })
  useDemo.setState({ active: false })
  useShards.setState({ pending: null, deployStatus: 'idle' })
  usePortals.setState({ entering: false })
  useBuilder.setState({ active: false, quiet: false })
  useWalk.setState({ queue: [], open: null, running: null, falling: false, riding: false, behind: 0 })
  useCyberspace.setState({ identity: { pubkey: ME, npub: '' }, spectate: null, exploreIndex: null, transit: null, plan: null, proof: { ...S().proof, status: 'idle' } })
})

afterEach(() => {
  stopWatching?.()
  stopWatching = null
  useTv.getState().stop()
  useTerrain.setState({ active: false, exit: realExit })
  useCyberspace.setState({ walking: false, focus: null, cursor: { ...S().position } })
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('TV from MAIN', () => {
  it('starts: the TV button is no longer "Not during WALK" for a player standing in MAIN', () => {
    inMain()
    expect(currentPadMode()).toBe('terrain')
    expect(tvBlocked()).toBeNull()
    expect(useTv.getState().start()).toBe(true)
    expect(useTv.getState().on).toBe(true)
    // MAIN ended quietly: TERRAIN off, the walk ended at your head.
    expect(useTerrain.getState().active).toBe(false)
    expect(S().walking).toBe(false)
  })

  it('the watcher stays quiet while TV tunes and plays (no MAIN opened under it), and opens MAIN once TV is off', async () => {
    inMain()
    await arm()
    const opened = field.opened
    lag = 3000
    useTv.getState().start()
    // Tuning: TV has no shot yet, the pad stands in the old HOP at your head. Left alone, retries included.
    expect(useTv.getState().status).toBe('tuning')
    await flush()
    expect(hopInProgress()).toBe(true)
    expect(strandedInHop()).toBe(false)
    await run(2500)
    expect(useTv.getState().on).toBe(true)
    expect(field.opened).toBe(opened)
    expect(currentPadMode()).toBe('hop')
    // Playing: TV's own view has the camera, still on.
    lag = 0
    for (let i = 0; i < 60 && S().focus?.label !== TV_FOCUS_LABEL; i++) await run(500)
    expect(S().focus?.label).toBe(TV_FOCUS_LABEL)
    expect(useTv.getState().on).toBe(true)
    expect(field.opened).toBe(opened)
    // Off: back in MAIN at your avatar, nothing of TV's view left.
    useTv.getState().stop()
    await flush()
    expect(currentPadMode()).toBe('terrain')
    expect(field.opened).toBe(opened + 1)
    expect(S().focus).toBeNull()
    expect(S().cursor).toEqual(S().position)
  })

  it('OFF while still tuning lands in MAIN too', async () => {
    inMain()
    await arm()
    lag = 5000
    useTv.getState().start()
    await run(1000)
    expect(useTv.getState().shot).toBeNull()
    useTv.getState().stop()
    await flush()
    expect(currentPadMode()).toBe('terrain')
  })

  it('mid walk proof: refused, MAIN and its steps kept as they were', () => {
    inMain()
    const step = off(1n)
    useWalk.setState({ queue: [step], behind: 1 })
    useCyberspace.setState({ proof: { ...S().proof, status: 'computing' } })
    expect(tvBlocked()).toBe('Not while your last steps are landing')
    expect(useTv.getState().start()).toBe(false)
    expect(useTv.getState().on).toBe(false)
    expect(currentPadMode()).toBe('terrain')
    expect(useWalk.getState().queue).toEqual([step])
    // The open segment, a fall: the same.
    useWalk.setState({ queue: [], behind: 0 })
    useCyberspace.setState({ proof: { ...S().proof, status: 'idle' } })
    useWalk.setState({ open: { from: S().position, to: step } as never })
    expect(tvBlocked()).toBe('Not while your last steps are landing')
    useWalk.setState({ open: null, falling: true })
    expect(tvBlocked()).toBe('Not while your last steps are landing')
    useWalk.setState({ falling: false })
    expect(tvBlocked()).toBeNull()
  })

  it('riding a moving object: refused', () => {
    inMain()
    useWalk.setState({ riding: true })
    expect(tvBlocked()).toBe('Not while riding')
    expect(useTv.getState().start()).toBe(false)
    expect(useTerrain.getState().active).toBe(true)
  })
})

describe('TV from VIEW', () => {
  it('starts, the watcher quiet, and OFF puts the same VIEW back (cursor, zoom), left as VIEW', async () => {
    inView()
    await arm()
    const was = S()
    expect(currentPadMode()).toBe('view')
    expect(tvBlocked()).toBeNull()
    expect(useTv.getState().start()).toBe(true)
    await run(2000)
    expect(S().focus?.label).toBe(TV_FOCUS_LABEL)
    expect(field.opened).toBe(0)
    useTv.getState().stop()
    await flush()
    expect(currentPadMode()).toBe('view')
    expect(S().focus).toEqual(was.focus)
    expect(S().cursor).toEqual(was.cursor)
    expect(S().scaleExp).toBe(was.scaleExp)
    expect(field.opened).toBe(0)
  })

  it('a hop being proved, a route running, a placing session, a deploy or a portal: refused', () => {
    inView()
    useCyberspace.setState({ proof: { ...S().proof, status: 'computing' } })
    expect(tvBlocked()).toBe('Not while a hop is being proved')
    useCyberspace.setState({ proof: { ...S().proof, status: 'idle' }, plan: { status: 'running' } as never })
    expect(tvBlocked()).toBe('Not while a hop is being proved')
    useCyberspace.setState({ plan: null })
    useBuilder.setState({ active: true, quiet: true })
    expect(tvBlocked()).toBe('Not while placing')
    useBuilder.setState({ active: false, quiet: false })
    useShards.setState({ deployStatus: 'working' })
    expect(tvBlocked()).toBe('Not while deploying')
    useShards.setState({ deployStatus: 'idle' })
    usePortals.setState({ entering: true })
    expect(tvBlocked()).toBe('Not while a portal takes you')
    usePortals.setState({ entering: false })
    expect(tvBlocked()).toBeNull()
    expect(useTv.getState().on).toBe(false)
  })

  it('a HOP HERE held when TV starts is let go: nothing hops under TV', () => {
    inView()
    useHopHold.setState({ phase: 'holding', startedAt: Date.now() })
    useTv.getState().start()
    expect(useHopHold.getState().phase).toBeNull()
  })
})

describe('unchanged', () => {
  it('the teaching list keeps WALK and TERRAIN blocked, and /demo blocks TV', () => {
    useNewcomer.setState({ record: { stage: 'newcomer', choice: 'newcomer', seen: [] } as never }); useTeachingList.setState({ on: true })
    useCyberspace.setState({ walking: true })
    expect(tvBlocked()).toBe('Not during WALK')
    inMain()
    expect(tvBlocked()).toBe('Not during WALK')
    expect(useTv.getState().start()).toBe(false)
    useNewcomer.setState({ record: { seen: [] } }); useTeachingList.setState({ on: false })
    useTerrain.setState({ active: false })
    useCyberspace.setState({ walking: false })
    useDemo.setState({ active: true })
    expect(tvBlocked()).toBe('Not during the tour')
    useDemo.setState({ active: false })
    useBuilder.setState({ active: true, quiet: false })
    expect(tvBlocked()).toBe('Not during BUILD')
  })

  it('TV on its own (/tv at load, the old HOP at your head): the watcher waits for TV, then MAIN', async () => {
    useTerrain.setState({ active: false })
    useCyberspace.setState({ walking: false, focus: null, cursor: { ...S().position } })
    useTv.getState().start()
    await arm()
    await run(2000)
    expect(field.opened).toBe(0)
    useTv.getState().stop()
    await flush()
    expect(currentPadMode()).toBe('terrain')
  })

  it('a newcomer\'s TV stays on the teaching list it was on; past the tour TV no longer moves the list', () => {
    useNewcomer.setState({ record: { stage: 'newcomer', choice: 'newcomer', seen: [] } as never }); useTeachingList.setState({ on: true })
    useTv.setState({ on: true })
    expect(customModesApply()).toBe(false)
    useNewcomer.setState({ record: { seen: [] } }); useTeachingList.setState({ on: false })
    expect(customModesApply()).toBe(true)
    useTv.setState({ on: false })
  })

  it('sends nothing but TV\'s anonymous watching ping', async () => {
    inMain()
    useTv.getState().start()
    await run(3000)
    useTv.getState().stop()
    expect(published.filter((e) => (e as { kind?: number }).kind !== 23334)).toEqual([])
  })
})

describe('TV from the tutorial, its own button pressed', () => {
  /** An address bar and a history, as startTvInPlace, OFF and the tutorial read them. */
  function browser(): { path: () => string } {
    const entries: Array<{ path: string; state: unknown }> = [{ path: '/', state: null }]
    const pops = new Set<() => void>()
    const location = { get pathname() { return entries.at(-1)!.path }, search: '', hash: '', href: 'https://test/' }
    const history = {
      get state() { return entries.at(-1)!.state },
      pushState: (state: unknown, _: string, path: string) => { entries.push({ path, state }) },
      replaceState: (state: unknown, _: string, path?: string) => { entries[entries.length - 1] = { path: path ?? location.pathname, state } },
      back: () => { setTimeout(() => { if (entries.length > 1) entries.pop(); for (const l of [...pops]) l() }, 20) },
    }
    vi.stubGlobal('window', { location, history, innerWidth: 390, innerHeight: 844, addEventListener: (k: string, l: () => void) => { if (k === 'popstate') pops.add(l) }, removeEventListener: (_: string, l: () => void) => { pops.delete(l) }, dispatchEvent: () => true, matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }) })
    return { path: () => location.pathname }
  }

  it.each(['inventory', 'to-course', 'workshop', 'city', 'choice', 'friend'])('from the card "%s": TV opens and stays, and OFF brings the card back', async (at) => {
    const { path } = browser()
    setTutorialSwitch(true)
    inMain()
    await arm()
    const stop = watchFirstArrival()
    const t = () => useTutorial.getState()
    const step = (): string => (t().active ? t().script.steps[t().index]!.id : 'none')
    const script = t().script
    try {
      useTutorial.setState({ script: TUTORIAL_SCRIPT })
      t().start({ at })
      await run(500)
      expect(step()).toBe(at)
      expect(cityViewUp()).toBe(at === 'city')
      startTvInPlace()
      expect(useTv.getState().on, 'on at once').toBe(true)
      expect(path()).toBe('/tv')
      await run(3000)
      expect(useTv.getState().on, 'and still on').toBe(true)
      expect(S().focus?.label).toBe(TV_FOCUS_LABEL)
      expect(step()).toBe('none')
      useTv.getState().stop()
      // The view under the city's look is what TV gave back.
      expect(cityViewUp()).toBe(false)
      await run(1500)
      expect(path()).toBe('/')
      expect(step(), 'the card is back').toBe(at)
      expect(cityViewUp(), 'with the look it opens').toBe(at === 'city')
    } finally {
      stop()
      if (t().active) t().pause()
      useTutorial.setState({ script })
      vi.unstubAllGlobals()
    }
  }, 30_000)

  it('the address stays where it is when TV does not come on', () => {
    const { path } = browser()
    useDemo.setState({ active: true })
    try {
      startTvInPlace()
      expect(useTv.getState().on).toBe(false)
      expect(path()).toBe('/')
    } finally { vi.unstubAllGlobals() }
  })
})
