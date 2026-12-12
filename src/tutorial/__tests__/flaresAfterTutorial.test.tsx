/**
 * flaresAfterTutorial.test.tsx: beacon flares stay hidden while the first-arrival tutorial runs, and every way it
 * ends shows them at once (owner, 2026-12-12: "make sure that ending the tutorial early doesn't bug out and keep
 * them hidden"). One hide check (store/useTutorial.ts useTutorialHidesFlares, read by the scene's plumes and App's
 * TargetsHere; the FLARE chip's row is swapped for the tutorial's on the same flag): it must clear, and draw again,
 * on FINISH, SKIP TUTORIAL, the welcome's ✕ (a first arrival's no, and a RESTART's skip), LATER on the tutorial toast
 * afterwards, a pause for the tour, Cyberspace TV or another identity, and a reload, whatever the run left. A flare lit
 * while the run was going shows as well: its plume near, its marker, burning for the chip.
 * No network.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
  ;(globalThis as { document?: unknown }).document ??= { addEventListener: () => undefined, removeEventListener: () => undefined, body: { nodeType: 1 } }
})

vi.mock('../../lib/relay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/relay')>()),
  onAuthChange: () => () => {},
  signInFailed: () => false,
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
// The welcome renders through a portal into document.body; here, the element itself.
vi.mock('react-dom', async (importOriginal) => ({ ...(await importOriginal<typeof import('react-dom')>()), createPortal: (el: unknown) => el }))
vi.mock('../../hooks/useCover', () => ({ useCover: () => () => undefined }))
vi.mock('../../hooks/useEscape', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../hooks/useEscape')>()), useEscape: () => undefined }))
// Whether the key on screen was made on this page load (a first arrival): the test says.
const minted = vi.hoisted(() => ({ onLoad: true }))
vi.mock('../../store/useCyberspace', async (orig) => {
  const real = await orig<typeof import('../../store/useCyberspace')>()
  return { ...real, keyMintedOnLoad: () => (minted.onLoad ? real.useCyberspace.getState().identity.pubkey : null) }
})

import { mount, type Host, type Mounted } from '../../test/elementRoot'
import { mountHook } from '../../test/hookRoot'
import { useCyberspace } from '../../store/useCyberspace'
import { useTutorial, useTutorialHidesFlares, watchFirstArrival } from '../../store/useTutorial'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { useDemo } from '../../store/useDemo'
import { useTv } from '../../store/useTv'
import { PROGRESS_PREFIX, TUTORIAL_SWITCH_KEY, WELCOME_STEP, noteLanding, takeTutorialAsk, useTutorialSwitch } from '../gate'
import { TOAST_PREFIX, dismissTutorialToast, forgetTutorialToast } from '../toast'
import { TUTORIAL_SCRIPT } from '../script'
import { TutorialCoach } from '../../hud/TutorialCoach'
import { resetFlaresForTest, shownNow, useFlares } from '../../store/useFlares'
import { plumesFrom } from '../../scene/Flares'
import { useTargets } from '../../hooks/useTargets'
import { withoutFlares } from '../../lib/targets'
import { FLARE_LIFE_S, burning, type Flare } from '../../lib/flare/flareEvent'

const pubkey = (): string => useCyberspace.getState().identity.pubkey
const T = () => useTutorial.getState()
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0))
const LIGHTER = 'b'.repeat(64)

let card: Mounted | null = null
let watching: (() => void) | null = null
let hides: ReturnType<typeof mountHook<object, boolean>> | null = null
let marks: ReturnType<typeof mountHook<object, ReturnType<typeof useTargets>>> | null = null

/** A first arrival: the tutorial starts by itself on the bare address, the welcome up, the arrival watch kept going. */
async function arrive(): Promise<void> {
  noteLanding('/')
  watching = watchFirstArrival()
  await flush(); await flush()
  card = await mount(<TutorialCoach />)
}

/** The welcome's ✕, as a tap presses it. */
async function closeWelcome(): Promise<void> {
  const x = card!.all().find((h: Host) => h.type === 'button' && h.props['aria-label'] === 'Close the tutorial')
  if (!x) throw new Error('no ✕ on the welcome')
  ;(x.props.onClick as () => void)()
  await flush()
}

/** On to the step after the welcome, mid-run: the card put away first (the steps after it want a page, which this DOM-less renderer has not). */
async function pastWelcome(): Promise<void> {
  await card?.unmount()
  card = null
  T().goTo(TUTORIAL_SCRIPT.steps[1].id)
  await flush()
  expect(T().active).toBe(true)
  expect(onScreen()).toEqual(NONE)
}

/** Another identity lights a flare 40 gibsons from where this one stands, while the run is going. */
function lightNearby(): void {
  const cs = useCyberspace.getState()
  const now = Math.floor(Date.now() / 1000)
  const f: Flare = { id: 'f'.repeat(64), pubkey: LIGHTER, at: { ...cs.anchor, z: cs.anchor.z + 40n }, plane: cs.anchorPlane, block: 42, chainId: 'c'.repeat(64), createdAt: now - 5, expiresAt: now - 5 + FLARE_LIFE_S }
  useFlares.setState({ live: [f] })
}

/** The hide check and the markers, mounted once before the run ends: what they draw is read live, never remounted. */
async function watchScreen(): Promise<void> {
  hides = mountHook(() => useTutorialHidesFlares(), {})
  marks = mountHook(() => useTargets(), {})
  await flush()
}

/** What the screen shows of the flare lit nearby: its plume, its marker (as App's TargetsHere passes it), its chip. */
function onScreen(): { hidden: boolean; plume: boolean; marker: boolean; chip: boolean } {
  const hidden = hides!.current()
  const cs = useCyberspace.getState()
  const plumes = hidden ? [] : plumesFrom(shownNow(), cs.anchor, cs.anchorPlane)
  const targets = hidden ? withoutFlares(marks!.current()) : marks!.current()
  const now = Math.floor(Date.now() / 1000)
  return {
    hidden,
    plume: plumes.some((p) => p.pubkey === LIGHTER),
    marker: targets.some((t) => t.flare?.pubkey === LIGHTER),
    // FlareChip draws what burns from someone else; its row is the tutorial's own while a run is going.
    chip: !T().active && useFlares.getState().live.some((f) => f.pubkey === LIGHTER && f.pubkey !== pubkey() && burning(f, now)),
  }
}
const ALL = { hidden: false, plume: true, marker: true, chip: true }
const NONE = { hidden: true, plume: false, marker: false, chip: false }

/** A first arrival with the flare lit mid-run, all of it hidden, the screen watched. */
async function arriveAndLight(): Promise<void> {
  await arrive()
  expect(T().active).toBe(true)
  lightNearby()
  await watchScreen()
  expect(onScreen()).toEqual(NONE)
}

/** A reload: the run in memory gone, the stores read again from what was kept (the progress stays). */
async function reload(): Promise<void> {
  if (T().active) T().pause()
  watching?.()
  useTutorial.setState({ active: false, index: 0 })
  forgetTutorialToast()
  minted.onLoad = false
  noteLanding('/')
  watching = watchFirstArrival()
  await flush(); await flush()
}

let n = 0
beforeEach(() => {
  n++
  minted.onLoad = true
  resetFlaresForTest()
  useCyberspace.setState({ identity: { pubkey: n.toString(16).padStart(64, 'a'), npub: '' }, events: [], signerKind: 'local', transit: null, spectate: null, focus: null, targets: {} })
  useCyberspace.setState({ selfCheck: { pubkey: pubkey(), status: 'none' } })
  takeTutorialAsk()
  localStorage.removeItem(TUTORIAL_SWITCH_KEY)
  useTutorialSwitch.setState({ value: null })
  localStorage.removeItem(PROGRESS_PREFIX + pubkey())
  localStorage.removeItem(TOAST_PREFIX + pubkey())
  useTutorial.setState({ script: TUTORIAL_SCRIPT })
  useNewcomer.setState({ record: { seen: [] } })
})
afterEach(async () => {
  await card?.unmount()
  card = null
  await hides?.unmount()
  await marks?.unmount()
  hides = null
  marks = null
  watching?.()
  watching = null
  if (T().active) T().pause()
  if (useDemo.getState().active) useDemo.getState().exit()
  if (useTv.getState().on) useTv.setState({ on: false })
  resetFlaresForTest()
})

describe('flares while the first-arrival tutorial runs', () => {
  it('are hidden: no plume, no marker, no chip, for a flare lit before or during the run', async () => {
    lightNearby()
    await arrive()
    await watchScreen()
    expect(T().script.steps[T().index]?.id).toBe(WELCOME_STEP)
    expect(onScreen()).toEqual(NONE)
  })
})

describe('every way the tutorial ends shows them at once', () => {
  it('FINISH', async () => {
    await arriveAndLight()
    T().end('finished')
    await flush()
    expect(onScreen()).toEqual(ALL)
  })

  it('SKIP TUTORIAL (the card\'s ✕ on a step past the welcome)', async () => {
    await arriveAndLight()
    await pastWelcome()
    T().end('skipped')
    await flush()
    expect(onScreen()).toEqual(ALL)
  })

  it('the welcome\'s ✕ on a first arrival (a no to the tutorial)', async () => {
    await arriveAndLight()
    await closeWelcome()
    expect(T().active).toBe(false)
    expect(onScreen()).toEqual(ALL)
  })

  it('the welcome\'s ✕ on a run opened again (a skip), then LATER on the tutorial toast', async () => {
    await arriveAndLight()
    await pastWelcome()
    T().end('skipped')
    T().start({ restart: true })
    card = await mount(<TutorialCoach />)
    if (T().active) {
      expect(onScreen()).toEqual(NONE)
      await closeWelcome()
    }
    expect(onScreen()).toEqual(ALL)
    dismissTutorialToast()
    await flush()
    expect(onScreen()).toEqual(ALL)
  })

  it('a pause for the /demo tour, mid-step', async () => {
    await arriveAndLight()
    await pastWelcome()
    useDemo.setState({ active: true })
    await flush()
    expect(T().active).toBe(false)
    expect(onScreen()).toEqual(ALL)
  })

  it('a pause for Cyberspace TV, mid-step', async () => {
    await arriveAndLight()
    await pastWelcome()
    useTv.setState({ on: true })
    await flush()
    expect(T().active).toBe(false)
    expect(onScreen()).toEqual(ALL)
  })

  it('another identity on screen', async () => {
    await arriveAndLight()
    // Someone signs in who has a chain of their own (a brand-new key would get a first arrival of its own, hidden again).
    minted.onLoad = false
    useCyberspace.setState({ identity: { pubkey: 'd'.repeat(64), npub: '' }, events: [{ id: 'e'.repeat(64) } as never], selfCheck: { pubkey: 'd'.repeat(64), status: 'found' } })
    await flush()
    await flush()
    expect(T().active).toBe(false)
    expect(onScreen()).toEqual(ALL)
  })

  it('a reload after the welcome\'s ✕: no run comes back, the flare shows', async () => {
    await arriveAndLight()
    await closeWelcome()
    await reload()
    expect(T().active).toBe(false)
    expect(onScreen()).toEqual(ALL)
  })

  it('a reload mid-step: the run picks up hidden as before, and its end shows them at once', async () => {
    await arriveAndLight()
    await pastWelcome()
    await reload()
    expect(T().active).toBe(true)
    expect(onScreen()).toEqual(NONE)
    T().end('skipped')
    await flush()
    expect(onScreen()).toEqual(ALL)
  })
})
