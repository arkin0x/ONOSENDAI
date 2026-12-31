/**
 * rideScreen.test.ts - the ride screen past the tour (store/rideScreen.ts, hud/rideLine.ts; owner, 2026-12-18): while a
 * ride is under way the old HOP stays held, nothing moves you, VIEW opens over the ride and comes back to it, and every
 * way a ride ends (landing, CANCEL, EXIT, a HOSAKA error, a paid job cancelled) opens MAIN again.
 *
 * MAIN's own opening is stood in for as mainOrView.test.ts does: TERRAIN on and walking under it.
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

vi.mock('../../lib/hyperspace/ride', async (o) => ({ ...(await o<typeof import('../../lib/hyperspace/ride')>()) }))
const workers = vi.hoisted(() => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/workers', () => workers)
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

vi.mock('../padMode', async (importOriginal) => {
  const real = await importOriginal<typeof import('../padMode')>()
  const { useTerrain, terrainRefusal } = await import('../useTerrain')
  const { useCyberspace } = await import('../useCyberspace')
  return {
    ...real,
    enterTerrainMode: () => {
      if (real.currentPadMode() === 'terrain') return true
      // As the real one: refused mid-ride (useTerrain enter's rideUnderWay).
      if (terrainRefusal() !== null) return false
      if (useCyberspace.getState().focus !== null) useCyberspace.getState().clearFocus()
      useCyberspace.setState({ walking: true })
      useTerrain.setState({ active: true })
      return true
    },
  }
})

/** The pad past the tour everywhere, as the tutorial is to have it too: the ride inside it keeps the tour's bar all the same. */
const pad = vi.hoisted(() => ({ everywhere: false }))
vi.mock('../modeOrder', async (importOriginal) => {
  const real = await importOriginal<typeof import('../modeOrder')>()
  return { ...real, customModesApply: () => pad.everywhere || real.customModesApply(), useCustomModesApply: () => pad.everywhere || real.useCustomModesApply() }
})

import { useCyberspace, VIEW_FOCUS_LABEL } from '../useCyberspace'
import { useTerrain, terrainRefusal } from '../useTerrain'
import { useShards } from '../useShards'
import { useHyperspace } from '../useHyperspace'
import { usePortals } from '../usePortals'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { useTutorial } from '../useTutorial'
import { currentPadMode } from '../padMode'
import { oldPadHeld, RETRY_MS, watchMainOrView } from '../mainOrView'
import { pressView, useViewToggle } from '../viewToggle'
import { rideKept, rideScreenNow, rideScreenOn } from '../rideScreen'
import { rideUnderWay, useRideRun } from '../rideRun'
import { endRide, rideLineOf } from '../../hud/rideLine'
import { useTwoPress, TwoPressButton } from '../../hud/twoPress'
import { hopRefusal, startHopHold, useHopHold } from '../hopHold'
import { mountHook, settle } from '../../test/hookRoot'
import { useBuilder } from '../useBuilder'
import { useWalk } from '../useWalk'
import * as rideLines from '../../lib/hyperspace/ride'
import '../placeSession'
import '../hotbarPlace'

const S = () => useCyberspace.getState()
const flush = async (): Promise<void> => { for (let i = 0; i < 4; i++) await Promise.resolve() }
const off = (n: bigint) => ({ ...S().position, x: S().position.x + n })
const TRANSIT = { previousId: 'e'.repeat(64), fromHeight: 3, plane: 0 } as never
const IDLE_RUN = { progress: null, hosaka: false, path: null, error: null, boarding: false }
const PROGRESS = { done: 2, total: 9, price: null, etaMs: 60_000 } as never
const HEAD = 'd'.repeat(64)
const ownHead = useCyberspace.getState().prevEventId
function rideJob(stage: string) { return { action: 'ride', stage, jobId: 'j1', pubkey: 'a'.repeat(64), prevEventId: HEAD } as never }
/** Your chain's head is the boarding the ride was bought from. */
function onTheLine(): void {
  vi.spyOn(rideLines, 'lineStateOf').mockReturnValue({ previousId: HEAD } as never)
  useCyberspace.setState({ prevEventId: HEAD })
}

function hopAtHead(): void {
  useTerrain.setState({ active: false })
  useCyberspace.setState({ walking: false, focus: null, spectate: null, exploreIndex: null, transit: null, plan: null, cursor: { ...S().position }, plane: S().headPlane })
}
/** Off MAIN onto the line, as a BOARD leaves you: HOP underneath, boarded. */
function board(): void {
  useTerrain.setState({ active: false })
  useCyberspace.setState({ walking: false, transit: TRANSIT })
}
function cloudIdle(): void {
  useCyberspace.setState({ cloud: { ...S().cloud, status: 'idle', job: null, progress: null, rideError: null } })
}

let stop: (() => void) | null = null
async function inMain(): Promise<void> {
  stop = watchMainOrView(() => Promise.resolve())
  await flush()
  expect(currentPadMode()).toBe('terrain')
}

beforeEach(() => {
  useNewcomer.setState({ record: { seen: [] } })
  useTutorial.setState({ active: false })
  useShards.setState({ pending: null, deployStatus: 'idle' })
  useHyperspace.setState({ viewOwned: false })
  usePortals.setState({ entering: false })
  useRideRun.setState(IDLE_RUN)
  useViewToggle.setState({ fromMain: false, terrainFrom: null })
  useCyberspace.setState({ identity: { pubkey: 'a'.repeat(64), npub: '' }, proof: { ...S().proof, status: 'idle' } })
  cloudIdle()
  hopAtHead()
  workers.postProof.mockClear()
})

afterEach(() => {
  if (useBuilder.getState().active) useBuilder.getState().exit()
  useShards.setState({ pending: null })
  stop?.()
  stop = null
  vi.useRealTimers()
  vi.restoreAllMocks()
  useCyberspace.setState({ prevEventId: ownHead })
  useRideRun.setState(IDLE_RUN)
  cloudIdle()
  hopAtHead()
})

describe('what counts as a ride', () => {
  it('boarded, proved here, or HOSAKA working on a ride; a HOSAKA error is over', () => {
    expect(rideUnderWay(S())).toBe(false)
    useCyberspace.setState({ transit: TRANSIT })
    expect(rideUnderWay(S())).toBe(true)
    useCyberspace.setState({ transit: null })
    useRideRun.setState({ progress: PROGRESS })
    expect(rideUnderWay(S())).toBe(true)
    useRideRun.setState(IDLE_RUN)
    useCyberspace.setState({ cloud: { ...S().cloud, status: 'computing', job: rideJob('computing') } })
    expect(rideUnderWay(S())).toBe(true)
    useCyberspace.setState({ cloud: { ...S().cloud, status: 'error' } })
    expect(rideUnderWay(S())).toBe(false)
    // HOSAKA's other work (a hop's route) is not a ride.
    useCyberspace.setState({ cloud: { ...S().cloud, status: 'computing', job: { action: 'move' } as never } })
    expect(rideUnderWay(S())).toBe(false)
  })

  it('the ride screen is past the tour only; the tour keeps its own ride layout', () => {
    board()
    expect(rideScreenOn()).toBe(true)
    expect(rideScreenNow()).toBe('home')
    useTutorial.setState({ active: true })
    expect(rideScreenOn()).toBe(false)
    expect(rideScreenNow()).toBe('off')
    // On MAIN and VIEW's pad too.
    pad.everywhere = true
    try {
      expect(rideScreenOn()).toBe(false)
      expect(rideScreenNow()).toBe('off')
      useTutorial.setState({ active: false })
      expect(rideScreenOn()).toBe(true)
    } finally { pad.everywhere = false }
  })

  it('spectating someone while your ride runs: their view, not the ride screen', () => {
    board()
    useCyberspace.setState({ spectate: 'c'.repeat(64) as never })
    expect(rideScreenNow()).toBe('off')
  })
})

describe('nothing moves you mid-ride', () => {
  it('a hop is refused while a ride is proved here (no transit: a ride chained from a stop)', async () => {
    useRideRun.setState({ progress: PROGRESS })
    useCyberspace.setState({ cursor: off(3n) })
    await S().commit()
    expect(workers.postProof).not.toHaveBeenCalled()
    expect(S().proof.status).toBe('idle')
    expect(S().plan).toBe(null)
  })

  it('MAIN is refused, in the ride\'s own words', () => {
    useCyberspace.setState({ cloud: { ...S().cloud, status: 'computing', job: rideJob('computing') } })
    expect(terrainRefusal()).toBe('Wait until the ride lands.')
  })
})

describe('the ride screen holds the old HOP, then MAIN opens', () => {
  it('landing: the boarding over and the ride done, MAIN', async () => {
    vi.useFakeTimers()
    await inMain()
    board()
    useRideRun.setState({ progress: PROGRESS })
    await vi.advanceTimersByTimeAsync(RETRY_MS * 3)
    expect(currentPadMode()).toBe('hop')
    // The old pad is not held back here (a move is under way): the ride screen stands in for it (App showPad).
    expect(oldPadHeld()).toBe(false)
    expect(rideScreenNow()).toBe('home')
    // completeRide lands you: the transit cleared, the avatar and cursor at the stop.
    useRideRun.setState(IDLE_RUN)
    useCyberspace.setState({ transit: null, position: off(500n), cursor: off(500n) })
    await vi.advanceTimersByTimeAsync(RETRY_MS + 10)
    expect(currentPadMode()).toBe('terrain')
  })

  it('CANCEL on a ride proved here: MAIN', async () => {
    vi.useFakeTimers()
    await inMain()
    board()
    useRideRun.setState({ progress: PROGRESS })
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect(currentPadMode()).toBe('hop')
    endRide()
    // The pool stops and startRide's finally lets the progress go.
    useRideRun.setState(IDLE_RUN)
    await vi.advanceTimersByTimeAsync(RETRY_MS + 10)
    expect(S().transit).toBe(null)
    expect(currentPadMode()).toBe('terrain')
  })

  it('EXIT while only boarded: MAIN', async () => {
    vi.useFakeTimers()
    await inMain()
    board()
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect(currentPadMode()).toBe('hop')
    endRide()
    await vi.advanceTimersByTimeAsync(RETRY_MS + 10)
    expect(currentPadMode()).toBe('terrain')
  })

  it('a HOSAKA error off the line: MAIN (it used to leave the old HOP standing)', async () => {
    vi.useFakeTimers()
    await inMain()
    useTerrain.setState({ active: false })
    useCyberspace.setState({ walking: false, cloud: { ...S().cloud, status: 'computing', job: rideJob('computing') } })
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect(currentPadMode()).toBe('hop')
    useCyberspace.setState({ cloud: { ...S().cloud, status: 'error', rideError: 'HOSAKA could not finish the ride.' } })
    await vi.advanceTimersByTimeAsync(RETRY_MS + 10)
    expect(currentPadMode()).toBe('terrain')
  })

  it('a HOSAKA error while boarded: the ride screen stays, BOARDED with its reason and EXIT, until EXIT', async () => {
    vi.useFakeTimers()
    await inMain()
    board()
    useCyberspace.setState({ cloud: { ...S().cloud, status: 'error', job: rideJob('computing'), rideError: 'HOSAKA could not finish the ride.' } })
    await vi.advanceTimersByTimeAsync(RETRY_MS * 2)
    expect(currentPadMode()).toBe('hop')
    expect(rideScreenNow()).toBe('home')
    expect(rideLineOf(S(), useRideRun.getState())).toMatchObject({ name: 'BOARDED', moving: false, end: 'EXIT' })
    endRide()
    await vi.advanceTimersByTimeAsync(RETRY_MS + 10)
    expect(currentPadMode()).toBe('terrain')
  })

  it('CANCEL on a paid HOSAKA ride: off the line and in MAIN, the ride kept: RIDE PAID until FORFEIT', async () => {
    vi.useFakeTimers()
    await inMain()
    board()
    useCyberspace.setState({ cloud: { ...S().cloud, status: 'computing', job: rideJob('paid') } })
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect(currentPadMode()).toBe('hop')
    expect(rideLineOf(S(), useRideRun.getState())).toMatchObject({ name: 'HOSAKA', moving: true, end: 'CANCEL' })
    onTheLine()
    endRide()
    expect({ status: S().cloud.status, transit: S().transit, kept: rideKept() }).toEqual({ status: 'idle', transit: null, kept: true })
    expect(S().cloud.job).toMatchObject({ jobId: 'j1' })
    expect(rideLineOf(S(), useRideRun.getState(), rideKept())).toMatchObject({ name: 'RIDE PAID', moving: false, end: 'FORFEIT' })
    await vi.advanceTimersByTimeAsync(RETRY_MS + 10)
    expect(currentPadMode()).toBe('terrain')
    endRide()
    expect({ kept: rideKept(), job: S().cloud.job }).toEqual({ kept: false, job: null })
    expect(currentPadMode()).toBe('terrain')
  })

  for (const status of ['checking', 'computing'] as const) {
    it(`a kept ride picked up again (${status}) with GO's walk on: GO makes way for it, and the ride goes on`, async () => {
      vi.useFakeTimers()
      await inMain()
      onTheLine()
      useWalk.getState().enter()
      expect(S().walking).toBe(true)
      useCyberspace.setState({ cloud: { ...S().cloud, status, job: rideJob('computing') } })
      await vi.advanceTimersByTimeAsync(RETRY_MS + 10)
      expect({ walking: S().walking, status: S().cloud.status, name: rideLineOf(S(), useRideRun.getState(), rideKept()).name }).toEqual({ walking: false, status, name: 'HOSAKA' })
      // The view leaving you with the walk still on is the walk's end, not the ride's.
      useCyberspace.setState({ walking: true, focus: { label: 'X', view: true } as never })
      expect(S().cloud.status).toBe(status)
    })
  }

  it('a paid ride whose signature was declined: off the line, MAIN, and RIDE PAID with the reason', async () => {
    vi.useFakeTimers()
    await inMain()
    board()
    onTheLine()
    useCyberspace.setState({ cloud: { ...S().cloud, status: 'verifying', job: rideJob('computing') } })
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect({ kept: rideKept(), boarded: S().transit !== null }).toEqual({ kept: false, boarded: true })
    useCyberspace.setState({ cloud: { ...S().cloud, status: 'error', rideError: 'Signature declined' } })
    expect({ kept: rideKept(), transit: S().transit }).toEqual({ kept: true, transit: null })
    await vi.advanceTimersByTimeAsync(RETRY_MS + 10)
    expect(currentPadMode()).toBe('terrain')
  })

  it('CANCEL on an unpaid HOSAKA ride: the job and the boarding go, MAIN', async () => {
    vi.useFakeTimers()
    await inMain()
    board()
    useCyberspace.setState({ cloud: { ...S().cloud, status: 'awaiting_payment', job: rideJob('awaiting_payment') } })
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect(rideLineOf(S(), useRideRun.getState())).toMatchObject({ name: 'PAY HOSAKA', share: null, moving: true, end: 'CANCEL' })
    endRide()
    expect(S().cloud.job).toBe(null)
    expect(S().transit).toBe(null)
    await vi.advanceTimersByTimeAsync(RETRY_MS + 10)
    expect(currentPadMode()).toBe('terrain')
  })

  it('CANCEL while the ride is being sent to HOSAKA: let go, off the line, and another RIDE is a new one', async () => {
    await inMain()
    board()
    useRideRun.setState({ hosaka: true })
    useCyberspace.setState({ cloud: { ...S().cloud, status: 'quoting', job: null } })
    expect(rideLineOf(S(), useRideRun.getState())).toMatchObject({ name: 'HOSAKA', share: null, moving: true, end: 'CANCEL' })
    endRide()
    expect(S().cloud.status).toBe('idle')
    expect({ transit: S().transit, hosaka: useRideRun.getState().hosaka }).toEqual({ transit: null, hosaka: false })
    useRideRun.setState(IDLE_RUN)
  })

  it('CANCEL before anything was sent: the ride is never bought', async () => {
    const before = S().cloud
    expect(await S().rideViaHosaka({ previousId: S().prevEventId!, fromHeight: 1, toHeight: 2, toCoordHex: '0'.repeat(64), estSeconds: null, approvedMsats: 6_000, cancelled: () => true })).toBe(false)
    expect(S().cloud).toBe(before)
  })
})

describe('VIEW over the ride', () => {
  it('VIEW opens over the ride at your avatar; VIEW again comes back to the ride; MAIN never opens meanwhile', async () => {
    vi.useFakeTimers()
    await inMain()
    board()
    useRideRun.setState({ progress: PROGRESS })
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect(rideScreenNow()).toBe('home')
    pressView()
    expect(currentPadMode()).toBe('view')
    expect(S().focus?.label).toBe(VIEW_FOCUS_LABEL)
    expect(useViewToggle.getState().fromMain).toBe(true)
    expect(rideScreenNow()).toBe('view')
    // Looking far off: still no hop, and the watcher leaves VIEW alone.
    useCyberspace.setState({ cursor: off(40n) })
    await vi.advanceTimersByTimeAsync(RETRY_MS * 2)
    expect(currentPadMode()).toBe('view')
    pressView()
    expect(currentPadMode()).toBe('hop')
    expect(rideScreenNow()).toBe('home')
    expect(useViewToggle.getState().fromMain).toBe(false)
    // The ride proved here gets its own look back.
    expect(S().focus?.label).toBe('THE RIDE')
    await vi.advanceTimersByTimeAsync(RETRY_MS * 2)
    expect(currentPadMode()).toBe('hop')
  })

  it('the ride lands while in VIEW: VIEW goes on, and VIEW again is MAIN', async () => {
    vi.useFakeTimers()
    await inMain()
    board()
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    pressView()
    expect(currentPadMode()).toBe('view')
    useCyberspace.setState({ transit: null })
    await vi.advanceTimersByTimeAsync(RETRY_MS + 10)
    expect(currentPadMode()).toBe('view')
    pressView()
    expect(currentPadMode()).toBe('terrain')
  })
})

describe('placing mid-ride (it signs no chain event, so it never touches the ride)', () => {
  it('from VIEW over the ride: the session opens there, the ride stays, and its end leaves VIEW, never MAIN', async () => {
    vi.useFakeTimers()
    await inMain()
    board()
    useRideRun.setState({ progress: PROGRESS })
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    pressView()
    expect(currentPadMode()).toBe('view')
    useShards.setState({ pending: { type: 'message', text: 'hi' } as never })
    await flush()
    expect(useBuilder.getState().active).toBe(true)
    expect(rideScreenNow()).toBe('view')
    useShards.getState().cancelDeploy()
    await flush()
    await vi.advanceTimersByTimeAsync(RETRY_MS * 2)
    expect(currentPadMode()).not.toBe('terrain')
    expect(S().transit).not.toBe(null)
    expect(rideScreenOn()).toBe(true)
  })

  it('from the ride screen (the bag\'s PLACE): VIEW opens over the ride at your avatar for the session', async () => {
    vi.useFakeTimers()
    await inMain()
    board()
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect(rideScreenNow()).toBe('home')
    useShards.setState({ pending: { type: 'message', text: 'hi' } as never })
    await flush()
    expect(S().viewing()).toBe(true)
    expect(useBuilder.getState().active).toBe(true)
    expect(rideScreenNow()).toBe('view')
    useShards.getState().cancelDeploy()
    await flush()
    await vi.advanceTimersByTimeAsync(RETRY_MS * 2)
    expect(currentPadMode()).not.toBe('terrain')
    expect(S().transit).not.toBe(null)
  })
})

describe('HOP HERE mid-ride', () => {
  it('a hold in VIEW over a ride with no boarding is refused as busy: no HOP COMMITTED, no HOSAKA card', async () => {
    useRideRun.setState({ progress: PROGRESS })
    S().viewHere()
    expect(S().viewing()).toBe(true)
    useCyberspace.setState({ cursor: off(6n) })
    expect(hopRefusal()).toBe('busy')
    expect(startHopHold()).toBe(false)
    expect(useHopHold.getState().phase).toBe('refused')
    useHopHold.setState({ phase: null, refusal: null } as never)
    useRideRun.setState(IDLE_RUN)
    expect(hopRefusal()).not.toBe('busy')
  })
})

describe('landing in VIEW', () => {
  it('the view and its cursor come to where you landed, so HOP HERE offers no hop back', async () => {
    vi.useFakeTimers()
    await inMain()
    board()
    useRideRun.setState({ progress: PROGRESS })
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    pressView()
    useCyberspace.setState({ cursor: off(40n) })
    const landing = off(900n)
    // completeRide: the chain head at the stop, the boarding over.
    useRideRun.setState(IDLE_RUN)
    useCyberspace.setState({ transit: null, position: landing, cursor: { ...landing }, anchor: { ...landing } })
    await vi.advanceTimersByTimeAsync(RETRY_MS + 10)
    expect(currentPadMode()).toBe('view')
    expect(S().focus?.position).toEqual(landing)
    expect(S().cursor).toEqual(landing)
  })

  it('a CANCEL in VIEW (no landing) leaves the view where it was', async () => {
    vi.useFakeTimers()
    await inMain()
    board()
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    pressView()
    useCyberspace.setState({ cursor: off(40n) })
    endRide()
    await flush()
    expect(S().cursor).toEqual(off(40n))
  })
})

describe('CANCEL takes two presses', () => {
  it('the first lights it, the second within the window acts, and alone it goes back', async () => {
    const act = vi.fn()
    const h = mountHook(({ ms }: { ms: number }) => useTwoPress(act, ms, null, 0), { ms: 60 })
    await settle()
    expect(h.current().armed).toBe(false)
    h.current().press()
    await settle()
    expect(h.current().armed).toBe(true)
    expect(act).not.toHaveBeenCalled()
    await new Promise((r) => setTimeout(r, 120))
    await settle()
    expect(h.current().armed).toBe(false)
    h.current().press()
    await settle()
    h.current().press()
    await settle()
    expect(act).toHaveBeenCalledTimes(1)
    expect(h.current().armed).toBe(false)
    await h.unmount()
  })

  it('a double tap (a second press within SETTLE_MS of arming) never acts', async () => {
    const act = vi.fn()
    let t = 1000
    const h = mountHook(({ ms }: { ms: number }) => useTwoPress(act, ms, null, 400, () => t), { ms: 3000 })
    await settle()
    h.current().press()
    await settle()
    t += 120
    h.current().press()
    await settle()
    expect(act).not.toHaveBeenCalled()
    expect(h.current().armed).toBe(true)
    t += 500
    h.current().press()
    await settle()
    expect(act).toHaveBeenCalledTimes(1)
    await h.unmount()
  })

  it('an arm is forgotten when the action changes (EXIT? as a ride starts never becomes a one-press CANCEL)', async () => {
    const act = vi.fn()
    let t = 1000
    const h = mountHook(({ end }: { end: string }) => useTwoPress(act, 3000, end, 400, () => t), { end: 'EXIT' })
    await settle()
    h.current().press()
    await settle()
    expect(h.current().armed).toBe(true)
    await h.render({ end: 'CANCEL' })
    expect(h.current().armed).toBe(false)
    t += 1000
    h.current().press()
    await settle()
    expect(act).not.toHaveBeenCalled()
    expect(h.current().armed).toBe(true)
    await h.unmount()
  })

  it('the menu panels\' CANCEL and ABORT: two presses when asked, lit CANCEL?, one press otherwise', async () => {
    const act = vi.fn()
    let el: { props: { onClick: () => void; children: unknown; className: string } } | null = null
    const h = mountHook(({ twice }: { twice: boolean }) => { el = (TwoPressButton as unknown as (p: object) => typeof el)({ twice, act, word: 'CANCEL', className: 'secret__act' }); return el }, { twice: true })
    await settle()
    expect(el!.props.children).toBe('CANCEL')
    el!.props.onClick()
    await settle()
    expect(act).not.toHaveBeenCalled()
    expect(el!.props.children).toBe('CANCEL?')
    expect(el!.props.className).toContain('is-armed')
    await h.render({ twice: false })
    el!.props.onClick()
    expect(act).toHaveBeenCalledTimes(1)
    await h.unmount()
  })
})
