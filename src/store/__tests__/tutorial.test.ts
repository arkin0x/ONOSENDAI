/**
 * tutorial.test.ts - the first-arrival tutorial's switch and engine
 * (first-arrival tutorial design, 2026-11-10, T1 and T3):
 *
 * - on by default (2026-11-13); ?tutorial=1 / =0 and Settings set this device's switch;
 * - shown only to a brand-new identity on the bare address, after its relay
 *   check has an answer;
 * - progress kept per player pubkey: a reload resumes, an ended run stays
 *   ended, RESTART begins again;
 * - no start touches the publishing switch: a first arrival starts LIVE (2026-11-14; its run's
 *   events are tagged no-broadcast, noBroadcastTag.test.ts), a resume or RESTART as it was;
 * - a step's own wait counts, and the next step comes up by itself.
 */
import '../../test/quietClock'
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
})

// Whether the key on screen was made on this page load: the test says (by default not, so the relay check decides).
const minted = vi.hoisted(() => ({ onLoad: false }))
vi.mock('../useCyberspace', async (orig) => {
  const real = await orig<typeof import('../useCyberspace')>()
  return { ...real, keyMintedOnLoad: () => (minted.onLoad ? real.useCyberspace.getState().identity.pubkey : null) }
})

import { MINTED_KEY, useCyberspace } from '../useCyberspace'
import { ADVANCE_MS, CHOICE_FAILED_MESSAGE, choiceOffered, isNewArrival, onTutorialLifecycle, registerTutorialChoice, registerTutorialEffect, registerTutorialWatcher, resumeStepFor, resumeTutorial, runTutorialEffect, tutorialButtonsBlocked, useTutorial, watchFirstArrival } from '../useTutorial'
import { useDemo } from '../useDemo'
import { PROGRESS_PREFIX, TUTORIAL_SWITCH_KEY, applyTutorialFlag, applyTutorialRoute, isTutorialPath, noteLanding, readProgress, setTutorialSwitch, takeTutorialAsk, tutorialAsked, tutorialEnabled, tutorialOn, tutorialSwitch, useTutorialSwitch, writeProgress } from '../../tutorial/gate'
import { spawnPlace } from '../useDemo'
import { readFileSync } from 'node:fs'
import { useTv } from '../useTv'
import { TUTORIAL_SCRIPT } from '../../tutorial/script'
import { CONTROLS, PAD_ARROWS } from '../../tutorial/controls'
import type { TutorialScript } from '../../tutorial/types'

const pubkey = (): string => useCyberspace.getState().identity.pubkey
const g = globalThis as { window?: unknown }
let hadWindow: unknown

/** The address the page landed on (main.tsx notes it before the first render). */
function atAddress(pathname: string): void {
  g.window = { location: { pathname, search: '', hash: '' }, history: { state: null, replaceState: () => {} } }
  noteLanding(pathname)
}
/** The switch on, as ?tutorial=1 leaves it. */
const switchOn = (): void => setTutorialSwitch(true)
/** The decision waits for the saved chain's read (savedChainLoaded): let it land. */
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  hadWindow = g.window
  takeTutorialAsk()
  atAddress('/')
  minted.onLoad = false
  if (useTutorial.getState().active) useTutorial.getState().pause()
  useTutorial.setState({ script: TUTORIAL_SCRIPT })
  localStorage.removeItem(TUTORIAL_SWITCH_KEY)
  useTutorialSwitch.setState({ value: null })
  localStorage.removeItem(PROGRESS_PREFIX + pubkey())
  // A key this app made on this device, with no chain, and the relays found none.
  localStorage.setItem(MINTED_KEY, pubkey())
  useCyberspace.setState({ events: [], signerKind: 'local', selfCheck: { pubkey: pubkey(), status: 'none' } })
})
afterEach(() => {
  if (useTutorial.getState().active) useTutorial.getState().pause()
  if (useDemo.getState().active) useDemo.getState().exit()
  g.window = hadWindow
  vi.useRealTimers()
})

describe('the device switch (on by default since 2026-11-13)', () => {
  it('is on until set, with nothing stored', () => {
    expect(tutorialSwitch()).toBe(null)
    expect(tutorialEnabled()).toBe(true)
  })

  it('?tutorial=1 turns it on and ?tutorial=0 off, and the flag leaves the address', () => {
    const replaced: string[] = []
    const history = { state: null, replaceState: (_s: unknown, _t: string, url?: string | URL | null) => { replaced.push(String(url)) } }
    expect(applyTutorialFlag({ pathname: '/', search: '?tutorial=1&x=2', hash: '#h' }, history)).toBe(true)
    expect(tutorialEnabled()).toBe(true)
    expect(replaced.pop()).toBe('/?x=2#h')
    expect(applyTutorialFlag({ pathname: '/', search: '?tutorial=0', hash: '' }, history)).toBe(false)
    expect(tutorialSwitch()).toBe(false)
    expect(replaced.pop()).toBe('/')
    // No flag: nothing set, the address left alone.
    expect(applyTutorialFlag({ pathname: '/', search: '?x=1', hash: '' }, history)).toBe(null)
    // A value that is neither on nor off: nothing changes, and it stays on the address.
    expect(applyTutorialFlag({ pathname: '/', search: '?tutorial=yes', hash: '' }, history)).toBe(null)
    expect(tutorialSwitch()).toBe(false)
    expect(replaced).toEqual([])
    // The row reads the same switch at once.
    expect(useTutorialSwitch.getState().value).toBe(false)
  })
})

describe('first arrival', () => {
  it('starts at the welcome for a brand-new identity with no switch set: on by default (owner, 2026-11-13)', async () => {
    expect(isNewArrival()).toBe(true)
    const stop = watchFirstArrival()
    await flush()
    const t = useTutorial.getState()
    expect(t.active).toBe(true)
    expect(t.script.steps[t.index].id).toBe('welcome')
    stop()
  })

  it('starts nothing with the switch off, even for a brand-new identity', async () => {
    setTutorialSwitch(false)
    expect(isNewArrival()).toBe(true)
    const stop = watchFirstArrival()
    await flush()
    expect(useTutorial.getState().active).toBe(false)
    stop()
  })

  it('starts at the welcome for a brand-new identity on the bare address', async () => {
    switchOn()
    const stop = watchFirstArrival()
    await flush()
    const t = useTutorial.getState()
    expect(t.active).toBe(true)
    expect(t.script.steps[t.index].id).toBe('welcome')
    expect(readProgress(pubkey())).toEqual({ step: 'welcome' })
    stop()
  })

  it('a key made on this page load is new at once, whatever the relays have yet to say', async () => {
    switchOn()
    minted.onLoad = true
    useCyberspace.setState({ selfCheck: { pubkey: pubkey(), status: 'checking' } })
    const stop = watchFirstArrival()
    await flush()
    expect(useTutorial.getState().active).toBe(true)
    stop()
  })

  it('waits for the relay check before judging a key made on an earlier load, and through an answer that could not say', async () => {
    switchOn()
    useCyberspace.setState({ selfCheck: { pubkey: pubkey(), status: 'checking' } })
    const stop = watchFirstArrival()
    await flush()
    expect(useTutorial.getState().active).toBe(false)
    // Offline: the self-sync asks again later, and the tutorial waits for it.
    useCyberspace.setState({ selfCheck: { pubkey: pubkey(), status: 'unknown', cause: { kind: 'offline' } } })
    await flush()
    expect(useTutorial.getState().active).toBe(false)
    useCyberspace.setState({ selfCheck: { pubkey: pubkey(), status: 'none' } })
    await flush()
    expect(useTutorial.getState().active).toBe(true)
    stop()
  })

  it('the tour or TV puts the card away, and it is back on its step as either ends, folded if it was', async () => {
    const stop = watchFirstArrival()
    await flush()
    const t = () => useTutorial.getState()
    const at = () => t().script.steps[t().index].id
    for (const [on, off, folded] of [
      [() => useDemo.setState({ active: true }), () => useDemo.setState({ active: false }), false],
      [() => useTv.setState({ on: true }), () => useTv.setState({ on: false }), true],
    ] as const) {
      t().goTo('inventory')
      t().setMinimized(folded)
      on()
      expect(t().active).toBe(false)
      await flush()
      expect(t().active).toBe(false)
      off()
      await flush()
      expect({ active: t().active, at: at(), folded: t().minimized }).toEqual({ active: true, at: 'inventory', folded })
      t().setMinimized(false)
    }
    // Ended by hand: nothing left to bring back.
    t().end('skipped')
    useTv.setState({ on: true })
    useTv.setState({ on: false })
    await flush()
    expect(t().active).toBe(false)
    stop()
  })

  it('a card put away for TV is not brought back for somebody else', async () => {
    const stop = watchFirstArrival()
    await flush()
    const me = useCyberspace.getState().identity
    useTv.setState({ on: true })
    useCyberspace.setState({ identity: { pubkey: '7'.repeat(64), npub: '' }, signerKind: 'nip07' })
    useTv.setState({ on: false })
    await flush()
    expect(useTutorial.getState().active).toBe(false)
    useCyberspace.setState({ identity: me, signerKind: 'local' })
    stop()
  })

  it('is not for an identity with a chain, an imported key, another address, or under the tour or TV', async () => {
    switchOn()
    useCyberspace.setState({ selfCheck: { pubkey: pubkey(), status: 'found' } })
    // The relays found a chain the device has not loaded yet: not new.
    expect(isNewArrival()).toBe(false)
    useCyberspace.setState({ selfCheck: { pubkey: pubkey(), status: 'none' }, signerKind: 'nip07' })
    expect(isNewArrival()).toBe(false)
    useCyberspace.setState({ signerKind: 'local' })
    atAddress('/demo')
    let stop = watchFirstArrival()
    await flush()
    expect(useTutorial.getState().active).toBe(false)
    stop()
    atAddress('/workshop')
    stop = watchFirstArrival()
    await flush()
    expect(useTutorial.getState().active).toBe(false)
    stop()
    // Landed on a /C/ link whose view put / on the address since: still not a first arrival.
    atAddress('/C/abc')
    ;(g.window as { location: { pathname: string } }).location.pathname = '/'
    stop = watchFirstArrival()
    await flush()
    expect(useTutorial.getState().active).toBe(false)
    stop()
    atAddress('/')
    useDemo.getState().start()
    stop = watchFirstArrival()
    await flush()
    expect(useTutorial.getState().active).toBe(false)
    stop()
    useDemo.getState().exit()
    useTv.setState({ on: true })
    useTutorial.getState().start()
    expect(useTutorial.getState().active).toBe(false)
    useTv.setState({ on: false })
  })

  it('resumes a run left unfinished at its step, and never one that ended', async () => {
    switchOn()
    const script: TutorialScript = { steps: [{ id: 'a', title: 'A', caption: 'a' }, { id: 'b', title: 'B', caption: 'b' }] }
    useTutorial.setState({ script })
    writeProgress(pubkey(), { step: 'b' })
    // A chain since then (they moved): resumed anyway, it is theirs.
    useCyberspace.setState({ selfCheck: { pubkey: pubkey(), status: 'found' } })
    let stop = watchFirstArrival()
    await flush()
    expect(useTutorial.getState().active).toBe(true)
    expect(useTutorial.getState().index).toBe(1)
    stop()
    useTutorial.getState().end('skipped')
    expect(readProgress(pubkey())).toEqual({ step: 'b', ended: 'skipped' })
    stop = watchFirstArrival()
    await flush()
    expect(useTutorial.getState().active).toBe(false)
    stop()
  })

  it('reads stored progress that is corrupt as none, and a step no longer in the script as the first', async () => {
    localStorage.setItem(PROGRESS_PREFIX + pubkey(), '{not json')
    expect(readProgress(pubkey())).toBe(null)
    localStorage.setItem(PROGRESS_PREFIX + pubkey(), JSON.stringify({ step: 7 }))
    expect(readProgress(pubkey())).toBe(null)
    localStorage.setItem(PROGRESS_PREFIX + pubkey(), JSON.stringify({ step: 'welcome', ended: 'maybe' }))
    expect(readProgress(pubkey())).toBe(null)
    switchOn()
    writeProgress(pubkey(), { step: 'a-step-since-removed' })
    const stop = watchFirstArrival()
    await flush()
    expect(useTutorial.getState().active).toBe(true)
    expect(useTutorial.getState().index).toBe(0)
    stop()
  })

  it('picks a run saved on a retired step up where it now would: the moon blossom\'s at ITEMS, the old SURVEY AND BUILD route\'s at the choices', async () => {
    const at = (): string | undefined => useTutorial.getState().script.steps[useTutorial.getState().index]?.id
    for (const [old, now] of [['to-plot', 'inventory'], ['plant', 'inventory'], ['bud', 'inventory'], ['terrain-open', 'choice'], ['terrain-pick', 'choice'], ['terrain-done', 'choice']]) {
      writeProgress(pubkey(), { step: old })
      useTutorial.getState().start({ at: old })
      expect(at(), old).toBe(now)
      useTutorial.getState().pause()
    }
  })
})

describe('the script', () => {
  it('has unique ids, starts at the welcome, and no modal step waits or gates', () => {
    const ids = TUTORIAL_SCRIPT.steps.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids[0]).toBe('welcome')
    for (const s of TUTORIAL_SCRIPT.steps) if (s.modal) { expect(s.wait, s.id).toBeUndefined(); expect(s.gate, s.id).toBeUndefined() }
  })

  it('glows HOP HERE alone, in VIEW, on every hop step (items 5 and 14; HOP HERE since 2026-12-22)', () => {
    for (const id of ['box', 'to-chunk', 'back-to-course']) {
      const step = TUTORIAL_SCRIPT.steps.find((s) => s.id === id)!
      expect(step.scene?.highlight, id).toBe(CONTROLS.hop.at)
      expect(step.home, id).toBe('view')
    }
    // The course step points at NUDGE, then its arrows: the player moves the
    // cursor onto the target themselves, never aimed for them; HOP HERE glows once the cursor is on it (tutorial/__tests__/director.test.ts; owner, 2026-11-13).
    const course = TUTORIAL_SCRIPT.steps.find((s) => s.id === 'to-course')!
    expect(course.home).toBe('view')
    expect(course.scene?.highlight).toBe(CONTROLS.nudge.at)
    expect(course.aim).toBeUndefined()
    expect(course.wait).toBe('at-target')
    for (const cell of ['away', 'up', 'toward', 'left', 'right', 'down']) expect(PAD_ARROWS.split(', ')).toContain(`.touchpad--nudge .touchpad__key--${cell}`)
    expect(course.caption).toMatch(/NUDGE[\s\S]*target/)
    expect(course.hint).toMatch(/arrows[\s\S]*HOP HERE/)
    // Every step that says to hold HOP HERE glows it (owner, 2026-11-13: the old planting step's did not);
    // the course step glows it once the cursor is on the target (above).
    for (const s of TUTORIAL_SCRIPT.steps) {
      if (s.id === 'to-course') continue
      if ([s.caption, s.hint].some((t) => t && /hold HOP HERE/i.test(t))) expect(s.scene?.highlight, s.id).toBe(CONTROLS.hop.at)
    }
  })

  it('has no SKIP on the first step: the box step is gated (item 17)', () => {
    expect(TUTORIAL_SCRIPT.steps.find((s) => s.id === 'box')?.gate).toBe(true)
  })

  it('teaches the real build flow, one press at a time, with no HOLD button (item 11b; owner, 2026-11-23 and 2026-12-08: from the hotbar)', async () => {
    const { BUILD_STAGE_IDS, buildPointer } = await import('../../tutorial/buildRoute')
    const said = (touch: boolean): string => BUILD_STAGE_IDS.map((st) => buildPointer(st, 'Trampoline', 1, touch).note).join(' ')
    for (const touch of [true, false]) {
      expect(said(touch)).not.toMatch(/HOLD|\u2014|OTHER LOOT|MOVE TO WORKSHOP/)
      expect(said(touch)).toMatch(/Your Trampoline is in (your hotbar|slot 2)\./)
    }
    expect(said(true)).toMatch(/tap PLACE\./)
    expect(said(false)).toMatch(/press E \(or right click\)/)
  })

  it('has no em dash in any line the player reads', () => {
    for (const s of TUTORIAL_SCRIPT.steps) for (const t of [s.title, s.caption, s.captionDone, s.explain, s.hint, s.go]) if (t) expect(t, s.id).not.toMatch(/\u2014/)
  })

  it('keeps only the chips a step teaches with, and no others (feedback item 3)', () => {
    const keep = (id: string): string[] => TUTORIAL_SCRIPT.steps.find((s) => s.id === id)?.keepChips ?? []
    // Spectating a friend needs the chain chip.
    expect(keep('friend')).toEqual(['chain'])
    // The NEARBY chip is never up in the tutorial (owner item #53, 2026-12-10: "in tutorial, the found nearby chip
    // looks out of place. should be hidden"), not even on the chest cards; no line sends the player to it.
    for (const s of TUTORIAL_SCRIPT.steps) {
      expect(s.keepChips ?? [], s.id).not.toContain('nearby')
      for (const t of [s.caption, s.captionDone, s.hint, s.explain]) if (t) expect(t, s.id).not.toMatch(/NEARBY/)
    }
    // The welcome, the box and the course teach with none.
    expect(keep('welcome')).toEqual([])
    expect(keep('box')).toEqual([])
    expect(keep('to-course')).toEqual([])
  })
})

describe('the engine', () => {
  it('starts a first arrival LIVE, its switch untouched: TV skips its tagged events instead (owner, 2026-11-14; LOCAL until then)', () => {
    useTutorial.setState({ script: { steps: [TUTORIAL_SCRIPT.steps[0]] } })
    useCyberspace.getState().setLive(true)
    useTutorial.getState().start()
    expect(useCyberspace.getState().live).toBe(true)
    useTutorial.getState().next() // FIND IT on the welcome, here the last step
    expect(useTutorial.getState().active).toBe(false)
    expect(readProgress(pubkey())?.ended).toBe('finished')
    // A device whose switch someone turned off keeps it off.
    localStorage.removeItem(PROGRESS_PREFIX + pubkey())
    useCyberspace.getState().setLive(false)
    useTutorial.getState().start()
    expect(useCyberspace.getState().live).toBe(false)
    useTutorial.getState().next()
    useCyberspace.getState().setLive(true)
  })

  it('RESTART begins again from the first step for any identity, laid out where it stands, and pause keeps the step', () => {
    writeProgress(pubkey(), { step: 'welcome', ended: 'finished' })
    useTutorial.getState().start({ restart: true })
    expect(useTutorial.getState().active).toBe(true)
    const { position, headPlane } = useCyberspace.getState()
    const here = { x: position.x, y: position.y, z: position.z, plane: headPlane }
    expect(readProgress(pubkey())).toEqual({ step: 'welcome', anchor: here })
    useTutorial.getState().pause()
    expect(useTutorial.getState().active).toBe(false)
    expect(readProgress(pubkey())).toEqual({ step: 'welcome', anchor: here })
  })

  it('a step\'s own wait counts, and the next step comes up by itself; SKIP goes on without it; a gate holds', () => {
    vi.useFakeTimers()
    let fire: (() => void) | null = null
    registerTutorialWatcher('test-wait' as never, (onDone) => { fire = onDone; return () => { fire = null } })
    const script: TutorialScript = { steps: [
      { id: 'w', title: 'W', caption: 'w', wait: 'test-wait' as never },
      { id: 'g', title: 'G', caption: 'g', wait: 'test-wait' as never, gate: true },
      { id: 'z', title: 'Z', caption: 'z' },
    ] }
    useTutorial.setState({ script })
    useTutorial.getState().start()
    expect(useTutorial.getState().done).toBe(false)
    fire!()
    expect(useTutorial.getState().done).toBe(true)
    expect(useTutorial.getState().index).toBe(0)
    vi.advanceTimersByTime(ADVANCE_MS)
    expect(useTutorial.getState().index).toBe(1)
    // A gate: NEXT does nothing until the wait has happened.
    useTutorial.getState().next()
    expect(useTutorial.getState().index).toBe(1)
    fire!()
    vi.advanceTimersByTime(ADVANCE_MS)
    expect(useTutorial.getState().index).toBe(2)
    expect(readProgress(pubkey())).toEqual({ step: 'z' })
  })

  it('goes away for the /demo tour and for TV, keeping progress', async () => {
    switchOn()
    const stop = watchFirstArrival()
    await flush()
    expect(useTutorial.getState().active).toBe(true)
    useDemo.getState().start()
    expect(useTutorial.getState().active).toBe(false)
    expect(readProgress(pubkey())).toEqual({ step: 'welcome' })
    useDemo.getState().exit()
    useTutorial.getState().start({ at: 'welcome' })
    useTv.setState({ on: true })
    expect(useTutorial.getState().active).toBe(false)
    useTv.setState({ on: false })
    stop()
  })

  it('goes away when another identity signs in, and that identity has its own progress', async () => {
    switchOn()
    const stop = watchFirstArrival()
    await flush()
    expect(useTutorial.getState().active).toBe(true)
    const me = pubkey()
    const other = 'f'.repeat(64)
    const was = useCyberspace.getState().identity
    useCyberspace.setState({ identity: { ...was, pubkey: other } })
    expect(useTutorial.getState().active).toBe(false)
    expect(readProgress(me)).toEqual({ step: 'welcome' })
    expect(readProgress(other)).toBe(null)
    useCyberspace.setState({ identity: was })
    stop()
  })

  it('passing the last step with its wait still to do is a skip, not a finish', () => {
    registerTutorialWatcher('never-wait' as never, () => () => {})
    useTutorial.setState({ script: { steps: [{ id: 'only', title: 'O', caption: 'o', wait: 'never-wait' as never }] } })
    useTutorial.getState().start()
    useTutorial.getState().next()
    expect(readProgress(pubkey())).toEqual({ step: 'only', ended: 'skipped' })
  })

  it('branches: a choice goes to its step, a branch\'s NEXT returns to the choices checked off, DONE passes over them (feedback items 8 and 10)', () => {
    const id = (): string => useTutorial.getState().script.steps[useTutorial.getState().index].id
    useTutorial.setState({ script: { steps: [
      { id: 'c', title: 'C', caption: 'c', modal: true, go: 'DONE', choices: [{ id: 'go-b', label: 'B', about: 'b', step: 'b' }] },
      { id: 'b', title: 'B', caption: 'b', branch: true },
      { id: 'after', title: 'A', caption: 'a' },
    ] } })
    useTutorial.getState().start()
    useTutorial.getState().choose('go-b')
    expect(id()).toBe('b')
    // A branch's NEXT returns to the choices with it checked off, not a finish.
    useTutorial.getState().next()
    expect(id()).toBe('c')
    expect(useTutorial.getState().doneChoices).toContain('go-b')
    // DONE passes over the branch to the step after it.
    useTutorial.getState().next()
    expect(id()).toBe('after')
    // BACK from there steps to the choices, past the branch (feedback item 8).
    useTutorial.getState().back()
    expect(id()).toBe('c')
  })

  it('BACK onto a step already done shows its check and waits, never bouncing forward again; BACK on a route checks nothing off (item 8)', () => {
    vi.useFakeTimers()
    registerTutorialWatcher('already-done' as never, (onDone) => { onDone(); return () => {} })
    const id = (): string => useTutorial.getState().script.steps[useTutorial.getState().index].id
    useTutorial.setState({ script: { steps: [
      { id: 'w', title: 'W', caption: 'w', wait: 'already-done' as never },
      { id: 'c', title: 'C', caption: 'c', modal: true, go: 'DONE', choices: [{ id: 'go-b', label: 'B', about: 'b', step: 'b' }] },
      { id: 'b', title: 'B', caption: 'b', branch: true },
    ] } })
    useTutorial.getState().start({ at: 'c' })
    useTutorial.getState().back()
    expect(id()).toBe('w')
    expect(useTutorial.getState().done).toBe(true)
    vi.advanceTimersByTime(ADVANCE_MS * 3)
    expect(id()).toBe('w')
    useTutorial.getState().next()
    useTutorial.getState().choose('go-b')
    expect(id()).toBe('b')
    useTutorial.getState().back()
    expect(id()).toBe('c')
    expect(useTutorial.getState().doneChoices).toEqual([])
  })

  it('keeps the checked-off routes with the progress, so a reload resumes with them (item 10)', () => {
    useTutorial.setState({ script: { steps: [
      { id: 'c', title: 'C', caption: 'c', modal: true, go: 'DONE', choices: [{ id: 'go-b', label: 'B', about: 'b', step: 'b' }] },
      { id: 'b', title: 'B', caption: 'b', branch: true },
    ] } })
    useTutorial.getState().start()
    useTutorial.getState().choose('go-b')
    useTutorial.getState().next()
    expect(readProgress(pubkey())).toEqual({ step: 'c', choices: ['go-b'] })
    useTutorial.getState().pause()
    useTutorial.getState().start({ at: 'c' })
    expect(useTutorial.getState().doneChoices).toEqual(['go-b'])
    // RESTART starts clean.
    useTutorial.getState().start({ restart: true })
    expect(useTutorial.getState().doneChoices).toEqual([])
  })

  it('RESTART leaves the publishing switch as the player set it: LOCAL is for a first arrival only (item 15)', () => {
    useTutorial.setState({ script: { steps: [TUTORIAL_SCRIPT.steps[0]] } })
    useCyberspace.getState().setLive(true)
    useTutorial.getState().start({ restart: true })
    expect(useCyberspace.getState().live).toBe(true)
    useTutorial.getState().pause()
  })

  it('FINISH then a reload puts the kept stage back, through the restore hook (item 9)', async () => {
    const restored: string[] = []
    const off = onTutorialLifecycle({ restore: (pk) => { restored.push(pk) } })
    writeProgress(pubkey(), { step: 'done', ended: 'finished' })
    switchOn()
    const stop = watchFirstArrival()
    await flush()
    expect(useTutorial.getState().active).toBe(false)
    expect(restored).toEqual([pubkey()])
    stop()
    // A skipped run restores nothing.
    restored.length = 0
    writeProgress(pubkey(), { step: 'box', ended: 'skipped' })
    const stop2 = watchFirstArrival()
    await flush()
    expect(restored).toEqual([])
    stop2()
    off()
  })

  it('a choice that names `when` is offered only once registered; its run happens while the card is up, and the tutorial ends once it went', async () => {
    const dungeon = { id: 'd', label: 'D', about: 'd', when: 'test-dungeon' }
    useTutorial.setState({ script: { steps: [{ id: 'c', title: 'C', caption: 'c', modal: true, choices: [dungeon] }] } })
    expect(choiceOffered(dungeon)).toBe(false)
    useTutorial.getState().start()
    useTutorial.getState().choose('d')
    // Not offered: nothing happens.
    expect(useTutorial.getState().active).toBe(true)
    let upWhileRunning: boolean | null = null
    registerTutorialChoice('test-dungeon', { run: () => { upWhileRunning = useTutorial.getState().active } })
    expect(choiceOffered(dungeon)).toBe(true)
    useTutorial.getState().choose('d')
    expect(useTutorial.getState().choosing).toBe('d')
    await new Promise((r) => setTimeout(r, 0))
    expect(upWhileRunning).toBe(true)
    expect(useTutorial.getState().active).toBe(false)
    expect(readProgress(pubkey())?.ended).toBe('finished')
  })

  it('a run that returns words is a refusal: the card stays with them, the next choice clears them, and a run gone stale settles nothing', async () => {
    let answer: string | null = 'Finish your walk first.'
    let release: (() => void) | null = null
    registerTutorialChoice('test-refuse', { run: () => answer })
    registerTutorialChoice('test-slow', { run: () => new Promise<null>((r) => { release = () => r(null) }) })
    useTutorial.setState({ script: { steps: [
      { id: 'c', title: 'C', caption: 'c', modal: true, choices: [{ id: 'r', label: 'R', about: 'r', when: 'test-refuse' }, { id: 's', label: 'S', about: 's', when: 'test-slow' }, { id: 'b', label: 'B', about: 'b', step: 'b' }] },
      { id: 'b', title: 'B', caption: 'b', branch: true },
    ] } })
    useTutorial.getState().start()
    useTutorial.getState().choose('r')
    await new Promise((r) => setTimeout(r, 0))
    expect(useTutorial.getState().active).toBe(true)
    expect(useTutorial.getState().index).toBe(0)
    expect(useTutorial.getState().choosing).toBe(null)
    expect(useTutorial.getState().choiceNote).toBe('Finish your walk first.')
    // Tried again and it went: the note goes with the card.
    answer = null
    useTutorial.getState().choose('r')
    expect(useTutorial.getState().choiceNote).toBe(null)
    await new Promise((r) => setTimeout(r, 0))
    expect(useTutorial.getState().active).toBe(false)
    // A slow run the player walks away from (RESTART): it settles nothing on the new run.
    useTutorial.getState().start({ restart: true })
    useTutorial.getState().choose('s')
    await new Promise((r) => setTimeout(r, 0))
    expect(useTutorial.getState().choosing).toBe('s')
    useTutorial.getState().start({ restart: true })
    expect(useTutorial.getState().choosing).toBe(null)
    release!()
    await new Promise((r) => setTimeout(r, 0))
    expect(useTutorial.getState().active).toBe(true)
    expect(useTutorial.getState().index).toBe(0)
  })

  it('the script offers STRAYLIGHT first, HYPERSPACE and AGENTS, BUILD SOMETHING last, and the dungeon only once Track C registers it', () => {
    const choice = TUTORIAL_SCRIPT.steps.find((st) => st.id === 'choice')!
    // SURVEY AND BUILD left the list on 2026-12-01: the run itself teaches the blocks now; placing a shard is BUILD SOMETHING.
    expect(choice.choices!.filter(choiceOffered).map((c) => c.id)).toEqual(['straylight', 'city', 'hyperspace', 'agents', 'friend', 'build'])
    for (const c of choice.choices!) if (c.step) expect(TUTORIAL_SCRIPT.steps.find((st) => st.id === c.step)?.branch, c.id).toBe(true)
  })

  it('a coach button runs its effect only when tapped', () => {
    let runs = 0
    registerTutorialEffect('test-action', () => { runs++ })
    useTutorial.setState({ script: { steps: [{ id: 'a', title: 'A', caption: 'a', action: { label: 'GO', effect: 'test-action' } }] } })
    useTutorial.getState().start()
    expect(runs).toBe(0)
    runTutorialEffect('test-action')
    expect(runs).toBe(1)
  })
  it('a step that needs WALK goes back to the WALK step when not walking, and SKIP on that step passes over it', () => {
    useCyberspace.setState({ walking: false })
    useTutorial.setState({ script: { steps: [
      { id: 'walk', title: 'W', caption: 'w', wait: 'walk' },
      { id: 'run', title: 'R', caption: 'r', needsWalk: 'walk' },
      { id: 'after', title: 'A', caption: 'a' },
    ] } })
    // Resumed on RUN without WALK (a reload never keeps it): back to WALK.
    useTutorial.getState().start({ at: 'run' })
    expect(useTutorial.getState().script.steps[useTutorial.getState().index].id).toBe('walk')
    // SKIP on WALK: past RUN, which needs it.
    useTutorial.getState().next()
    expect(useTutorial.getState().script.steps[useTutorial.getState().index].id).toBe('after')
  })

  it('teaches the blocks between ITEMS and the course, in place of the moon blossom, whose DNA is still the welcome chest\'s: MOON BLOSSOM v2, the owner\'s template, the free caps, the owner\'s published id', async () => {
    const { TUTORIAL_DNA } = await import('../../tutorial/dna')
    const ids = TUTORIAL_SCRIPT.steps.map((st) => st.id)
    // Owner, 2026-12-01: "replace planting a moon blossom with hopping out a chunk and surveying and mining a few blocks, placing them, then going to the WALK section".
    expect(ids.slice(ids.indexOf('take'), ids.indexOf('walk') + 1)).toEqual(['take', 'city-first', 'inventory', 'to-chunk', 'open-terrain', 'survey', 'mine', 'place-blocks', 'back-to-course', 'to-course', 'walk'])
    for (const gone of ['to-plot', 'plant', 'bud']) expect(ids).not.toContain(gone)
    // The DNA is the owner's event template, byte for byte; its caps are the free caps (16 bits a seed).
    const template = (await import('../../tutorial/moon-blossom-v2-event.json')).default as { kind: number; content: string; tags: string[][] }
    const { BASE_CAPS, capsPrice } = await import('sno-core/seeds')
    const { dnaMatches } = await import('../../lib/seeds/plant')
    expect(template.kind).toBe(3350)
    expect(TUTORIAL_DNA.text).toBe(template.content)
    expect(TUTORIAL_DNA.text.startsWith('seedo   1\n')).toBe(true)
    expect(TUTORIAL_DNA.name).toBe('moon blossom')
    expect(TUTORIAL_DNA.caps).toEqual(BASE_CAPS)
    expect(capsPrice(TUTORIAL_DNA.caps)).toBe(16)
    expect(dnaMatches(template, TUTORIAL_DNA.text, TUTORIAL_DNA.caps)).toBe(true)
    // The engine takes the text, under its own name.
    const { dnaTextRefusal, readDnaText } = await import('../../lib/seeds/plant')
    expect(dnaTextRefusal(TUTORIAL_DNA.text)).toBe(null)
    expect(readDnaText(TUTORIAL_DNA.text)).toEqual({ ok: true, name: 'moon blossom' })
    // Published: the owner's event.
    const { TUTORIAL_DNA_ID, tutorialDnaId } = await import('../../tutorial/dna')
    expect(TUTORIAL_DNA_ID).toBe('75156b56dda84154f42581a097dd14691c60550088cafa9a8639db9c305de264')
    expect(tutorialDnaId()).toBe(TUTORIAL_DNA_ID)
    expect(tutorialDnaId('')).toBe(null)
    // The app ships that event, signed (the welcome chest holds it): the template byte for byte.
    const { TUTORIAL_DNA_EVENT } = await import('../../tutorial/dna')
    const { verifyEvent } = await import('nostr-tools/pure')
    expect(TUTORIAL_DNA_EVENT.id).toBe(TUTORIAL_DNA_ID)
    // A JSON copy: a spread would carry nostr-tools' cached verified mark and skip the check.
    expect(verifyEvent(JSON.parse(JSON.stringify(TUTORIAL_DNA_EVENT)))).toBe(true)
    expect({ kind: TUTORIAL_DNA_EVENT.kind, content: TUTORIAL_DNA_EVENT.content, tags: TUTORIAL_DNA_EVENT.tags }).toEqual({ kind: template.kind, content: template.content, tags: template.tags })
    expect(tutorialDnaId('nope')).toBe(null)
    expect(tutorialDnaId('A'.repeat(64))).toBe(null)
    expect(tutorialDnaId('a'.repeat(64))).toBe('a'.repeat(64))
  })

  it('choice seams: a run with a step runs first then goes there; a run that fails leaves the card; a missing step changes nothing; a gate holds; a double tap does nothing twice', async () => {
    let runs = 0
    let fail = false
    registerTutorialChoice('test-game', { run: async () => { runs++; if (fail) throw new Error('relay said no') } })
    useTutorial.setState({ script: { steps: [
      { id: 'c', title: 'C', caption: 'c', modal: true, choices: [{ id: 'g', label: 'G', about: 'g', when: 'test-game', step: 'inside' }, { id: 'lost', label: 'L', about: 'l', step: 'nowhere' }] },
      { id: 'inside', title: 'I', caption: 'i', branch: true },
    ] } })
    useTutorial.getState().start()
    useTutorial.getState().choose('lost')
    expect(useTutorial.getState().index).toBe(0)
    expect(useTutorial.getState().active).toBe(true)
    fail = true
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    useTutorial.getState().choose('g')
    await new Promise((r) => setTimeout(r, 0))
    warn.mockRestore()
    expect(runs).toBe(1)
    expect(useTutorial.getState().index).toBe(0)
    expect(useTutorial.getState().choiceNote).toBe(CHOICE_FAILED_MESSAGE)
    fail = false
    useTutorial.getState().choose('g')
    useTutorial.getState().choose('g')
    await new Promise((r) => setTimeout(r, 0))
    // The second tap came while the first ran: one run, not two.
    expect(runs).toBe(2)
    expect(useTutorial.getState().script.steps[useTutorial.getState().index].id).toBe('inside')
    expect(useTutorial.getState().choiceNote).toBe(null)
    useTutorial.getState().choose('g')
    await new Promise((r) => setTimeout(r, 0))
    expect(useTutorial.getState().script.steps[useTutorial.getState().index].id).toBe('inside')
  })

  it('a gated card takes no choice until its wait is done, and a registered choice redraws the coach', () => {
    registerTutorialWatcher('never-2' as never, () => () => {})
    useTutorial.setState({ script: { steps: [
      { id: 'c', title: 'C', caption: 'c', wait: 'never-2' as never, gate: true, choices: [{ id: 'b', label: 'B', about: 'b', step: 'b' }] },
      { id: 'b', title: 'B', caption: 'b', branch: true },
    ] } })
    useTutorial.getState().start()
    useTutorial.getState().choose('b')
    expect(useTutorial.getState().index).toBe(0)
    const v = useTutorial.getState().choicesVersion
    registerTutorialChoice('test-late', { run: () => {} })
    expect(useTutorial.getState().choicesVersion).toBe(v + 1)
  })

  it('resumes into a branch, and another identity signing in on a branch ends the run as finished', async () => {
    switchOn()
    useTutorial.setState({ script: { steps: [{ id: 'c', title: 'C', caption: 'c' }, { id: 'agents', title: 'A', caption: 'a', branch: true }] } })
    writeProgress(pubkey(), { step: 'agents' })
    const stop = watchFirstArrival()
    await flush()
    expect(useTutorial.getState().script.steps[useTutorial.getState().index].id).toBe('agents')
    const was = useCyberspace.getState().identity
    const me = pubkey()
    useCyberspace.setState({ identity: { ...was, pubkey: 'e'.repeat(64) } })
    expect(useTutorial.getState().active).toBe(false)
    expect(readProgress(me)).toEqual({ step: 'agents', ended: 'finished' })
    useCyberspace.setState({ identity: was })
    stop()
  })

  it('counts progress along the way through, a branch being the end', async () => {
    const { progressOf } = await import('../../hud/TutorialCoach')
    const steps = [{}, {}, { branch: true }, {}, { branch: true }]
    expect(progressOf(steps, 0)).toBeCloseTo(1 / 3)
    expect(progressOf(steps, 3)).toBe(1)
    expect(progressOf(steps, 2)).toBe(1)
  }, 30_000) // Its first dynamic import loads the whole coach: past 5 s on a busy machine, though the checks themselves are instant.
})

/**
 * onosendai.tech/tutorial (owner, 2026-11-13): "a /tutorial link I can send
 * or post ... if they are a first time user they get the tutorial anyway, but
 * if theyve used cyberspace before and gave up, this will trigger a tutorial
 * right where they are".
 */
describe('the /tutorial address', () => {
  /** The page loads on `pathname`, as main.tsx sees it: the landing noted, then the route applied. Returns the addresses put in its place and the popstate listeners. */
  function loadAt(pathname: string, search = '', hash = ''): { replaced: string[]; pop: () => void } {
    const replaced: string[] = []
    const listeners: Array<() => void> = []
    const loc = { pathname, search, hash }
    const history = {
      state: null,
      replaceState: (_s: unknown, _t: string, url?: string | URL | null) => {
        replaced.push(String(url))
        const u = new URL(String(url), 'https://onosendai.tech')
        loc.pathname = u.pathname; loc.search = u.search; loc.hash = u.hash
      },
    }
    g.window = {
      location: loc,
      history,
      addEventListener: (type: string, l: () => void) => { if (type === 'popstate') listeners.push(l) },
      removeEventListener: (type: string, l: () => void) => { const i = listeners.indexOf(l); if (type === 'popstate' && i >= 0) listeners.splice(i, 1) },
    }
    noteLanding(pathname)
    applyTutorialRoute(loc, history)
    return { replaced, pop: () => { for (const l of [...listeners]) l() } }
  }
  /** Somewhere that is not this identity's spawn, in the other plane: where a returning player stands. */
  function standAway(): { x: bigint; y: bigint; z: bigint; plane: 0 | 1 } {
    const spawn = spawnPlace(pubkey())
    const at = { x: spawn.x + 5000n, y: spawn.y + 300n, z: spawn.z + 70000n, plane: (spawn.plane === 0 ? 1 : 0) as 0 | 1 }
    useCyberspace.setState({ position: { x: at.x, y: at.y, z: at.z }, headPlane: at.plane })
    return at
  }
  /** Someone who used cyberspace before: the relays found their chain. */
  const returning = (): void => { useCyberspace.setState({ selfCheck: { pubkey: pubkey(), status: 'found' } }) }
  let spawnWas: { position: { x: bigint; y: bigint; z: bigint }; headPlane: 0 | 1 }
  beforeEach(() => {
    const s = spawnPlace(pubkey())
    spawnWas = { position: { x: s.x, y: s.y, z: s.z }, headPlane: s.plane as 0 | 1 }
    useCyberspace.setState({ ...spawnWas, transit: null })
  })
  afterEach(() => { useCyberspace.setState({ ...spawnWas, transit: null }) })

  it('turns the switch on, asks for a run, and puts the root in the address with the query and fragment kept', () => {
    expect(tutorialSwitch()).toBe(null)
    const { replaced } = loadAt('/tutorial', '?x=1', '#h')
    expect(tutorialEnabled()).toBe(true)
    expect(useTutorialSwitch.getState().value).toBe(true)
    expect(tutorialAsked()).toBe(true)
    expect(replaced).toEqual(['/?x=1#h'])
    // Any case, a trailing slash; nothing else.
    for (const p of ['/tutorial', '/tutorial/', '/TUTORIAL', '/Tutorial']) expect(isTutorialPath(p)).toBe(true)
    for (const p of ['/', '/tutorials', '/tutorial/x', '/demo', '/C/tutorial']) expect(isTutorialPath(p)).toBe(false)
    takeTutorialAsk()
    expect(applyTutorialRoute({ pathname: '/', search: '', hash: '' }, { state: null, replaceState: () => { throw new Error('not here') } })).toBe(false)
    expect(tutorialAsked()).toBe(false)
  })

  it('still turns on a device whose switch was turned OFF, and runs there', async () => {
    setTutorialSwitch(false)
    expect(tutorialOn()).toBe(false)
    loadAt('/tutorial')
    expect(tutorialSwitch()).toBe(true)
    expect(tutorialOn()).toBe(true)
    const stop = watchFirstArrival()
    await flush()
    expect(useTutorial.getState().active).toBe(true)
    stop()
  })

  it('is served the app on a hard load (vercel.json)', () => {
    const { rewrites } = JSON.parse(readFileSync(new URL('../../../vercel.json', import.meta.url), 'utf8')) as { rewrites: Array<{ source: string; destination: string }> }
    for (const source of ['/tutorial', '/tutorial/', '/TUTORIAL', '/Tutorial', '/city', '/city/', '/CITY', '/City']) expect(rewrites.find((r) => r.source === source)?.destination).toBe('/index.html')
  })

  it('a brand-new identity gets the first arrival: the welcome, at its spawn, LIVE as the switch was never set', async () => {
    useCyberspace.getState().setLive(true)
    loadAt('/tutorial')
    const stop = watchFirstArrival()
    await flush()
    const t = useTutorial.getState()
    expect(t.active).toBe(true)
    expect(t.script.steps[t.index].id).toBe('welcome')
    expect(t.anchor).toBe(null)
    expect(useCyberspace.getState().live).toBe(true)
    expect(readProgress(pubkey())).toEqual({ step: 'welcome' })
    expect(tutorialAsked()).toBe(false)
    stop()
  })

  it('a brand-new identity that left its run unfinished resumes it, as a reload would', async () => {
    writeProgress(pubkey(), { step: 'open' })
    loadAt('/tutorial')
    const stop = watchFirstArrival()
    await flush()
    const t = useTutorial.getState()
    expect(t.script.steps[t.index].id).toBe('open')
    stop()
  })

  it('a returning identity, finished, skipped, paused or never started, gets the first step laid out where it stands now, its publishing switch untouched', async () => {
    returning()
    for (const before of [{ step: 'plant', ended: 'finished' as const }, { step: 'box', ended: 'skipped' as const }, { step: 'take' }, null]) {
      for (const live of [true, false]) {
        writeProgress(pubkey(), before)
        useCyberspace.getState().setLive(live)
        const at = standAway()
        loadAt('/tutorial')
        const stop = watchFirstArrival()
        await flush()
        const t = useTutorial.getState()
        expect(t.active).toBe(true)
        expect(t.script.steps[t.index].id).toBe('welcome')
        expect(t.anchor).toEqual(at)
        expect(at.x).not.toBe(spawnPlace(pubkey()).x)
        expect(readProgress(pubkey())).toEqual({ step: 'welcome', anchor: at })
        expect(useCyberspace.getState().live).toBe(live)
        stop()
        useTutorial.getState().pause()
      }
    }
  })

  it('a reload mid-run keeps the same place, wherever the player has moved since', async () => {
    returning()
    const at = standAway()
    loadAt('/tutorial')
    let stop = watchFirstArrival()
    await flush()
    useTutorial.getState().next()
    const step = useTutorial.getState().script.steps[useTutorial.getState().index].id
    stop()
    useTutorial.getState().pause()
    // They moved on, then reloaded: the address is the root now.
    useCyberspace.setState({ position: { x: at.x + 9n, y: at.y, z: at.z - 40n } })
    atAddress('/')
    switchOn()
    stop = watchFirstArrival()
    await flush()
    const t = useTutorial.getState()
    expect(t.active).toBe(true)
    expect(t.script.steps[t.index].id).toBe(step)
    expect(t.anchor).toEqual(at)
    expect(readProgress(pubkey())?.anchor).toEqual(at)
    stop()
  })

  it('RESTART TUTORIAL in Settings is laid out where the player stands now, too', () => {
    returning()
    const first = standAway()
    useTutorial.getState().start({ restart: true })
    expect(useTutorial.getState().anchor).toEqual(first)
    useTutorial.getState().pause()
    useCyberspace.setState({ position: { x: first.x + 100n, y: first.y, z: first.z } })
    useTutorial.getState().start({ restart: true })
    expect(useTutorial.getState().anchor).toEqual({ ...first, x: first.x + 100n })
    expect(readProgress(pubkey())?.anchor).toEqual({ ...first, x: first.x + 100n })
  })

  it('keeps a run already going on this page: Back or Forward onto /tutorial restarts nothing', async () => {
    returning()
    standAway()
    const { pop } = loadAt('/')
    switchOn()
    const stop = watchFirstArrival()
    await flush()
    useTutorial.getState().start({ restart: true })
    useTutorial.getState().next()
    const index = useTutorial.getState().index
    expect(index).toBeGreaterThan(0)
    ;(g.window as { location: { pathname: string } }).location.pathname = '/tutorial'
    pop()
    expect(useTutorial.getState().index).toBe(index)
    expect(tutorialAsked()).toBe(false)
    expect((g.window as { location: { pathname: string } }).location.pathname).toBe('/')
    stop()
  })

  it('Back or Forward onto /tutorial with no run going starts one, as loading it would', async () => {
    returning()
    const at = standAway()
    writeProgress(pubkey(), { step: 'box', ended: 'skipped' })
    const { pop } = loadAt('/')
    switchOn()
    const stop = watchFirstArrival()
    await flush()
    expect(useTutorial.getState().active).toBe(false)
    ;(g.window as { location: { pathname: string } }).location.pathname = '/tutorial'
    pop()
    expect(useTutorial.getState().active).toBe(true)
    expect(useTutorial.getState().anchor).toEqual(at)
    stop()
  })

  it('waits over TV and the tour, riding the line or inside a game, and starts once the player is free', async () => {
    returning()
    const at = standAway()
    // TV on: nothing yet, then it starts as TV goes off.
    useTv.setState({ on: true })
    loadAt('/tutorial')
    let stop = watchFirstArrival()
    await flush()
    expect(useTutorial.getState().active).toBe(false)
    expect(tutorialAsked()).toBe(true)
    useTv.setState({ on: false })
    expect(useTutorial.getState().active).toBe(true)
    expect(useTutorial.getState().anchor).toEqual(at)
    stop()
    useTutorial.getState().pause()
    // Riding the hyperspace line (boarded until the ride lands): the same, and RESTART is refused meanwhile.
    useCyberspace.setState({ transit: { stage: 'boarded', enterEventId: 'e'.repeat(64), enterCoordHex: '0'.repeat(64) } })
    useTutorial.getState().start({ restart: true })
    expect(useTutorial.getState().active).toBe(false)
    loadAt('/tutorial')
    stop = watchFirstArrival()
    await flush()
    expect(useTutorial.getState().active).toBe(false)
    useCyberspace.setState({ transit: null })
    expect(useTutorial.getState().active).toBe(true)
    stop()
    useTutorial.getState().pause()
    // The tour: the same, from a LIVE switch, which the tour turns off only
    // once it is active (a change the waiting ask reacts to).
    useCyberspace.getState().setLive(true)
    loadAt('/tutorial')
    useDemo.getState().start()
    stop = watchFirstArrival()
    await flush()
    expect(useTutorial.getState().active).toBe(false)
    useDemo.getState().exit()
    expect(useTutorial.getState().active).toBe(true)
    stop()
  })

  it('waits for the relays to say where a returning player stands (a newer head from another device), and for a choice between two chains', async () => {
    const at = standAway()
    // A saved chain settles the identity at once, but the relay check has not answered.
    const saved = [{ id: 'e'.repeat(64), kind: 3333, tags: [], pubkey: pubkey(), created_at: 1, content: '', sig: '' } as never]
    useCyberspace.setState({ events: saved, selfCheck: { pubkey: pubkey(), status: 'checking' } })
    loadAt('/tutorial')
    const stop = watchFirstArrival()
    await flush()
    expect(useTutorial.getState().active).toBe(false)
    expect(tutorialAsked()).toBe(true)
    // A choice between two versions waits too.
    useCyberspace.setState({ selfCheck: { pubkey: pubkey(), status: 'found' }, chainConflict: { kind: 'held' } as never })
    expect(useTutorial.getState().active).toBe(false)
    // The relays had a newer head: it is where the run is laid out.
    const newer = { x: at.x + 64n, y: at.y, z: at.z }
    useCyberspace.setState({ chainConflict: null, position: newer })
    expect(useTutorial.getState().active).toBe(true)
    expect(useTutorial.getState().anchor).toEqual({ ...newer, plane: at.plane })
    stop()
    useCyberspace.setState({ events: [] })
  })

  it('answers the ask once across a remount (StrictMode starts the app twice in development)', async () => {
    returning()
    const at = standAway()
    loadAt('/tutorial')
    const first = watchFirstArrival()
    first()
    const starts: string[] = []
    const off = onTutorialLifecycle({ start: (pk) => { starts.push(pk) } })
    const second = watchFirstArrival()
    await flush()
    expect(starts).toEqual([pubkey()])
    expect(useTutorial.getState().anchor).toEqual(at)
    off()
    second()
  })

  it('a stored anchor that is not whole is dropped, never the progress', () => {
    localStorage.setItem(PROGRESS_PREFIX + pubkey(), JSON.stringify({ step: 'box', anchor: { x: '1', y: 'two', z: '3', plane: 0 } }))
    expect(readProgress(pubkey())).toEqual({ step: 'box' })
    localStorage.setItem(PROGRESS_PREFIX + pubkey(), JSON.stringify({ step: 'box', anchor: { x: '1', y: '2', z: '3', plane: 2 } }))
    expect(readProgress(pubkey())).toEqual({ step: 'box' })
    writeProgress(pubkey(), { step: 'box', anchor: { x: 1n, y: 2n, z: 3n, plane: 1 } })
    expect(readProgress(pubkey())).toEqual({ step: 'box', anchor: { x: 1n, y: 2n, z: 3n, plane: 1 } })
  })

  it('leaves the default alone: without /tutorial, a returning identity on the bare address gets nothing', async () => {
    returning()
    standAway()
    switchOn()
    const stop = watchFirstArrival()
    await flush()
    expect(useTutorial.getState().active).toBe(false)
    stop()
  })
})

describe('review of #716 (tutorial on by default)', () => {
  it('never auto-starts for a key made with USE NEW KEY, and leaves publishing alone', async () => {
    const { CHOSEN_KEY } = await import('../useCyberspace')
    const pubkey = useCyberspace.getState().identity.pubkey
    localStorage.setItem(CHOSEN_KEY, pubkey)
    try {
      expect(isNewArrival()).toBe(false)
      const stop = watchFirstArrival()
      await flush()
      expect(useTutorial.getState().active).toBe(false)
      stop()
    } finally {
      localStorage.removeItem(CHOSEN_KEY)
    }
  })

  it('turning it off sticks for the visit even when storage refuses to keep it', () => {
    useTutorialSwitch.setState({ value: false })
    localStorage.removeItem(TUTORIAL_SWITCH_KEY)
    expect(tutorialOn()).toBe(false)
    useTutorialSwitch.setState({ value: null })
    expect(tutorialOn()).toBe(true)
  })
})

/**
 * RESUME TUTORIAL (owner, 2026-11-13: "a resume tutorial button ... next to
 * the restart tutorial button", in the menu's Tutorial panel): the identity's
 * run where it was, an unfinished or skipped one at its step, a finished one
 * on the "Where next?" card; laid out where it was; publishing untouched.
 */
describe('RESUME TUTORIAL', () => {
  const steps = TUTORIAL_SCRIPT.steps
  /** A plain step of the basics: not the first, not a route's, needing no WALK. */
  const mid = steps.find((st, i) => i > 1 && !st.branch && !st.needsWalk && !st.choices)!
  const card = steps.find((st) => st.choices)!
  const anchor = { x: 123456789n, y: 987654321n, z: 55555n, plane: 1 as const }
  const T = () => useTutorial.getState()

  it('has nothing to resume for an identity with no run on this device', () => {
    expect(resumeStepFor(pubkey())).toBeNull()
    expect(resumeTutorial()).toBe(false)
    expect(T().active).toBe(false)
  })

  it('resumes an unfinished run at the step it was on, laid out where it was, publishing as it was', () => {
    writeProgress(pubkey(), { step: mid.id, anchor })
    useCyberspace.getState().setLive(true)
    expect(resumeStepFor(pubkey())).toBe(mid.id)
    expect(resumeTutorial()).toBe(true)
    expect(T().script.steps[T().index].id).toBe(mid.id)
    expect(T().anchor).toEqual(anchor)
    expect(readProgress(pubkey())?.anchor).toEqual(anchor)
    expect(useCyberspace.getState().live).toBe(true)
    useCyberspace.getState().setLive(false)
  })

  it('resumes a skipped run at the step it was skipped on', () => {
    writeProgress(pubkey(), { step: mid.id, ended: 'skipped', anchor })
    expect(resumeTutorial()).toBe(true)
    expect(T().script.steps[T().index].id).toBe(mid.id)
    expect(readProgress(pubkey())?.ended).toBeUndefined()
    expect(T().anchor).toEqual(anchor)
  })

  it('resumes a finished run on the "Where next?" card, its routes still checked off', () => {
    writeProgress(pubkey(), { step: mid.id, ended: 'finished', choices: ['agents'], anchor })
    expect(resumeStepFor(pubkey())).toBe(card.id)
    expect(resumeTutorial()).toBe(true)
    expect(T().script.steps[T().index].id).toBe(card.id)
    expect(T().doneChoices).toEqual(['agents'])
    expect(T().anchor).toEqual(anchor)
  })

  it('a finished run picked up again stays finished however it is closed: X, a pause', () => {
    writeProgress(pubkey(), { step: mid.id, ended: 'finished', anchor })
    expect(resumeTutorial()).toBe(true)
    expect(readProgress(pubkey())?.ended).toBe('finished')
    T().end('skipped')
    expect(readProgress(pubkey())).toMatchObject({ ended: 'finished', step: card.id, anchor })
    expect(resumeTutorial()).toBe(true)
    T().pause()
    expect(readProgress(pubkey())?.ended).toBe('finished')
    // A RESTART is a new run: skipped means skipped again.
    T().start({ restart: true })
    T().end('skipped')
    expect(readProgress(pubkey())?.ended).toBe('skipped')
  })

  it('is refused while a run goes, over the tour or TV, and on the line', () => {
    writeProgress(pubkey(), { step: mid.id, ended: 'skipped', anchor })
    T().start({ restart: true })
    const index = T().index
    expect(tutorialButtonsBlocked()).toBe(true)
    expect(resumeTutorial()).toBe(false)
    expect(T().index).toBe(index)
    T().pause()
    writeProgress(pubkey(), { step: mid.id, ended: 'skipped', anchor })
    useTv.setState({ on: true })
    expect(resumeTutorial()).toBe(false)
    useTv.setState({ on: false })
    useCyberspace.setState({ transit: {} as never })
    expect(tutorialButtonsBlocked()).toBe(true)
    expect(resumeTutorial()).toBe(false)
    useCyberspace.setState({ transit: null })
    expect(T().active).toBe(false)
    expect(readProgress(pubkey())).toMatchObject({ step: mid.id, ended: 'skipped' })
    expect(resumeTutorial()).toBe(true)
  })
})
