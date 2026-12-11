/**
 * welcomeDeclined.test.tsx: a first arrival's ✕ on the welcome means no tutorial (owner, 2026-12-11: "if i cancel the
 * first arrival tutorial modal, I still get hit with an annoying overlay about mining"; tutorial/decline.ts,
 * tutorial/gate.ts tutorialDeclined):
 *
 * - the ✕ pressed through the card's real onClick: the run ends kept as declined, and for that identity nothing
 *   teaches in its place, on this load, after a reload and after its first moves: no MAIN and VIEW hint (marked
 *   seen: store/modeHints.ts tourTaught), no tutorial toast (tutorial/toast.ts); the first visit's
 *   steps ("1 of 3") are terrain/__tests__/stepBoxDeclined.test.tsx;
 * - a player with a chain who opens the tutorial on purpose (RESTART) and closes its welcome has only skipped it:
 *   no lasting no, the hint and the toast as before; nor is a welcome closed before this change a no;
 * - FIND IT works as before, and a run skipped after it still gets what a skip got before;
 * - opened on purpose afterwards (the menu's RESTART TUTORIAL or RESUME TUTORIAL), it runs in full, and the no is gone.
 * The WHAT CHANGED card is gone (owner, 2026-12-11): on none of these paths does anything wait for it or open it.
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
// The panel's switch as a plain button: radix's wants a DOM form.
vi.mock('../../hud/ui/Switch', () => ({
  Switch: ({ id, checked }: { id: string; checked: boolean }) => <button id={id} aria-checked={checked} />,
  Field: ({ children }: { children: unknown }) => <div>{children as never}</div>,
}))
vi.mock('../../hooks/useEscape', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../hooks/useEscape')>()), useEscape: () => undefined }))
// Whether the key on screen was made on this page load (a first arrival): the test says.
const minted = vi.hoisted(() => ({ onLoad: true }))
vi.mock('../../store/useCyberspace', async (orig) => {
  const real = await orig<typeof import('../../store/useCyberspace')>()
  return { ...real, keyMintedOnLoad: () => (minted.onLoad ? real.useCyberspace.getState().identity.pubkey : null) }
})

import { mount, type Host, type Mounted } from '../../test/elementRoot'
import { useCyberspace } from '../../store/useCyberspace'
import { resumeStepFor, resumeTutorial, useTutorial, watchFirstArrival } from '../../store/useTutorial'
import { useTerrain } from '../../store/useTerrain'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { useDemo } from '../../store/useDemo'
import { HINTS_PREFIX, offerHints, watchModeHints } from '../../store/modeHints'
import * as modeHints from '../../store/modeHints'
import { stackedOpen } from '../../hud/modalStack'
import { PROGRESS_PREFIX, TUTORIAL_SWITCH_KEY, WELCOME_STEP, noteLanding, readProgress, takeTutorialAsk, tutorialDeclined, useTutorialSwitch, writeProgress } from '../gate'
import { TOAST_PREFIX, forgetTutorialToast, toastFits } from '../toast'
import { TUTORIAL_SCRIPT } from '../script'
import { TutorialCoach } from '../../hud/TutorialCoach'
import { TutorialPanel } from '../../hud/TutorialPanel'

const pubkey = (): string => useCyberspace.getState().identity.pubkey
const T = () => useTutorial.getState()
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0))
const stepId = (): string | null => (T().active ? T().script.steps[T().index]?.id ?? null : null)

let card: Mounted | null = null

/** The welcome's ✕, as a tap presses it. */
async function closeWelcome(): Promise<void> {
  const x = card!.all().find((h: Host) => h.type === 'button' && h.props['aria-label'] === 'Close the tutorial')
  if (!x) throw new Error('no ✕ on the welcome')
  ;(x.props.onClick as () => void)()
  await flush()
}

/**
 * FIND IT, as a tap presses it: its own onClick, the card put away first (the box step after it points at COMMIT,
 * which this DOM-less renderer has no page for).
 */
async function findIt(): Promise<void> {
  const go = card!.buttons('FIND IT')[0]
  if (!go) throw new Error('no FIND IT on the welcome')
  await card!.unmount()
  card = null
  ;(go.props.onClick as () => void)()
  await flush()
}

/** A first arrival: the tutorial starts by itself on the bare address, the welcome up. */
async function arrive(): Promise<void> {
  noteLanding('/')
  const stop = watchFirstArrival()
  await flush(); await flush()
  stop()
  card = await mount(<TutorialCoach />)
}

/** What teaches on screen for the identity now, outside a run: the VIEW hint in the line over the hotbar, and the tutorial toast. */
function nags(): { hint: string | null; toast: boolean } {
  useTerrain.setState({ active: true, message: null })
  offerHints()
  const hint = useTerrain.getState().message
  useTerrain.setState({ active: false, message: null })
  return { hint, toast: toastFits(pubkey()) }
}

/** A reload: the run in memory gone, the stores read again from what was kept (the progress stays). */
async function reload(): Promise<void> {
  if (T().active) T().pause()
  useTutorial.setState({ active: false, index: 0 })
  forgetTutorialToast()
  noteLanding('/')
  const stop = watchFirstArrival()
  await flush(); await flush()
  stop()
}

/** A player with a chain of their own, found on the relays: not a first arrival. */
function withChain(): void {
  minted.onLoad = false
  useCyberspace.setState({ events: [{ id: 'e'.repeat(64) } as never], selfCheck: { pubkey: pubkey(), status: 'found' } })
}

let n = 0
beforeEach(() => {
  n++
  minted.onLoad = true
  useCyberspace.setState({ identity: { pubkey: n.toString(16).padStart(64, 'a'), npub: '' }, events: [], signerKind: 'local', transit: null })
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
  if (T().active) T().pause()
  if (useDemo.getState().active) useDemo.getState().exit()
})

describe('a first arrival closes the welcome with its ✕', () => {
  it('the welcome is the first thing a first arrival sees', () => {
    expect(TUTORIAL_SCRIPT.steps[0].id).toBe(WELCOME_STEP)
    expect(TUTORIAL_SCRIPT.steps[0].modal).toBe(true)
  })

  it('ends the run, kept as a no for that identity; its hints marked seen', async () => {
    await arrive()
    expect(stepId()).toBe('welcome')
    expect(tutorialDeclined(pubkey())).toBe(false)
    await closeWelcome()
    expect(T().active).toBe(false)
    expect(readProgress(pubkey())).toEqual({ step: 'welcome', ended: 'skipped', declined: true })
    expect(tutorialDeclined(pubkey())).toBe(true)
    expect(JSON.parse(localStorage.getItem(HINTS_PREFIX + pubkey()) ?? '[]')).toEqual(['view', 'hop'])
  })

  it('nothing teaches in its place: no VIEW hint, no toast; after a reload and a first move too', async () => {
    await arrive()
    await closeWelcome()
    expect(nags()).toEqual({ hint: null, toast: false })
    await reload()
    expect(T().active).toBe(false)
    expect(nags()).toEqual({ hint: null, toast: false })
    // A chain of its own since (it moved): still nothing.
    useCyberspace.setState({ events: [{ id: 'e'.repeat(64) } as never] })
    expect(nags()).toEqual({ hint: null, toast: false })
  })

  it('with no chain, the hint waits even had the seen mark not been kept', async () => {
    await arrive()
    await closeWelcome()
    localStorage.removeItem(HINTS_PREFIX + pubkey())
    expect(nags()).toEqual({ hint: null, toast: false })
  })

  it('another identity on the device keeps its own: a returning one still gets what it got', async () => {
    await arrive()
    await closeWelcome()
    const other = 'b'.repeat(64)
    writeProgress(other, { step: 'box', ended: 'skipped' })
    useCyberspace.setState({ identity: { pubkey: other, npub: '' }, selfCheck: { pubkey: other, status: 'found' } })
    expect(tutorialDeclined(other)).toBe(false)
    expect(nags()).toEqual({ hint: 'TAB · VIEW', toast: true })
  })
})

describe('a player with a chain closes a welcome they opened on purpose', () => {
  it('RESTART, then the ✕: a skip, no lasting no; the hint and the toast as before', async () => {
    withChain()
    card = await mount(<TutorialCoach />)
    T().start({ restart: true })
    await flush()
    expect(stepId()).toBe('welcome')
    await closeWelcome()
    expect(T().active).toBe(false)
    expect(readProgress(pubkey())).toMatchObject({ step: 'welcome', ended: 'skipped' })
    expect(readProgress(pubkey())?.declined).toBeUndefined()
    expect(tutorialDeclined(pubkey())).toBe(false)
    expect(localStorage.getItem(HINTS_PREFIX + pubkey())).toBeNull()
    expect(nags()).toEqual({ hint: 'TAB · VIEW', toast: true })
  })

  it('a welcome closed before this change (skipped on the welcome, no mark): the hint for a player with a chain, as before', () => {
    withChain()
    writeProgress(pubkey(), { step: 'welcome', ended: 'skipped' })
    expect(tutorialDeclined(pubkey())).toBe(false)
    expect(nags()).toEqual({ hint: 'TAB · VIEW', toast: true })
  })
})

describe('FIND IT, as before', () => {
  it('goes on to the box, nothing kept as a no', async () => {
    await arrive()
    await findIt()
    expect(T().active).toBe(true)
    expect(stepId()).toBe('box')
    expect(tutorialDeclined(pubkey())).toBe(false)
    expect(readProgress(pubkey())?.ended).toBeUndefined()
  })

  it('a run skipped after it gets what a skip got before: the hint and the toast', async () => {
    await arrive()
    await findIt()
    T().end('skipped')
    expect(readProgress(pubkey())).toEqual({ step: 'box', ended: 'skipped' })
    expect(tutorialDeclined(pubkey())).toBe(false)
    expect(nags()).toEqual({ hint: 'TAB · VIEW', toast: true })
  })

  it('finished: the hint as before, no toast', () => {
    writeProgress(pubkey(), { step: 'choice', ended: 'finished' })
    expect(tutorialDeclined(pubkey())).toBe(false)
    expect(nags()).toEqual({ hint: 'TAB · VIEW', toast: false })
  })
})

describe('opened again on purpose after a no', () => {
  it('RESTART TUTORIAL in the menu: the welcome, then the whole run; the no is gone', async () => {
    await arrive()
    await closeWelcome()
    await card!.unmount()
    const panel = await mount(<TutorialPanel />)
    expect(panel.buttons('RESUME TUTORIAL')).toHaveLength(1)
    await panel.press('RESTART TUTORIAL')
    await panel.unmount()
    expect(stepId()).toBe('welcome')
    expect(tutorialDeclined(pubkey())).toBe(false)
    card = await mount(<TutorialCoach />)
    await findIt()
    expect(stepId()).toBe('box')
    expect(tutorialDeclined(pubkey())).toBe(false)
  })

  it('RESUME TUTORIAL in the menu: back on the welcome, the whole run after it', async () => {
    await arrive()
    await closeWelcome()
    expect(resumeStepFor(pubkey())).toBe('welcome')
    expect(resumeTutorial()).toBe(true)
    expect(stepId()).toBe('welcome')
    expect(tutorialDeclined(pubkey())).toBe(false)
    await findIt()
    expect(stepId()).toBe('box')
  })

  it('a second ✕ on the welcome so opened, still without a chain, is a no again', async () => {
    await arrive()
    await closeWelcome()
    T().start({ restart: true })
    expect(tutorialDeclined(pubkey())).toBe(false)
    await closeWelcome()
    expect(tutorialDeclined(pubkey())).toBe(true)
  })
})

describe('WHAT CHANGED never comes, on any arrival', () => {
  /** The hints' watcher run past its wait, as App runs it: what is open afterwards. */
  async function watched(): Promise<{ stacked: number; hint: string | null }> {
    vi.useFakeTimers()
    useTerrain.setState({ active: true, message: null })
    const stop = watchModeHints(10)
    try {
      vi.advanceTimersByTime(50)
      return { stacked: stackedOpen(), hint: useTerrain.getState().message }
    } finally {
      stop()
      vi.useRealTimers()
      useTerrain.setState({ active: false, message: null })
    }
  }

  it('the hints module has no card to open', () => {
    for (const name of ['useWhatChanged', 'changedCardDue', 'watchWhatChanged', 'CHANGED_ROWS']) expect(Object.keys(modeHints)).not.toContain(name)
  })

  it('a new player, mid-welcome: only the welcome, nothing stacked over or after it', async () => {
    await arrive()
    expect(stepId()).toBe('welcome')
    const before = stackedOpen()
    await card!.unmount()
    card = null
    const after = await watched()
    expect(after.hint).toBeNull()
    expect(after.stacked).toBeLessThanOrEqual(before)
  })

  it('a first arrival who closed the welcome: nothing at all', async () => {
    await arrive()
    await closeWelcome()
    await card!.unmount()
    card = null
    expect(await watched()).toEqual({ stacked: 0, hint: null })
  })

  it('a returning player with a chain: the VIEW hint on its own, no card before it', async () => {
    withChain()
    writeProgress(pubkey(), { step: 'choice', ended: 'finished' })
    expect(await watched()).toEqual({ stacked: 0, hint: 'TAB · VIEW' })
  })
})
