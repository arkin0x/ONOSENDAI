/**
 * mainViewKeys.test.tsx - the keys once there are only MAIN and VIEW (owner, 2026-12-03; PROPOSAL-v2.md 8 phases 6
 * and 7): Space held in VIEW is HOP HERE and its release lets go, Shift+Space commits at once (owner, 2026-12-15; Enter
 * on the teaching list), Enter opens the CHAT, F is SMASH and C down in MAIN, R nothing there; N
 * opens VIEW with SCAN on from MAIN and turns the visor off and on in VIEW; VIEW again (V, Tab, the lit VIEW) from SCAN
 * goes to MAIN; H, B and Y answer once with where the thing went and change no mode (H opens VIEW from MAIN, where HOP
 * HERE is), from any mode the pad is in; T is no mode key past the tour (it is to open SAVED) and changes nothing in
 * MAIN or VIEW.
 */

import { resetMouseLockForTests } from '../useMouseLock'
import { setFingerInput } from '../useFingerInput'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'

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
  ;(globalThis as { WebSocket?: unknown }).WebSocket = class {
    static OPEN = 1
    readyState = 0
    onopen = null; onclose = null; onerror = null; onmessage = null
    send(): void {}
    close(): void {}
    addEventListener(): void {}
    removeEventListener(): void {}
  }
})
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/relay', async (orig) => ({
  ...(await orig() as object),
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../../lib/chains', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/chains')>()),
  fetchChainEvents: vi.fn(async () => []),
  confirmChainEvents: vi.fn(async () => []),
  watchAuthor: vi.fn(() => () => {}),
}))


import { mount, settled, textOf, type Mounted } from '../../test/elementRoot'
import { clearFlyKeys, useKeyboard, walkMetaRelease } from '../useKeyboard'
import { registerEscape } from '../useEscape'
import { useMenuIsOpen } from '../useMenuOpen'
import { useCyberspace } from '../../store/useCyberspace'
import { useBuilder } from '../../store/useBuilder'
import { useScan } from '../../store/useScan'
import { useWalk, walkDown } from '../../store/useWalk'
import { holding } from '../../store/walkHold'
import { useShards } from '../../store/useShards'
import { useTutorial } from '../../store/useTutorial'
import { useTv } from '../../store/useTv'
import { useWorkshop } from '../../store/useWorkshop'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { currentPadMode, enterTerrainMode, switchMode } from '../../store/padMode'
import { useTeachingList, MAIN_VIEW_MODES, customModesApply, effectiveModes, resetModes } from '../../store/modeOrder'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { useToast } from '../../store/useToast'
import { openFreeView, pressView, toggleScanVisor } from '../../store/viewToggle'
import { following, useFollowView } from '../../store/followView'
import { useSurveyCard } from '../../terrain/surveyCardState'
import { HOP_HOLD_MS, hopHoldProgress, resetHopHold, useHopHold } from '../../store/hopHold'
import { moveDirection } from '../../lib/moves'
import { terrainKeys } from '../../terrain/TerrainView'
import { closeSavedChunks, useSavedChunksUi } from '../../terrain/savedChunksUi'
import { useBlueprintTool } from '../../store/useBlueprintTool'
import { useTerrain } from '../../store/useTerrain'
import { HAMMER_ID, withHammer } from '../../lib/terrain/terrainDb'
import { useBagOpen } from '../../terrain/bagOpen'
import { postProof } from '../../lib/workers'
import { setFlyStopper, useViewFly } from '../../lib/viewFly'
import { useNudge } from '../../store/nudge'
import { voidsirenPlaying, voidsirenReady } from '../../store/useVoidsiren'
import { VOIDSIREN_ID } from '../../lib/voidsiren/item'
import { usePortalDraft } from '../../store/portalDraft'
import { useSmashHold } from '../../terrain/smashHold'
import { useChat } from '../../store/useChat'
import { DOUBLE_PRESS_MS, resetDownPresses } from '../../store/downGravity'
import { terrainInput } from '../../terrain/terrainInput'
import { useGame, type GameState } from '../../store/useGame'
import { useSurveyHold } from '../../terrain/surveyHold'
import { FocusBar } from '../../hud/FocusBar'
import { offerShard, useShardOffer } from '../../hud/shardOffer'
import { ShardOfferLine } from '../../hud/ShardOfferChip'
import { PortalChip } from '../../hud/PortalChip'
import { usePortals } from '../../store/usePortals'
import { pointerEscapeOpen, topEscape } from '../useEscape'

const S = () => useCyberspace.getState()

type Listener = (e: unknown) => void
const listeners = new Map<string, Set<Listener>>()
const target: { tagName: string; closest: (q: string) => unknown } = { tagName: 'CANVAS', closest: () => null }
function fire(type: string, code: string, repeat = false, shiftKey = false): { defaultPrevented: boolean } {
  const e = { code, key: code === 'Enter' ? 'Enter' : code.replace(/^Key/, '').toLowerCase(), target, repeat, defaultPrevented: false, stopped: false, metaKey: false, ctrlKey: false, altKey: false, shiftKey, preventDefault: () => { e.defaultPrevented = true }, stopImmediatePropagation: () => { e.stopped = true }, stopPropagation: () => { e.stopped = true } }
  // Capture listeners (TERRAIN's own keys, terrainKeys) hear it first, as on the window.
  for (const f of [...(listeners.get(`${type}:capture`) ?? []), ...(listeners.get(type) ?? [])]) { if (e.stopped) return e; f(e) }
  return e
}
const phase = (t: string, o?: unknown): string => (o === true || (typeof o === 'object' && o !== null && (o as { capture?: boolean }).capture) ? `${t}:capture` : t)
const press = (code: string): { defaultPrevented: boolean } => fire('keydown', code)

function Keys(): null { useKeyboard(); return null }
let mounted: Mounted | null = null

beforeEach(async () => {
  listeners.clear()
  const on = (t: string, f: Listener, o?: unknown) => { const k = phase(t, o); if (!listeners.has(k)) listeners.set(k, new Set()); listeners.get(k)!.add(f) }
  const off = (t: string, f: Listener, o?: unknown) => { listeners.get(phase(t, o))?.delete(f) }
  vi.stubGlobal('window', { addEventListener: on, removeEventListener: off })
  vi.stubGlobal('document', { addEventListener: () => {}, removeEventListener: () => {}, querySelector: () => null, pointerLockElement: null, exitPointerLock: () => {}, hidden: false })
  useShards.setState({ pending: null, placedLast: null, deployStatus: 'idle', deployError: null })
  useWalk.getState().exit()
  useBuilder.getState().exit()
  useScan.getState().exit()
  S().clearFocus()
  useTutorial.setState({ active: false })
  useTeachingList.setState({ on: false })
  useTv.setState({ on: false })
  useWorkshop.setState({ open: false })
  useNewcomer.setState({ record: { seen: [] } })
  await placeSpawn()
  S().cancel()
  resetModes()
  resetHopHold()
  useToast.setState({ toast: null })
  useMenuIsOpen.setState({ open: false, toggleable: true })
  closeSavedChunks()
  mounted = await mount(createElement(() => { Keys(); return null }))
})

afterEach(async () => {
  await mounted?.unmount()
  mounted = null
  resetHopHold()
  vi.unstubAllGlobals()
})

/** Into MAIN (TERRAIN), as a player past the tour starts. */
function inMain(): void {
  expect(customModesApply()).toBe(true)
  enterTerrainMode()
  expect(currentPadMode()).toBe('terrain')
}

/** VIEW from MAIN by V, behind you, then let go of you as a drag does (owner, 2026-12-21): a free VIEW, whose keys these are. */
function letGo(): void {
  press('KeyV')
  expect(following()).toBe(true)
  openFreeView()
  expect(currentPadMode()).toBe('view')
}

describe('the pad: only MAIN and VIEW', () => {
  it('the list is MAIN first and VIEW beside it, every other mode off, whatever a player kept in MODES', () => {
    expect(effectiveModes()).toBe(MAIN_VIEW_MODES)
    expect(MAIN_VIEW_MODES.order.slice(0, 2)).toEqual(['view', 'terrain'])
    expect(MAIN_VIEW_MODES.off).toEqual(['hop', 'walk', 'build', 'scan'])
  })
})

describe('Space held in VIEW: HOP HERE (owner, 2026-12-15: "Instead of Enter for HOP, hold SPACE to HOP in VIEW mode because R/F already do up/down so we don\'t need SPACE to do up in VIEW mode")', () => {
  it('a press starts the hold, the release lets go, a held key starts nothing twice; Space flies nothing', () => {
    inMain()
    letGo()
    expect(currentPadMode()).toBe('view')
    S().moveCursor(moveDirection(S().axes(), 'right'))
    press('Space')
    expect(useHopHold.getState()).toMatchObject({ phase: 'holding', via: 'key' })
    expect(useViewFly.getState()).toMatchObject({ key: 0, strafe: 0, vert: 0 })
    const at = useHopHold.getState().startedAt
    fire('keydown', 'Space', true)
    expect(useHopHold.getState().startedAt).toBe(at)
    fire('keyup', 'Space')
    expect(useHopHold.getState().phase).toBeNull()
  })

  it('held, the bar fills over HOP_HOLD_MS; let go before it is full and nothing is sent', async () => {
    inMain()
    letGo()
    S().moveCursor(moveDirection(S().axes(), 'right'))
    vi.mocked(postProof).mockClear()
    vi.useFakeTimers()
    try {
      press('Space')
      const startedAt = useHopHold.getState().startedAt!
      expect(startedAt).not.toBeNull()
      // The panel's bar is the time held: part way, part full.
      vi.advanceTimersByTime(HOP_HOLD_MS / 2)
      expect(useHopHold.getState().phase).toBe('holding')
      expect(hopHoldProgress(Date.now() - startedAt)).toBeGreaterThan(0)
      expect(hopHoldProgress(Date.now() - startedAt)).toBeLessThan(1)
      // Early release: the hold ends, and the bar's timer never fires.
      fire('keyup', 'Space')
      expect(useHopHold.getState().phase).toBeNull()
      vi.advanceTimersByTime(HOP_HOLD_MS * 2)
    } finally { vi.useRealTimers() }
    await new Promise((r) => setTimeout(r, 0))
    expect(useHopHold.getState().phase).toBeNull()
    expect(vi.mocked(postProof)).not.toHaveBeenCalled()
  })

  it('held to a full bar, it hops to the cursor and VIEW stays', async () => {
    inMain()
    letGo()
    S().moveCursor(moveDirection(S().axes(), 'right'))
    const aimed = { ...S().cursor }
    vi.mocked(postProof).mockClear()
    vi.useFakeTimers()
    try {
      press('Space')
      expect(useHopHold.getState().phase).toBe('holding')
      vi.advanceTimersByTime(HOP_HOLD_MS - 50)
      expect(vi.mocked(postProof)).not.toHaveBeenCalled()
      vi.advanceTimersByTime(60)
    } finally { vi.useRealTimers() }
    await new Promise((r) => setTimeout(r, 0))
    expect(useHopHold.getState().phase).toBe('done')
    expect(vi.mocked(postProof)).toHaveBeenCalledTimes(1)
    expect((vi.mocked(postProof).mock.calls[0][0] as { to: unknown }).to).toEqual(aimed)
    expect(currentPadMode()).toBe('view')
    fire('keyup', 'Space')
    S().cancel()
  })

  it('a tap of Space sends nothing', async () => {
    inMain()
    letGo()
    S().moveCursor(moveDirection(S().axes(), 'right'))
    vi.mocked(postProof).mockClear()
    press('Space')
    fire('keyup', 'Space')
    await new Promise((r) => setTimeout(r, 0))
    expect(useHopHold.getState().phase).toBeNull()
    expect(vi.mocked(postProof)).not.toHaveBeenCalled()
  })

  it('Enter never hops past the tour: it opens the CHAT, and its keyup leaves a Space hold held', () => {
    inMain()
    letGo()
    S().moveCursor(moveDirection(S().axes(), 'right'))
    useChat.setState({ open: false })
    press('Enter')
    expect(useHopHold.getState().phase).toBeNull()
    expect(useChat.getState().open).toBe(true)
    fire('keyup', 'Enter')
    useChat.setState({ open: false })
    press('Space')
    expect(useHopHold.getState().phase).toBe('holding')
    press('Enter')
    fire('keyup', 'Enter')
    expect(useHopHold.getState().phase, 'only Space\'s keyup lets the hold go').toBe('holding')
    fire('keyup', 'Space')
    expect(useHopHold.getState().phase).toBeNull()
    useChat.setState({ open: false })
  })

  it('Enter does nothing while the tutorial has not brought the CHAT in yet, and opens it once it has', () => {
    inMain()
    const { pubkey, record } = useNewcomer.getState()
    const me = S().identity.pubkey
    useChat.setState({ open: false, draft: '' })
    useTutorial.setState({ active: true, pubkey: me })
    try {
      useNewcomer.setState({ pubkey: me, record: { stage: 'newcomer', seen: ['welcome', 'box'] } })
      expect(press('Enter').defaultPrevented).toBe(false)
      fire('keyup', 'Enter')
      expect(useChat.getState().open).toBe(false)
      useNewcomer.setState({ record: { stage: 'newcomer', seen: ['welcome', 'box', 'choice'] } })
      press('Enter')
      fire('keyup', 'Enter')
      expect(useChat.getState().open).toBe(true)
    } finally {
      useChat.setState({ open: false })
      useTutorial.setState({ active: false, pubkey: null })
      useNewcomer.setState({ pubkey, record })
    }
  })

  it('Enter toggles the CHAT: open with nothing typed (the caret out of its line), Enter folds it; with a line typed it stays open (owner, 2026-12-16)', () => {
    inMain()
    useChat.setState({ open: false, draft: '' })
    press('Enter')
    fire('keyup', 'Enter')
    expect(useChat.getState().open).toBe(true)
    press('Enter')
    fire('keyup', 'Enter')
    expect(useChat.getState().open).toBe(false)
    useChat.setState({ open: true, draft: 'half a line' })
    press('Enter')
    fire('keyup', 'Enter')
    expect(useChat.getState().open).toBe(true)
    useChat.setState({ open: false, draft: '' })
  })

  it('in MAIN Space is still up (a jump), never HOP HERE (owner, 2026-12-15: "SPACE should still do up in GO mode")', () => {
    inMain()
    useWalk.getState().setGravity(false)
    const from = { ...S().cursor }
    press('Space')
    fire('keyup', 'Space')
    expect(useHopHold.getState().phase).toBeNull()
    expect(S().cursor).not.toEqual(from)
  })

  it('on the teaching list Enter is still HOP HERE\'s hold, and Space still flies forward', () => {
    useTeachingList.setState({ on: true })
    try {
      S().viewHere()
      S().moveCursor(moveDirection(S().axes(), 'right'))
      useChat.setState({ open: false })
      press('Enter')
      expect(useHopHold.getState()).toMatchObject({ phase: 'holding', via: 'key' })
      expect(useChat.getState().open).toBe(false)
      fire('keyup', 'Enter')
      expect(useHopHold.getState().phase).toBeNull()
      press('Space')
      expect(useHopHold.getState().phase).toBeNull()
      expect(useViewFly.getState().key).toBe(1)
      fire('keyup', 'Space')
    } finally { useTeachingList.setState({ on: false }) }
  })

  it('nothing while a dialog or sheet is over the scene, or under NO HUD (review of #1093)', () => {
    inMain()
    letGo()
    S().moveCursor(moveDirection(S().axes(), 'right'))
    const off = registerEscape('modal', () => {})
    press('Space')
    fire('keyup', 'Space')
    expect(useHopHold.getState().phase).toBeNull()
    off()
    const doc = document as unknown as { querySelector: (q: string) => unknown }
    doc.querySelector = (q: string) => (q.includes('.app--nohud') ? {} : null)
    press('Space')
    fire('keyup', 'Space')
    expect(useHopHold.getState().phase).toBeNull()
    doc.querySelector = () => null
    press('Space')
    expect(useHopHold.getState().phase).toBe('holding')
    fire('keyup', 'Space')
  })

  it('an Enter on a focused control is the control\'s: no hold starts, and no CHAT opens', () => {
    inMain()
    letGo()
    S().moveCursor(moveDirection(S().axes(), 'right'))
    useChat.setState({ open: false })
    const onButton = target.closest
    target.closest = (() => ({})) as typeof target.closest
    try {
      expect(press('Enter').defaultPrevented).toBe(false)
      expect(useHopHold.getState().phase).toBeNull()
      expect(useChat.getState().open).toBe(false)
    } finally { target.closest = onButton }
  })

  it('Enter on a control the pointer focused opens the CHAT (review of #1297); one reached by Tab, or in a dialog, keeps its Enter', () => {
    inMain()
    const onButton = target.closest
    const chip = { closest: (q: string) => (q.startsWith('button') ? chip : null) }
    const pointerDown = (t: unknown): void => { for (const f of listeners.get('pointerdown:capture') ?? []) f({ target: t }) }
    try {
      target.closest = ((q: string) => (q.startsWith('button') ? chip : null)) as typeof target.closest
      // Focused by a click (the CHAT chip, a panel title): Enter is the CHAT's.
      pointerDown(chip)
      useChat.setState({ open: false })
      expect(press('Enter').defaultPrevented).toBe(true)
      expect(useChat.getState().open).toBe(true)
      fire('keyup', 'Enter')
      // The same control under a dialog keeps its Enter.
      useChat.setState({ open: false })
      const off = registerEscape('modal', () => {})
      expect(press('Enter').defaultPrevented).toBe(false)
      off()
      expect(useChat.getState().open).toBe(false)
      fire('keyup', 'Enter')
      // Tab moves the focus by keyboard: the control it reaches keeps its Enter, no CHAT.
      fire('keydown', 'Tab')
      fire('keyup', 'Tab')
      useChat.setState({ open: false })
      expect(press('Enter').defaultPrevented).toBe(false)
      expect(useChat.getState().open).toBe(false)
      fire('keyup', 'Enter')
      // Another control than the one clicked (focus moved by keyboard some other way) keeps its Enter too.
      pointerDown(chip)
      const other = { closest: (q: string) => (q.startsWith('button') ? other : null) }
      target.closest = ((q: string) => (q.startsWith('button') ? other : null)) as typeof target.closest
      expect(press('Enter').defaultPrevented).toBe(false)
      expect(useChat.getState().open).toBe(false)
      fire('keyup', 'Enter')
    } finally { target.closest = onButton; useChat.setState({ open: false }) }
  })

  it('Space held for a hop, then Enter into the CHAT line: the held Space\'s repeats type nothing there (review of #1297)', () => {
    inMain()
    letGo()
    S().moveCursor(moveDirection(S().axes(), 'right'))
    press('Space')
    expect(useHopHold.getState().phase).toBe('holding')
    useChat.setState({ open: false })
    press('Enter')
    expect(useChat.getState().open).toBe(true)
    fire('keyup', 'Enter')
    const prev = target.tagName
    target.tagName = 'INPUT'
    try {
      // The caret is in the line now: the held Space's repeats come from the field, and are swallowed.
      for (let i = 0; i < 3; i++) expect(fire('keydown', 'Space', true).defaultPrevented, `repeat ${i}`).toBe(true)
      fire('keyup', 'Space')
      // Up again: a Space typed in the line is the field's, repeats and all.
      expect(fire('keydown', 'Space').defaultPrevented).toBe(false)
      expect(fire('keydown', 'Space', true).defaultPrevented).toBe(false)
      fire('keyup', 'Space')
    } finally { target.tagName = prev; useChat.setState({ open: false }) }
  })

  it('Shift+Space from rest commits at once: its Shift flies nothing, a fly still coasting stops, the cursor stays', async () => {
    inMain()
    letGo()
    S().moveCursor(moveDirection(S().axes(), 'right'))
    const aimed = { ...S().cursor }
    vi.mocked(postProof).mockClear()
    const stopped = vi.fn()
    setFlyStopper(stopped)
    try {
      // A real keyboard: Shift goes down first (nothing in VIEW now), then Space with Shift held.
      fire('keydown', 'ShiftLeft', false, true)
      expect(useViewFly.getState().key).toBe(0)
      fire('keydown', 'Space', false, true)
      await new Promise((r) => setTimeout(r, 0))
      expect(useHopHold.getState().phase).toBe('done')
      expect(vi.mocked(postProof)).toHaveBeenCalledTimes(1)
      expect((vi.mocked(postProof).mock.calls[0][0] as { to: unknown }).to).toEqual(aimed)
      // The drift is stopped where it is (no landing), and the cursor has not moved.
      expect(useViewFly.getState().key).toBe(0)
      expect(stopped).toHaveBeenCalledTimes(1)
      expect(S().cursor).toEqual(aimed)
      expect(currentPadMode()).toBe('view')
    } finally {
      setFlyStopper(null)
      fire('keyup', 'Space')
      fire('keyup', 'ShiftLeft')
      S().cancel()
    }
  })

  it('Shift pressed while Space holds HOP HERE commits at once and does not fly (a real keyboard: only Space repeats while it is down)', async () => {
    inMain()
    letGo()
    S().moveCursor(moveDirection(S().axes(), 'right'))
    const aimed = { ...S().cursor }
    vi.mocked(postProof).mockClear()
    press('Space')
    fire('keydown', 'Space', true)
    fire('keydown', 'Space', true)
    expect(useHopHold.getState().phase).toBe('holding')
    fire('keydown', 'ShiftLeft', false, true)
    expect(useViewFly.getState().key).toBe(0)
    // Space's repeats now carry Shift: still only repeats, and ignored.
    fire('keydown', 'Space', true, true)
    await new Promise((r) => setTimeout(r, 0))
    expect(useHopHold.getState().phase).toBe('done')
    expect(vi.mocked(postProof)).toHaveBeenCalledTimes(1)
    expect((vi.mocked(postProof).mock.calls[0][0] as { to: unknown }).to).toEqual(aimed)
    expect(useViewFly.getState().key).toBe(0)
    expect(S().cursor).toEqual(aimed)
    fire('keyup', 'Space')
    fire('keyup', 'ShiftLeft')
    S().cancel()
  })

  it('Shift repeats after a commit do not start the back fly again (Windows and Linux repeat a held Shift)', async () => {
    inMain()
    letGo()
    S().moveCursor(moveDirection(S().axes(), 'right'))
    const aimed = { ...S().cursor }
    vi.mocked(postProof).mockClear()
    // Shift+Space from rest, then Shift held on: its repeats.
    fire('keydown', 'ShiftLeft', false, true)
    fire('keydown', 'Space', false, true)
    fire('keyup', 'Space')
    fire('keydown', 'ShiftLeft', true, true)
    fire('keydown', 'ShiftLeft', true, true)
    expect(useViewFly.getState().key).toBe(0)
    await new Promise((r) => setTimeout(r, 0))
    expect(vi.mocked(postProof)).toHaveBeenCalledTimes(1)
    expect(S().cursor).toEqual(aimed)
    fire('keyup', 'ShiftLeft')
    S().cancel()
    // Shift pressed during a Space hold, then held on: the same.
    useHopHold.setState({ phase: null })
    press('Space')
    expect(useHopHold.getState().phase).toBe('holding')
    fire('keydown', 'ShiftLeft', false, true)
    fire('keydown', 'ShiftLeft', true, true)
    fire('keydown', 'Space', true, true)
    fire('keydown', 'ShiftLeft', true, true)
    expect(useHopHold.getState().phase).toBe('done')
    expect(useViewFly.getState().key).toBe(0)
    fire('keyup', 'Space')
    fire('keyup', 'ShiftLeft')
    S().cancel()
  })

  it('Shift alone in VIEW does nothing (owner, 2026-12-04: "SHIFT doesnt have a purpose in VIEW mode anymore")', () => {
    inMain()
    letGo()
    S().moveCursor(moveDirection(S().axes(), 'right'))
    const at = { ...S().cursor }
    fire('keydown', 'ShiftLeft', false, true)
    fire('keydown', 'ShiftLeft', true, true)
    expect(useViewFly.getState()).toMatchObject({ key: 0, strafe: 0, vert: 0 })
    expect(useHopHold.getState().phase).toBeNull()
    expect(S().cursor).toEqual(at)
    expect(currentPadMode()).toBe('view')
    fire('keyup', 'ShiftLeft')
  })

  it('on the teaching list, W held then Shift flies back too: Shift with W A S D no longer rotates (owner, 2026-12-01: the arrows do)', () => {
    useTeachingList.setState({ on: true })
    try {
      S().viewHere()
      press('KeyW')
      fire('keydown', 'ShiftLeft', false, true)
      expect(useViewFly.getState().key).toBe(-1)
      fire('keyup', 'ShiftLeft')
      fire('keyup', 'KeyW')
      fire('keydown', 'ShiftLeft', false, true)
      expect(useViewFly.getState().key).toBe(-1)
      fire('keyup', 'ShiftLeft')
    } finally { useTeachingList.setState({ on: false }) }
  })

  it('on the teaching list Shift still flies back and Space forward', () => {
    useTeachingList.setState({ on: true })
    try {
      S().viewHere()
      fire('keydown', 'ShiftLeft', false, true)
      expect(useViewFly.getState().key).toBe(-1)
      fire('keyup', 'ShiftLeft')
      expect(useViewFly.getState().key).toBe(0)
      press('Space')
      expect(useViewFly.getState().key).toBe(1)
      fire('keyup', 'Space')
      expect(useViewFly.getState().key).toBe(0)
    } finally { useTeachingList.setState({ on: false }) }
  })

  it('Shift+Space under a dialog, or on your avatar, sends nothing', async () => {
    inMain()
    letGo()
    vi.mocked(postProof).mockClear()
    fire('keydown', 'Space', false, true)
    expect(useHopHold.getState()).toMatchObject({ phase: 'refused', refusal: 'home' })
    fire('keyup', 'Space')
    S().moveCursor(moveDirection(S().axes(), 'right'))
    const off = registerEscape('modal', () => {})
    fire('keydown', 'Space', false, true)
    fire('keyup', 'Space')
    off()
    await new Promise((r) => setTimeout(r, 0))
    expect(vi.mocked(postProof)).not.toHaveBeenCalled()
  })

  it('on your avatar: the reason, and nothing held', () => {
    inMain()
    letGo()
    press('Space')
    expect(useHopHold.getState()).toMatchObject({ phase: 'refused', refusal: 'home' })
    fire('keyup', 'Space')
  })
})

describe('VIEW\'s keys past the tour (owner, 2026-12-04): W A S D, R, F and C fly (2026-12-15: Space is HOP HERE, Enter the CHAT); with NUDGE open they step', () => {
  const fly = () => { const f = useViewFly.getState(); return { key: f.key, strafe: f.strafe, vert: f.vert } }
  afterEach(() => { useNudge.setState({ open: false }); for (const code of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'KeyC', 'KeyR', 'KeyF', 'Enter']) fire('keyup', code) })

  function inView(): void {
    inMain()
    letGo()
    expect(currentPadMode()).toBe('view')
    S().moveCursor(moveDirection(S().axes(), 'right'))
  }

  it('each key flies its way while held and stops on its keyup; the cursor waits', () => {
    inView()
    const at = { ...S().cursor }
    const cases: Array<[string, { key: number; strafe: number; vert: number }]> = [
      ['KeyW', { key: 1, strafe: 0, vert: 0 }],
      ['KeyS', { key: -1, strafe: 0, vert: 0 }],
      ['KeyA', { key: 0, strafe: -1, vert: 0 }],
      ['KeyD', { key: 0, strafe: 1, vert: 0 }],
      ['KeyR', { key: 0, strafe: 0, vert: 1 }],
      ['KeyF', { key: 0, strafe: 0, vert: -1 }],
      ['KeyC', { key: 0, strafe: 0, vert: -1 }],
    ]
    for (const [code, want] of cases) {
      press(code)
      expect(fly(), code).toEqual(want)
      // The keyboard's repeats add nothing.
      fire('keydown', code, true)
      expect(fly(), code).toEqual(want)
      fire('keyup', code)
      expect(fly(), code).toEqual({ key: 0, strafe: 0, vert: 0 })
    }
    expect(S().cursor).toEqual(at)
    expect(useHopHold.getState().phase).toBeNull()
  })

  it('held together they fly a diagonal, opposite keys cancel, and letting one go keeps the other', () => {
    inView()
    press('KeyW')
    press('KeyD')
    press('KeyR')
    expect(fly()).toEqual({ key: 1, strafe: 1, vert: 1 })
    press('KeyS')
    expect(fly()).toEqual({ key: 0, strafe: 1, vert: 1 })
    fire('keyup', 'KeyW')
    expect(fly()).toEqual({ key: -1, strafe: 1, vert: 1 })
    fire('keyup', 'KeyS')
    fire('keyup', 'KeyD')
    fire('keyup', 'KeyR')
    expect(fly()).toEqual({ key: 0, strafe: 0, vert: 0 })
  })

  it('Enter opens the CHAT in VIEW, as its button does, and flies, steps and hops nothing (owner, 2026-12-15: "Enter should be Chat")', () => {
    inView()
    useChat.setState({ open: false, unread: 2, focusOnOpen: false })
    const before = S().screenAxes
    const at = { ...S().cursor }
    press('Enter')
    expect(useChat.getState()).toMatchObject({ open: true, unread: 0, focusOnOpen: false })
    expect(fly()).toEqual({ key: 0, strafe: 0, vert: 0 })
    expect(useHopHold.getState().phase).toBeNull()
    expect(S().screenAxes).toBe(before)
    expect(S().cursor).toEqual(at)
    fire('keyup', 'Enter')
    // With NUDGE open Enter steps nothing either.
    useChat.setState({ open: false })
    useNudge.setState({ open: true })
    press('Enter')
    expect(S().cursor).toEqual(at)
    expect(useChat.getState().open).toBe(true)
    useChat.setState({ open: false })
  })

  it('C no longer opens the CHAT: it flies down in VIEW (owner, 2026-12-15: "C should be down")', () => {
    inView()
    useChat.setState({ open: false })
    press('KeyC')
    expect(useChat.getState().open).toBe(false)
    expect(fly()).toEqual({ key: 0, strafe: 0, vert: -1 })
    fire('keyup', 'KeyC')
    expect(fly()).toEqual({ key: 0, strafe: 0, vert: 0 })
  })

  it('a dialog up keeps its Enter: no CHAT opens behind it', () => {
    for (const where of ['main', 'view'] as const) {
      if (where === 'main') inMain()
      else inView()
      useChat.setState({ open: false })
      const off = registerEscape('modal', () => {})
      try {
        expect(press('Enter').defaultPrevented, where).toBe(false)
        expect(useChat.getState().open, where).toBe(false)
      } finally { off(); fire('keyup', 'Enter') }
    }
  })

  it('with a mouse, Enter puts the caret in the CHAT line at once; with a finger it waits for a tap (owner, 2026-12-14)', () => {
    // The stubbed window (above) with a mouse's media query: a fine pointer that hovers.
    const w = window as unknown as { matchMedia?: unknown }
    const had = w.matchMedia
    for (const where of ['main', 'view'] as const) {
      if (where === 'main') inMain()
      else inView()
      w.matchMedia = () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} })
      resetMouseLockForTests()
      setFingerInput(false)
      useChat.setState({ open: false, focusOnOpen: false })
      press('Enter')
      expect(useChat.getState(), where).toMatchObject({ open: true, focusOnOpen: true })
      fire('keyup', 'Enter')
      useChat.setState({ open: false, focusOnOpen: false })
      setFingerInput(true)
      press('Enter')
      expect(useChat.getState(), where).toMatchObject({ open: true, focusOnOpen: false })
      fire('keyup', 'Enter')
      useChat.setState({ open: false, focusOnOpen: false })
    }
    w.matchMedia = had
    resetMouseLockForTests()
    setFingerInput(false)
  })

  it('Shift+Enter opens the CHAT too, in MAIN and VIEW, and never resets the view or hops (Enter pressed while running)', () => {
    for (const where of ['main', 'view'] as const) {
      if (where === 'main') inMain()
      else inView()
      S().rotate('down')
      const view = S().view.clone()
      const down = { ...walkDown() }
      useChat.setState({ open: false, unread: 2, mentionsUnread: 1, focusOnOpen: false })
      fire('keydown', 'Enter', false, true)
      expect(useChat.getState(), where).toMatchObject({ open: true, unread: 0, mentionsUnread: 0, focusOnOpen: false })
      expect(S().view.equals(view), where).toBe(true)
      expect(walkDown(), where).toEqual(down)
      expect(useHopHold.getState().phase, where).toBeNull()
      fire('keyup', 'Enter')
      useChat.setState({ open: false })
      S().popView()
    }
  })

  it('Shift+V switches to VIEW as V does (V pressed while running), and back to MAIN', () => {
    inMain()
    fire('keydown', 'KeyV', false, true)
    expect(following()).toBe(true)
    fire('keyup', 'KeyV')
    fire('keydown', 'KeyV', false, true)
    expect(following()).toBe(false)
    expect(currentPadMode()).toBe('terrain')
    fire('keyup', 'KeyV')
  })

  it('Shift is nothing of its own: Shift with any of the six is that key, and W A S D with Shift no longer turn the view', () => {
    inView()
    fire('keydown', 'KeyR', false, true)
    expect(fly()).toEqual({ key: 0, strafe: 0, vert: 1 })
    fire('keyup', 'KeyR')
    fire('keydown', 'KeyC', false, true)
    expect(fly()).toEqual({ key: 0, strafe: 0, vert: -1 })
    fire('keyup', 'KeyC')
    const before = S().screenAxes ?? S().axes()
    fire('keydown', 'KeyA', false, true)
    expect(fly()).toEqual({ key: 0, strafe: -1, vert: 0 })
    expect(S().screenAxes ?? S().axes()).toEqual(before)
    fire('keyup', 'KeyA')
  })

  it('a key already down when VIEW\'s keys begin flies from its first repeat (W held into VIEW, D held as Shift comes up)', () => {
    inView()
    // No press seen, only the keyboard's repeats: W was down before VIEW opened.
    fire('keydown', 'KeyW', true)
    expect(fly().key).toBe(1)
    fire('keydown', 'KeyW', true)
    expect(fly().key).toBe(1)
    fire('keyup', 'KeyW')
    expect(fly().key).toBe(0)
  })

  it('Cmd (macOS sends no keyup for a key let go under it) and a hidden page let every held key go', () => {
    inView()
    press('KeyW')
    press('KeyD')
    fire('keydown', 'MetaLeft')
    expect(fly()).toEqual({ key: 0, strafe: 0, vert: 0 })
    fire('keyup', 'MetaLeft')
    press('KeyR')
    expect(fly().vert).toBe(1)
    walkMetaRelease({ code: 'KeyQ', metaKey: true })
    expect(fly()).toEqual({ key: 0, strafe: 0, vert: 0 })
    press('KeyF')
    expect(fly().vert).toBe(-1)
    clearFlyKeys()
    expect(fly()).toEqual({ key: 0, strafe: 0, vert: 0 })
  })

  it('opening NUDGE stops a held fly, and the held key neither flies nor steps until pressed again', () => {
    inView()
    press('KeyW')
    expect(fly().key).toBe(1)
    useNudge.setState({ open: true })
    expect(fly()).toEqual({ key: 0, strafe: 0, vert: 0 })
    const at = { ...S().cursor }
    fire('keydown', 'KeyW', true)
    expect(S().cursor).toEqual(at)
    expect(fly().key).toBe(0)
    fire('keyup', 'KeyW')
    press('KeyW')
    expect(S().cursor).not.toEqual(at)
  })

  it('turning SCAN on stops a held fly too', () => {
    inView()
    press('KeyD')
    expect(fly().strafe).toBe(1)
    toggleScanVisor()
    expect(fly()).toEqual({ key: 0, strafe: 0, vert: 0 })
    fire('keydown', 'KeyD', true)
    expect(fly().strafe).toBe(0)
    fire('keyup', 'KeyD')
    toggleScanVisor()
  })

  it('leaving VIEW (Tab back to MAIN) with W held lets the fly go', () => {
    inView()
    // The cursor home first: with it off you, Tab is RECALL's and VIEW stays (owner, 2026-12-27).
    press('Tab')
    expect(currentPadMode()).toBe('view')
    press('KeyW')
    expect(fly().key).toBe(1)
    press('Tab')
    expect(currentPadMode()).toBe('terrain')
    expect(fly()).toEqual({ key: 0, strafe: 0, vert: 0 })
  })

  it('W held: Tab leaves VIEW, a fly is no hop; a proof under way with the cursor away still holds it (review 2 of #1212)', () => {
    inView()
    press('KeyW')
    expect(fly().key).toBe(1)
    useCyberspace.setState({ proof: { ...S().proof, status: 'computing' } })
    const cancel = vi.fn()
    const real = S().cancel
    useCyberspace.setState({ cancel })
    try {
      press('Tab')
      expect(currentPadMode(), 'a proof under way: Tab does nothing').toBe('view')
      expect(cancel).not.toHaveBeenCalled()
      expect(S().proof.status).toBe('computing')
    } finally {
      useCyberspace.setState({ cancel: real, proof: { ...S().proof, status: 'idle' } })
    }
    expect(fly().key).toBe(1)
    press('Tab')
    expect(currentPadMode(), 'no proof, the cursor away: Tab brings it home and VIEW stays (owner, 2026-12-27)').toBe('view')
    expect(fly().key).toBe(1)
    press('Tab')
    expect(currentPadMode(), 'no proof: Tab leaves VIEW mid-fly').toBe('terrain')
    expect(fly()).toEqual({ key: 0, strafe: 0, vert: 0 })
  })

  it('a placing session in VIEW has VIEW\'s keys: W flies, NUDGE open steps the cursor, the arrows nudge, F flies down', () => {
    inView()
    useBuilder.setState({ active: true, quiet: true })
    try {
      expect(currentPadMode()).toBe('view')
      press('KeyW')
      expect(fly().key).toBe(1)
      fire('keyup', 'KeyW')
      press('KeyF')
      expect(fly().vert).toBe(-1)
      fire('keyup', 'KeyF')
      const from = { ...S().cursor }
      const r = moveDirection(S().screenAxes ?? S().axes(), 'right')
      press('ArrowRight')
      expect(S().cursor[r.axis] - from[r.axis]).toBe(BigInt(r.dir) * (1n << BigInt(S().scaleExp)))
      useNudge.setState({ open: true })
      const at = { ...S().cursor }
      press('KeyA')
      expect(S().cursor).not.toEqual(at)
      expect(fly()).toEqual({ key: 0, strafe: 0, vert: 0 })
    } finally { useBuilder.setState({ active: false, quiet: false }) }
  })

  it('Space on a dialog\'s button is the button\'s: a modal up, or the focus in a dialog, menu or tab row, and no hold starts', () => {
    inView()
    const onButton = target.closest
    try {
      // The focus on a button inside a dialog.
      target.closest = ((q: string) => (q.includes('role="dialog"') || q.startsWith('button') ? {} : null)) as typeof target.closest
      expect(press('Space').defaultPrevented).toBe(false)
      expect(useHopHold.getState().phase).toBeNull()
      // A button outside any dialog, with a modal up.
      target.closest = ((q: string) => (q.startsWith('button') ? {} : null)) as typeof target.closest
      const off = registerEscape('modal', () => {})
      expect(press('Space').defaultPrevented).toBe(false)
      off()
      expect(useHopHold.getState().phase).toBeNull()
      // No modal, no dialog: VIEW's Space, HOP HERE's hold.
      press('Space')
      expect(useHopHold.getState().phase).toBe('holding')
      expect(fly().vert).toBe(0)
    } finally { target.closest = onButton; fire('keyup', 'Space') }
  })

  it('a shard lined up in VIEW: W A S D, R, F and C move it, not the camera, a cell a press (owner, 2026-12-18)', () => {
    // "when i'm trying to place a shard in VIEW mode, my WASDRF moves the camera instead of the object in view flight
    // mode": with NUDGE shut, a placement lined up takes the keys NUDGE's open pad gives them (its six moves, the MOVE
    // card's six), so the shard moves and the view follows it.
    inView()
    useBuilder.setState({ active: true, quiet: true })
    useShards.setState({ pending: { modelId: 'x' } as never })
    try {
      expect(useNudge.getState().open).toBe(false)
      const axes = () => S().screenAxes ?? S().axes()
      for (const [code, step] of [['KeyW', 'away'], ['KeyS', 'toward'], ['KeyA', 'left'], ['KeyD', 'right'], ['KeyR', 'up'], ['KeyF', 'down'], ['KeyC', 'down']] as const) {
        const from = { ...S().cursor }
        const m = moveDirection(axes(), step)
        expect(press(code).defaultPrevented, code).toBe(true)
        expect(S().cursor[m.axis] - from[m.axis], code).toBe(BigInt(m.dir) * (1n << BigInt(S().scaleExp)))
        expect(fly(), code).toEqual({ key: 0, strafe: 0, vert: 0 })
        // Held, it steps on with the keyboard's repeat, as a held MOVE arrow does.
        const once = { ...S().cursor }
        fire('keydown', code, true)
        expect(S().cursor[m.axis] - once[m.axis], `${code} held`).toBe(BigInt(m.dir) * (1n << BigInt(S().scaleExp)))
        fire('keyup', code)
      }
      // Shift has no meaning in VIEW: Shift+W moves it as W does.
      const from = { ...S().cursor }
      fire('keydown', 'KeyW', false, true)
      expect(S().cursor).not.toEqual(from)
      expect(fly()).toEqual({ key: 0, strafe: 0, vert: 0 })
      fire('keyup', 'KeyW')
      // - and = are the deploy bar's: nothing here flies or steps on them.
      const at = { ...S().cursor }
      press('Minus')
      press('Equal')
      expect(fly()).toEqual({ key: 0, strafe: 0, vert: 0 })
      expect(S().cursor).toEqual(at)
    } finally {
      useShards.setState({ pending: null })
      useBuilder.setState({ active: false, quiet: false })
    }
  })

  it('a key flying the view when a shard lines up stops flying, and moves the shard from its next press', () => {
    inView()
    press('KeyW')
    expect(fly().key).toBe(1)
    useBuilder.setState({ active: true, quiet: true })
    useShards.setState({ pending: { modelId: 'x' } as never })
    try {
      expect(fly()).toEqual({ key: 0, strafe: 0, vert: 0 })
      // Its repeats wait for a new press (a switch stopped it).
      const at = { ...S().cursor }
      fire('keydown', 'KeyW', true)
      expect(S().cursor).toEqual(at)
      fire('keyup', 'KeyW')
      press('KeyW')
      expect(S().cursor).not.toEqual(at)
      expect(fly()).toEqual({ key: 0, strafe: 0, vert: 0 })
    } finally {
      useShards.setState({ pending: null })
      useBuilder.setState({ active: false, quiet: false })
    }
  })

  it('a portal\'s SELECT step (the cursor picking where it leads) routes the keys as placing does (owner, 2026-12-18: "It should be consistent")', () => {
    inView()
    useBuilder.setState({ active: true, quiet: true })
    useShards.setState({ pending: { modelId: 'x' } as never })
    const axes = () => S().screenAxes ?? S().axes()
    const KEYS = [['KeyW', 'away'], ['KeyS', 'toward'], ['KeyA', 'left'], ['KeyD', 'right'], ['KeyR', 'up'], ['KeyF', 'down'], ['KeyC', 'down']] as const
    // What each key does to the cursor, a press and a held repeat, and to the camera.
    const route = (): string[] => KEYS.map(([code, step]) => {
      const from = { ...S().cursor }
      const m = moveDirection(axes(), step)
      press(code)
      const one = S().cursor[m.axis] - from[m.axis]
      fire('keydown', code, true)
      const two = S().cursor[m.axis] - from[m.axis]
      const f = fly()
      fire('keyup', code)
      return `${code} ${m.axis}${one}/${two} fly ${f.key},${f.strafe},${f.vert}`
    })
    try {
      const placing = route()
      const there = { ...S().cursor }
      usePortalDraft.setState({ selecting: { at: there, plane: 0, cursor: there, buildStep: null, height: 4, heightAuto: false } } as never)
      const selecting = route()
      expect(selecting).toEqual(placing)
      // A step and a repeat each, the camera flying nothing.
      const cell = 1n << BigInt(S().scaleExp)
      const w = moveDirection(axes(), 'away')
      expect(placing[0]).toBe(`KeyW ${w.axis}${BigInt(w.dir) * cell}/${BigInt(w.dir) * 2n * cell} fly 0,0,0`)
    } finally {
      usePortalDraft.setState({ selecting: null } as never)
      useShards.setState({ pending: null })
      useBuilder.setState({ active: false, quiet: false })
    }
  })

  it('a shard lined up under a modal, a dialog or the bag: the keys move nothing behind it', () => {
    inView()
    useBuilder.setState({ active: true, quiet: true })
    useShards.setState({ pending: { modelId: 'x' } as never })
    const doc = document as unknown as { querySelector: (q: string) => unknown }
    try {
      const at = { ...S().cursor }
      const off = registerEscape('modal', () => {})
      press('KeyW')
      off()
      useTerrain.setState({ sheet: true })
      press('KeyA')
      useTerrain.setState({ sheet: false })
      doc.querySelector = (q: string) => (q.includes('aria-modal') ? {} : null)
      press('KeyR')
      doc.querySelector = () => null
      expect(S().cursor).toEqual(at)
      expect(fly()).toEqual({ key: 0, strafe: 0, vert: 0 })
      // Nothing over it: W moves it.
      fire('keyup', 'KeyW')
      press('KeyW')
      expect(S().cursor).not.toEqual(at)
    } finally {
      doc.querySelector = () => null
      useTerrain.setState({ sheet: false })
      useShards.setState({ pending: null })
      useBuilder.setState({ active: false, quiet: false })
    }
  })

  it('placing ends while a stepping key is held: the key waits for its keyup, never flying mid-hold', () => {
    inView()
    useBuilder.setState({ active: true, quiet: true })
    useShards.setState({ pending: { modelId: 'x' } as never })
    try {
      press('KeyW')
      // Placed (or canceled) with W still down.
      useShards.setState({ pending: null })
      useBuilder.setState({ active: false, quiet: false })
      const at = { ...S().cursor }
      fire('keydown', 'KeyW', true)
      expect(fly()).toEqual({ key: 0, strafe: 0, vert: 0 })
      expect(S().cursor).toEqual(at)
      fire('keyup', 'KeyW')
      press('KeyW')
      expect(fly().key).toBe(1)
    } finally {
      useShards.setState({ pending: null })
      useBuilder.setState({ active: false, quiet: false })
    }
  })

  it('nothing lined up any more: W A S D fly again, R up, F and C down (the later remaps stand)', () => {
    inView()
    useBuilder.setState({ active: true, quiet: true })
    useShards.setState({ pending: { modelId: 'x' } as never })
    useShards.setState({ pending: null })
    useBuilder.setState({ active: false, quiet: false })
    const at = { ...S().cursor }
    press('KeyW')
    expect(fly().key).toBe(1)
    fire('keyup', 'KeyW')
    press('KeyR')
    expect(fly().vert).toBe(1)
    fire('keyup', 'KeyR')
    press('KeyF')
    expect(fly().vert).toBe(-1)
    fire('keyup', 'KeyF')
    press('KeyC')
    expect(fly().vert).toBe(-1)
    fire('keyup', 'KeyC')
    expect(S().cursor).toEqual(at)
  })

  it('Space with a HUD button focused still holds HOP HERE, and its keyup is kept from the button and lets the hold go', () => {
    inView()
    const onButton = target.closest
    target.closest = ((q: string) => (q.startsWith('button') ? {} : null)) as typeof target.closest
    try {
      press('Space')
      expect(useHopHold.getState().phase).toBe('holding')
      const up = { code: 'Space', key: ' ', target, repeat: false, defaultPrevented: false, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, preventDefault() { this.defaultPrevented = true }, stopPropagation() {}, stopImmediatePropagation() {} }
      for (const f of listeners.get('keyup') ?? []) f(up)
      expect(up.defaultPrevented).toBe(true)
      expect(useHopHold.getState().phase).toBeNull()
    } finally { target.closest = onButton }
  })

  it('a lost focus lets every held key go', () => {
    inView()
    press('KeyW')
    press('KeyA')
    for (const f of listeners.get('blur') ?? []) f({})
    expect(fly()).toEqual({ key: 0, strafe: 0, vert: 0 })
  })

  it('NUDGE open: each press steps the cursor one cell (W up, S and C down, A left, D right, R into the screen, F out of it), and nothing flies', () => {
    inView()
    useNudge.setState({ open: true })
    const steps: Array<[string, 'away' | 'toward' | 'left' | 'right' | 'up' | 'down']> = [
      ['KeyW', 'up'], ['KeyS', 'down'], ['KeyA', 'left'], ['KeyD', 'right'], ['KeyR', 'away'], ['KeyF', 'toward'], ['KeyC', 'down'],
    ]
    for (const [code, name] of steps) {
      const from = { ...S().cursor }
      const d = moveDirection(S().screenAxes ?? S().axes(), name)
      press(code)
      const want = { ...from }
      want[d.axis] = from[d.axis] + BigInt(d.dir) * (1n << BigInt(S().scaleExp))
      expect(S().cursor, code).toEqual(want)
      expect(fly(), code).toEqual({ key: 0, strafe: 0, vert: 0 })
      fire('keyup', code)
    }
    // A held key steps on with the keyboard's repeat, as a held pad arrow repeats.
    const from = { ...S().cursor }
    press('KeyD')
    fire('keydown', 'KeyD', true)
    const d = moveDirection(S().screenAxes ?? S().axes(), 'right')
    expect(S().cursor[d.axis] - from[d.axis]).toBe(BigInt(d.dir) * 2n * (1n << BigInt(S().scaleExp)))
  })

  it('NUDGE open: Space holds HOP HERE and steps nothing; Enter opens the CHAT and steps nothing (owner, 2026-12-15)', () => {
    inView()
    useNudge.setState({ open: true })
    const at = { ...S().cursor }
    press('Space')
    expect(S().cursor).toEqual(at)
    expect(useHopHold.getState().phase).toBe('holding')
    fire('keyup', 'Space')
    expect(useHopHold.getState().phase).toBeNull()
    useChat.setState({ open: false })
    press('Enter')
    expect(S().cursor).toEqual(at)
    expect(useChat.getState().open).toBe(true)
    useChat.setState({ open: false })
  })

  it('NUDGE open: C steps the cursor down as S, W up; R and F are FAR and NEAR (owner, 2026-12-20)', () => {
    inView()
    useNudge.setState({ open: true })
    const axes = () => S().screenAxes ?? S().axes()
    for (const [code, twin, name] of [['KeyW', 'KeyW', 'up'], ['KeyC', 'KeyS', 'down'], ['KeyR', 'KeyR', 'away'], ['KeyF', 'KeyF', 'toward']] as const) {
      const from = { ...S().cursor }
      const d = moveDirection(axes(), name)
      press(code)
      fire('keyup', code)
      expect(S().cursor[d.axis] - from[d.axis], code).toBe(BigInt(d.dir) * (1n << BigInt(S().scaleExp)))
      const byKey = { ...S().cursor }
      useCyberspace.setState({ cursor: from })
      press(twin)
      fire('keyup', twin)
      expect(S().cursor, `${code} as ${twin}`).toEqual(byKey)
      expect(fly(), code).toEqual({ key: 0, strafe: 0, vert: 0 })
    }
  })

  it('on the teaching list R and F are still FAR and NEAR, a cell at a time', () => {
    useTeachingList.setState({ on: true })
    try {
      S().viewHere()
      for (const [code, name] of [['KeyR', 'away'], ['KeyF', 'toward']] as const) {
        const from = { ...S().cursor }
        const d = moveDirection(S().screenAxes ?? S().axes(), name)
        press(code)
        expect(S().cursor[d.axis] - from[d.axis], code).toBe(BigInt(d.dir) * (1n << BigInt(S().scaleExp)))
        expect(fly().vert, code).toBe(0)
      }
    } finally { useTeachingList.setState({ on: false }) }
  })

  it('the arrow keys step the cursor on screen, NUDGE open or shut, and never fly', () => {
    inView()
    for (const open of [false, true]) {
      useNudge.setState({ open })
      for (const [code, name] of [['ArrowUp', 'up'], ['ArrowDown', 'down'], ['ArrowLeft', 'left'], ['ArrowRight', 'right']] as const) {
        const from = { ...S().cursor }
        const d = moveDirection(S().screenAxes ?? S().axes(), name)
        press(code)
        expect(S().cursor[d.axis] - from[d.axis], code).toBe(BigInt(d.dir) * (1n << BigInt(S().scaleExp)))
        expect(fly()).toEqual({ key: 0, strafe: 0, vert: 0 })
      }
    }
  })

  it('Shift with an arrow steps the cursor as the arrow does and never turns the world (owner, 2026-12-04: Shift has no meaning in VIEW)', () => {
    inView()
    for (const [code, name] of [['ArrowUp', 'up'], ['ArrowDown', 'down'], ['ArrowLeft', 'left'], ['ArrowRight', 'right']] as const) {
      const view = S().view.clone()
      const axes = S().screenAxes ?? S().axes()
      const from = { ...S().cursor }
      const d = moveDirection(axes, name)
      fire('keydown', code, false, true)
      expect(S().cursor[d.axis] - from[d.axis], code).toBe(BigInt(d.dir) * (1n << BigInt(S().scaleExp)))
      expect(S().view.equals(view), code).toBe(true)
      expect(S().screenAxes ?? S().axes(), code).toEqual(axes)
      expect(fly()).toEqual({ key: 0, strafe: 0, vert: 0 })
      fire('keyup', code)
    }
    expect(currentPadMode()).toBe('view')
  })

  it('R and F fly up and down (owner, 2026-12-11), and step nothing; Q and E the zoom', () => {
    inView()
    const from = { ...S().cursor }
    for (const [code, vert] of [['KeyR', 1], ['KeyF', -1]] as const) {
      press(code)
      expect(fly(), code).toEqual({ key: 0, strafe: 0, vert })
      fire('keydown', code, true)
      expect(fly(), code).toEqual({ key: 0, strafe: 0, vert })
      fire('keyup', code)
      expect(fly(), code).toEqual({ key: 0, strafe: 0, vert: 0 })
    }
    expect(S().cursor).toEqual(from)
    // F held with C, one down, not two; R with F cancel, as R with C.
    press('KeyC'); press('KeyF')
    expect(fly().vert).toBe(-1)
    fire('keyup', 'KeyC')
    expect(fly().vert).toBe(-1)
    press('KeyR')
    expect(fly().vert).toBe(0)
    fire('keyup', 'KeyR'); fire('keyup', 'KeyF')
    expect(fly().vert).toBe(0)
    const z = S().scaleExp
    press('KeyQ')
    expect(S().scaleExp).toBe(z + 1)
    press('KeyE')
    expect(S().scaleExp).toBe(z)
  })

  it('Space held hops (the bar); let go early, nothing is sent', async () => {
    inView()
    vi.mocked(postProof).mockClear()
    press('Space')
    expect(useHopHold.getState().phase).toBe('holding')
    fire('keyup', 'Space')
    expect(useHopHold.getState().phase).toBeNull()
    expect(vi.mocked(postProof)).not.toHaveBeenCalled()
  })

  it('keys typed in the chat or a field are the field\'s: nothing flies or steps', () => {
    inView()
    const at = { ...S().cursor }
    const was = target.tagName
    useChat.setState({ open: false })
    for (const tag of ['INPUT', 'TEXTAREA']) {
      target.tagName = tag
      try {
        for (const code of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'KeyC', 'KeyR', 'KeyF', 'ArrowUp']) press(code)
        expect(fly()).toEqual({ key: 0, strafe: 0, vert: 0 })
        expect(S().cursor).toEqual(at)
        expect(useHopHold.getState().phase, tag).toBeNull()
        // Enter in a field is the field's (the chat's send): never prevented, no CHAT toggled.
        expect(press('Enter').defaultPrevented, tag).toBe(false)
        expect(useChat.getState().open, tag).toBe(false)
      } finally { target.tagName = was }
    }
  })

  it('SCAN past the tour has VIEW\'s keys (W flies, F flies down), and Space still scans', () => {
    inView()
    toggleScanVisor()
    expect(currentPadMode()).toBe('scan')
    const from = { ...S().cursor }
    press('KeyW')
    expect(fly().key).toBe(1)
    expect(S().cursor).toEqual(from)
    fire('keyup', 'KeyW')
    press('KeyF')
    expect(fly().vert).toBe(-1)
    fire('keyup', 'KeyF')
    press('Space')
    expect(fly().vert).toBe(0)
    fire('keyup', 'Space')
    expect(useHopHold.getState().phase, 'SCAN keeps Space: no HOP HERE').toBeNull()
    // R, F and C fly up and down there too: screen-up and screen-down, while Space keeps its scan.
    press('KeyR')
    expect(fly().vert).toBe(1)
    fire('keyup', 'KeyR')
    press('KeyF')
    expect(fly().vert).toBe(-1)
    fire('keyup', 'KeyF')
    press('KeyC')
    expect(fly().vert).toBe(-1)
    fire('keyup', 'KeyC')
    toggleScanVisor()
  })
})

describe('E in GO', () => {
  /** How many places are asked for while `f` runs. */
  function placed(f: () => void): number {
    let n = 0, held: typeof terrainInput.action = null
    Object.defineProperty(terrainInput, 'action', { configurable: true, enumerable: true, get: () => held, set: (a: typeof terrainInput.action) => { held = a; if (a?.kind === 'place') { expect(a.at).toBeNull(); n++ } } })
    try { f() } finally { Object.defineProperty(terrainInput, 'action', { configurable: true, enumerable: true, writable: true, value: null }) }
    return n
  }

  it('places once, where you look; held down it places no more; with NUDGE open it places nothing (owner, 2026-12-15)', () => {
    inMain()
    const stop = terrainKeys(window)
    try {
      expect(placed(() => press('KeyE'))).toBe(1)
      expect(placed(() => { for (let i = 0; i < 4; i++) fire('keydown', 'KeyE', true); fire('keyup', 'KeyE') })).toBe(0)
      useNudge.setState({ open: true })
      expect(placed(() => { press('KeyE'); fire('keyup', 'KeyE') })).toBe(0)
      useNudge.setState({ open: false })
      expect(placed(() => press('KeyE'))).toBe(1)
    } finally { useNudge.setState({ open: false }); stop() }
  })

  it('with the Voidsiren in hand it raises it, and lowers it again, and never places; not while NUDGE is open, nor held down', () => {
    inMain()
    const stop = terrainKeys(window), before = useTerrain.getState().inventory
    try {
      useTerrain.setState({ inventory: { ...before, hotbar: before.hotbar.map((id, i) => (i === before.slot ? VOIDSIREN_ID : id)) } })
      voidsirenReady(true)
      expect(placed(() => {
        press('KeyE')
        expect(voidsirenPlaying()).toBe(true)
        fire('keydown', 'KeyE', true)
        expect(voidsirenPlaying()).toBe(true)
        press('KeyE')
        expect(voidsirenPlaying()).toBe(false)
        useNudge.setState({ open: true })
        press('KeyE')
        expect(voidsirenPlaying()).toBe(false)
      })).toBe(0)
    } finally { useNudge.setState({ open: false }); voidsirenReady(false); useTerrain.setState({ inventory: before }); stop() }
  })
})

describe('the keys behind you in VIEW (owner, 2026-12-21): the walk\'s, and none of the tools\'', () => {
  it('W walks and lets go, Z is gravity, and F, G, E and Q\'s mining do nothing; V is first person again', () => {
    inMain()
    const stop = terrainKeys(window)
    try {
      press('KeyV')
      expect(following()).toBe(true)
      press('KeyW')
      expect(holding()).toBe(true)
      fire('keyup', 'KeyW')
      expect(holding()).toBe(false)
      // Hard, or gravity turns itself straight back off: nothing catches you in this test's empty world.
      const hard = useWalk.getState().hardGravity
      useWalk.getState().setHardGravity(true)
      const gravity = useWalk.getState().gravity
      press('KeyZ')
      expect(useWalk.getState().gravity).toBe(!gravity)
      press('KeyZ')
      expect(useWalk.getState().gravity).toBe(gravity)
      useWalk.getState().setHardGravity(hard)
      terrainInput.action = null
      for (const code of ['KeyF', 'KeyG', 'KeyE']) { press(code); fire('keyup', code) }
      expect(terrainInput.action).toBeNull()
      expect(useSmashHold.getState().since).toBeNull()
      expect(useSurveyHold.getState().since).toBeNull()
      expect(following()).toBe(true)
      press('KeyV')
      expect(following()).toBe(false)
    } finally { stop() }
  })

  it('an arrow lets go of you and steps the cursor; Q lets go and zooms out one; Escape is first person', () => {
    const stop = terrainKeys(window)
    try {
      inMain()
      press('KeyV')
      press('ArrowRight')
      expect(currentPadMode()).toBe('view')
      expect(S().cursor).not.toEqual(S().position)
      // RECALL with the cursor off you brings it home and VIEW stays (owner, 2026-12-27); again, behind you.
      press('KeyV')
      expect(currentPadMode()).toBe('view')
      expect(S().cursor).toEqual(S().position)
      press('KeyV')
      expect(following()).toBe(true)
      press('KeyQ')
      expect(currentPadMode()).toBe('view')
      expect(S().scaleExp).toBe(1)
      press('KeyV')
      press('Escape')
      expect(following()).toBe(false)
      expect(currentPadMode()).toBe('terrain')
    } finally { stop() }
  })

  it('on the way back into your eye F, G, E and Q do nothing yet, W walks, and they work once it is home (review of #1396)', () => {
    inMain()
    const stop = terrainKeys(window)
    try {
      press('KeyV')
      useFollowView.setState({ away: true })
      press('KeyV')
      expect(following()).toBe(false)
      terrainInput.action = null
      for (const code of ['KeyF', 'KeyG', 'KeyE', 'KeyQ']) { press(code); fire('keyup', code) }
      expect(terrainInput.action).toBeNull()
      expect(useSmashHold.getState().since).toBeNull()
      expect(useSurveyHold.getState().since).toBeNull()
      expect(currentPadMode()).toBe('terrain')
      press('KeyW')
      expect(holding()).toBe(true)
      fire('keyup', 'KeyW')
      useFollowView.setState({ away: false })
      press('KeyQ')
      expect(terrainInput.action).toMatchObject({ kind: 'mine' })
      terrainInput.action = null
    } finally { useFollowView.setState({ away: false }); stop() }
  })

  it('G closes an open survey card, and G with Space opens SAVED CHUNKS, from behind too', () => {
    inMain()
    const stop = terrainKeys(window)
    try {
      press('KeyV')
      useSurveyCard.setState({ open: 'a' } as never)
      press('KeyG'); fire('keyup', 'KeyG')
      expect(useSurveyCard.getState().open).toBeNull()
      expect(following()).toBe(true)
      fire('keydown', 'KeyG'); fire('keydown', 'Space')
      expect(useSavedChunksUi.getState().open).toBe(true)
      fire('keyup', 'Space'); fire('keyup', 'KeyG')
      expect(useSurveyHold.getState().since).toBeNull()
    } finally { useSavedChunksUi.setState({ open: false }); stop() }
  })
})

describe('N: SCAN, a visor of VIEW\'s', () => {
  it('from MAIN opens VIEW with SCAN on; in VIEW turns it off and on; VIEW again from SCAN is MAIN', () => {
    inMain()
    press('KeyN')
    expect(currentPadMode()).toBe('scan')
    expect(S().viewing()).toBe(true)
    press('KeyN')
    expect(currentPadMode()).toBe('view')
    press('KeyN')
    expect(currentPadMode()).toBe('scan')
    press('KeyV')
    expect(currentPadMode()).toBe('terrain')
    expect(useScan.getState().active).toBe(false)
  })

  it('Tab and the lit VIEW from SCAN go to MAIN too', () => {
    inMain()
    toggleScanVisor()
    expect(currentPadMode()).toBe('scan')
    press('Tab')
    expect(currentPadMode()).toBe('terrain')
    toggleScanVisor()
    expect(pressView()).toBe('terrain')
  })
})

describe('H, Y: nothing; B: BUILD, the bag on MAKE; T: SAVED', () => {
  // Owner, 2026-12-12: "Y and H don't actually do anything useful, so we can unmap those".
  it('H and Y in MAIN do nothing: no toast, no mode change', () => {
    inMain()
    for (const code of ['KeyH', 'KeyY']) {
      useToast.setState({ toast: null })
      const e = press(code)
      expect(currentPadMode(), code).toBe('terrain')
      expect(useToast.getState().toast, code).toBeNull()
      expect(e.defaultPrevented, code).toBe(false)
    }
  })

  it('B in MAIN opens the bag on MAKE, no toast, and MAIN stays (unified BAG plan, PR 6)', () => {
    inMain()
    useToast.setState({ toast: null })
    press('KeyB')
    expect(currentPadMode()).toBe('terrain')
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState().tab).toBe('make')
    expect(useToast.getState().toast).toBeNull()
    useTerrain.getState().setSheet(false)
  })

  it('in VIEW: H and Y do nothing and VIEW stays; B opens the bag on MAKE; T opens and shuts SAVED, says nothing, and VIEW stays (owner, 2026-12-03)', () => {
    inMain()
    letGo()
    for (const code of ['KeyH', 'KeyY']) {
      useToast.setState({ toast: null })
      press(code)
      expect(currentPadMode()).toBe('view')
      expect(useToast.getState().toast).toBeNull()
    }
    useToast.setState({ toast: null })
    press('KeyB')
    expect(currentPadMode()).toBe('view')
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState().tab).toBe('make')
    expect(useToast.getState().toast).toBeNull()
    useTerrain.getState().setSheet(false)
    useToast.setState({ toast: null })
    press('KeyT')
    expect(useSavedChunksUi.getState().open).toBe(true)
    expect(currentPadMode()).toBe('view')
    expect(useToast.getState().toast).toBeNull()
    // A held T goes once.
    fire('keydown', 'KeyT', true)
    expect(useSavedChunksUi.getState().open).toBe(true)
    press('KeyT')
    expect(useSavedChunksUi.getState().open).toBe(false)
    expect(currentPadMode()).toBe('view')
  })

  it('T in MAIN: SAVED open, then shut, no answer and no mode change; the old TERRAIN answer is gone', () => {
    inMain()
    press('KeyT')
    expect(useSavedChunksUi.getState().open).toBe(true)
    expect(currentPadMode()).toBe('terrain')
    expect(useToast.getState().toast).toBeNull()
    press('KeyT')
    expect(useSavedChunksUi.getState().open).toBe(false)
    expect(currentPadMode()).toBe('terrain')
  })

  // The owner, 2026-12-03: "all the keyboard shortcuts still activate them". Whatever mode the pad is caught in (the
  // old HOP for a moment, WALK left by a portal, a BUILD from before the tour ended), no key past the tour opens HOP,
  // BUILD, SCAN or WALK as a mode.
  it.each([
    ['the old HOP', () => { /* placeSpawn leaves HOP at your head */ }, 'hop'],
    ['WALK', () => { useWalk.getState().enter() }, 'walk'],
    ['a BUILD from before', () => { useBuilder.setState({ active: true, quiet: false }) }, 'build'],
  ] as const)('from %s: B, N, H and Y never open an old mode', (_name, into, mode) => {
    into()
    expect(currentPadMode()).toBe(mode)
    for (const code of ['KeyB', 'KeyN', 'KeyH', 'KeyY']) {
      press(code)
      const now = currentPadMode()
      expect(['terrain', 'view', mode], `${code} from ${mode} went to ${now}`).toContain(now)
      expect(useBuilder.getState().active && !useBuilder.getState().quiet && mode !== 'build').toBe(false)
      expect(useScan.getState().active).toBe(false)
      // B opens the bag on MAKE (never a mode): shut again for the next key.
      if (useTerrain.getState().sheet) useTerrain.getState().setSheet(false)
    }
  })

  it('T from the old HOP or WALK is MAIN, SAVED shut', () => {
    // Caught in the old HOP or WALK: TERRAIN off, whatever the last test left.
    useTerrain.setState({ active: false })
    expect(['hop', 'walk']).toContain(currentPadMode())
    press('KeyT')
    expect(currentPadMode()).toBe('terrain')
    expect(useSavedChunksUi.getState().open).toBe(false)
  })

})

describe('TERRAIN\'s own keys in MAIN (terrainKeys): T and Escape never leave MAIN', () => {
  // Review of #1093: TERRAIN's handler hears T and Escape first (capture), and its way back (leaveTerrain) went to
  // the old HOP, where Space committed on a tap. Past the tour T is left to the rest (it is to open SAVED) and Escape
  // stays in MAIN.
  it('T is not taken by TERRAIN past the tour: one press opens SAVED once (never open and shut), MAIN stays, nothing is said', () => {
    inMain()
    const stop = terrainKeys(window as unknown as EventTarget)
    try {
      press('KeyT')
      expect(currentPadMode()).toBe('terrain')
      expect(useSavedChunksUi.getState().open).toBe(true)
      expect(useToast.getState().toast).toBeNull()
      fire('keydown', 'KeyT', true)
      expect(useSavedChunksUi.getState().open).toBe(true)
      press('KeyT')
      expect(useSavedChunksUi.getState().open).toBe(false)
      expect(currentPadMode()).toBe('terrain')
      // While a blueprint records, T is still the RECORD strip's BACK (the strip prints T), never SAVED.
      useBlueprintTool.getState().set({ capturing: true })
      press('KeyT')
      expect(useBlueprintTool.getState().capturing).toBe(false)
      expect(useSavedChunksUi.getState().open).toBe(false)
    } finally { stop(); closeSavedChunks(); useBlueprintTool.getState().set({ capturing: false, open: false }) }
  })

  // Owner, 2026-12-12: "F is already DOWN. We should make a rapid F-double-tap turn on gravity. While gravity is on, a
  // double tap turns it off again. While gravity is on, pressing F does nothing. C can be remapped to open the Chat.
  // Remap R to smash. Remap Q to take block again." Then 2026-12-15: "F should be smash. C should be down. R -
  // unmapped. Enter should be Chat." The double press went with down to C.
  it('MAIN (GO), gravity off: Space up, C down; F held is SMASH (a swing at nothing here) and steps nothing; R does nothing; Q mines; Enter opens the CHAT', () => {
    inMain()
    useWalk.getState().setGravity(false)
    resetDownPresses()
    const stop = terrainKeys(window as unknown as EventTarget)
    const at = (): string => { const c = S().cursor; return `${c.x},${c.y},${c.z}` }
    const tap = (code: string): string => { press(code); fire('keyup', code); return at() }
    const now = vi.spyOn(performance, 'now')
    let t = 10_000
    const later = (): void => { t += 1_000; now.mockReturnValue(t) }
    try {
      later()
      const home = at()
      const up = tap('Space')
      expect(up).not.toBe(home)
      later()
      expect(tap('KeyC'), 'C steps down, back home').toBe(home)
      // F held: SMASH, as R was. Nothing under the cross in a test: its swing at nothing (lib/blueprint/smashRun.ts), with
      // the Hammer in hand (owner, 2026-12-26: SMASH needs the Hammer or the Compiler).
      useSmashHold.setState({ since: null, target: null, swingAt: null })
      { const inv = withHammer(useTerrain.getState().inventory); useTerrain.setState({ inventory: { ...inv, slot: inv.hotbar.indexOf(HAMMER_ID) } }) }
      later()
      press('KeyF')
      expect(useSmashHold.getState().swingAt, 'F swings').not.toBeNull()
      fire('keyup', 'KeyF')
      expect(at(), 'F steps nothing').toBe(home)
      // R: nothing at all now, no swing and no step.
      useSmashHold.setState({ since: null, target: null, swingAt: null })
      later()
      press('KeyR')
      expect(useSmashHold.getState().swingAt, 'R swings nothing').toBeNull()
      expect(useSmashHold.getState().since, 'R holds nothing').toBeNull()
      fire('keyup', 'KeyR')
      expect(at(), 'R steps nothing').toBe(home)
      // Q mines again (owner, 2026-12-12: "Remap Q to take block again").
      terrainInput.action = null
      press('KeyQ')
      expect((terrainInput.action as { kind: string } | null)?.kind).toBe('mine')
      fire('keyup', 'KeyQ')
      terrainInput.action = null
      // Enter: the CHAT, as its button opens it; no step. C no longer opens it.
      useChat.setState({ open: false, unread: 3, mentionsUnread: 1 })
      press('Enter')
      expect(useChat.getState()).toMatchObject({ open: true, unread: 0, mentionsUnread: 0, focusOnOpen: false })
      fire('keyup', 'Enter')
      expect(at(), 'Enter steps nothing').toBe(home)
      expect(useHopHold.getState().phase, 'Enter holds no HOP HERE').toBeNull()
      // While a blueprint records, F is still SMASH, and the RECORD strip's button the only way to record.
      useBlueprintTool.getState().set({ capturing: true })
      const before = useBlueprintTool.getState()
      later()
      expect(tap('KeyF')).toBe(home)
      expect(useBlueprintTool.getState()).toEqual(before)
      expect(currentPadMode()).toBe('terrain')
    } finally {
      now.mockRestore(); stop(); terrainInput.action = null; useChat.setState({ open: false })
      useBlueprintTool.getState().set({ capturing: false, open: false }); useSmashHold.setState({ since: null, target: null, swingAt: null })
    }
  })

  it('MAIN (GO): a quick double C turns gravity on; under gravity one C does nothing and a quick double C turns it off', () => {
    inMain()
    useWalk.getState().setGravity(false)
    // No floor in a test: Hard Mode Gravity keeps gravity on over nothing, so what the keys set is what is read.
    const hard = useWalk.getState().hardGravity
    useWalk.getState().setHardGravity(true)
    resetDownPresses()
    const at = (): string => { const c = S().cursor; return `${c.x},${c.y},${c.z}` }
    const now = vi.spyOn(performance, 'now')
    const tapAt = (ms: number): void => { now.mockReturnValue(ms); press('KeyC'); fire('keyup', 'KeyC') }
    try {
      const home = at()
      // Two C, DOUBLE_PRESS_MS apart and more: two steps down, gravity stays off.
      tapAt(20_000)
      const one = at()
      expect(one).not.toBe(home)
      tapAt(20_000 + DOUBLE_PRESS_MS + 1)
      expect(at()).not.toBe(one)
      expect(useWalk.getState().gravity).toBe(false)
      // A quick double C: the first steps, the second turns gravity on instead of stepping.
      tapAt(30_000)
      const before = at()
      tapAt(30_000 + 200)
      expect(useWalk.getState().gravity).toBe(true)
      expect(at()).toBe(before)
      // A third tap just after is ignored (no half of a double press that would turn it straight off).
      tapAt(30_000 + 300)
      expect(useWalk.getState().gravity).toBe(true)
      // Under gravity one C does nothing.
      tapAt(40_000)
      expect(useWalk.getState().gravity).toBe(true)
      // Space between two C breaks the double press, as JUMP between two DOWN.
      now.mockReturnValue(40_100); press('Space'); fire('keyup', 'Space')
      tapAt(40_200)
      expect(useWalk.getState().gravity).toBe(true)
      // A quick double C turns it off again.
      tapAt(50_000)
      tapAt(50_000 + 200)
      expect(useWalk.getState().gravity).toBe(false)
    } finally { now.mockRestore(); useWalk.getState().setGravity(false); useWalk.getState().setHardGravity(hard); resetDownPresses() }
  })

  it('C, Z, C inside DOUBLE_PRESS_MS: Z breaks the double press, as Space does, so gravity stays on (review of #1263)', () => {
    inMain()
    useWalk.getState().setGravity(false)
    const hard = useWalk.getState().hardGravity
    useWalk.getState().setHardGravity(true)
    resetDownPresses()
    const now = vi.spyOn(performance, 'now')
    const tapAt = (ms: number, code: string): void => { now.mockReturnValue(ms); press(code); fire('keyup', code) }
    try {
      tapAt(60_000, 'KeyC')
      tapAt(60_100, 'KeyZ')
      expect(useWalk.getState().gravity, 'Z turns gravity on').toBe(true)
      tapAt(60_200, 'KeyC')
      expect(useWalk.getState().gravity, 'the second C is a single C under gravity').toBe(true)
    } finally { now.mockRestore(); useWalk.getState().setGravity(false); useWalk.getState().setHardGravity(hard); resetDownPresses() }
  })

  // Review of #1263 (blocker): with the workshop open over MAIN, TERRAIN's keys (heard first, capture) took R, F, Q, E,
  // G and 1 to 6 from the bench, and R (F since 2026-12-15) started a SMASH hold on the block behind it.
  it('the workshop open over MAIN: R, F, Q, E, G and 1 to 6 reach the bench, nothing of TERRAIN starts, and Esc closes the workshop', () => {
    inMain()
    const stop = terrainKeys(window as unknown as EventTarget)
    // The bench listens on the window, bubbling (workshop/Bench.tsx).
    const bench: string[] = []
    const onBench: Listener = (e) => { bench.push((e as { code: string }).code) }
    if (!listeners.has('keydown')) listeners.set('keydown', new Set())
    listeners.get('keydown')!.add(onBench)
    // The workshop's own Esc (workshop/Workshop.tsx useEscape).
    const unEsc = registerEscape('modal', () => useWorkshop.setState({ open: false }))
    useSmashHold.setState({ since: null, target: null, swingAt: null })
    terrainInput.action = null
    const slot = useTerrain.getState().inventory.slot
    useWorkshop.setState({ open: true })
    try {
      const codes = ['KeyR', 'KeyF', 'KeyQ', 'KeyE', 'KeyG', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6']
      for (const code of codes) {
        const e = press(code)
        expect(e.defaultPrevented, code).toBe(false)
        fire('keyup', code)
      }
      expect(bench).toEqual(codes)
      expect(useSmashHold.getState().swingAt, 'no SMASH swing').toBeNull()
      expect(useSmashHold.getState().since, 'no SMASH hold').toBeNull()
      expect(useSurveyHold.getState().since, 'no SURVEY hold').toBeNull()
      expect(terrainInput.action, 'nothing mined or placed').toBeNull()
      expect(useTerrain.getState().inventory.slot, 'the hotbar slot stays').toBe(slot)
      press('Escape')
      expect(useWorkshop.getState().open, 'Esc closes the workshop').toBe(false)
      expect(currentPadMode()).toBe('terrain')
    } finally {
      stop(); unEsc(); listeners.get('keydown')?.delete(onBench); useWorkshop.setState({ open: false })
      terrainInput.action = null; useSmashHold.setState({ since: null, target: null, swingAt: null })
    }
  })

  it('in a game F starts no SMASH, and R, Q, E and G nothing of TERRAIN\'s', () => {
    inMain()
    const stop = terrainKeys(window as unknown as EventTarget)
    useSmashHold.setState({ since: null, target: null, swingAt: null })
    terrainInput.action = null
    useGame.setState({ session: {} as unknown as GameState['session'] })
    try {
      for (const code of ['KeyF', 'KeyR', 'KeyQ', 'KeyE', 'KeyG']) { press(code); fire('keyup', code) }
      expect(useSmashHold.getState().swingAt).toBeNull()
      expect(useSmashHold.getState().since).toBeNull()
      expect(useSurveyHold.getState().since).toBeNull()
      expect(terrainInput.action).toBeNull()
    } finally {
      useGame.setState({ session: null }); stop()
      terrainInput.action = null; useSmashHold.setState({ since: null, target: null, swingAt: null })
    }
  })

  it('Escape with nothing to close stays in MAIN, with no answer and no HOP', () => {
    inMain()
    const stop = terrainKeys(window as unknown as EventTarget)
    try {
      press('Escape')
      press('Escape')
      expect(currentPadMode()).toBe('terrain')
      expect(useToast.getState().toast).toBeNull()
    } finally { stop() }
  })
})

describe('MAIN reached another way', () => {
  it('switchMode still lands where it is asked (the tour and /demo keep their list)', () => {
    switchMode('view')
    expect(currentPadMode()).toBe('view')
  })
})

describe('Y opens the OPEN chip\'s shard past the tour (owner, 2026-12-14: "let\'s do Y to open the shard chip toast")', () => {
  const opened: Array<string | null> = []
  let selectSecret: ((key: string | null) => void) | null = null
  // The chip drawn, as App draws it in the stack: Y acts only on a chip you can see (offerChipDrawn).
  let line: Mounted | null = null
  const offer = async (key: string, name: string): Promise<void> => { offerShard(key, name); await settled() }
  let secretByEvent: ReturnType<typeof useShards.getState>['secretByEvent'] | null = null
  beforeEach(async () => {
    opened.length = 0
    selectSecret = useShards.getState().selectSecret
    secretByEvent = useShards.getState().secretByEvent
    // The offered shards stand in the world, so the chip keeps them (a shard gone takes its chip with it).
    useShards.setState({
      selectSecret: (k: string | null) => { opened.push(k) },
      secretByEvent: ((k: string) => (k === 'tower' || k === 'arch' ? { key: k } : null)) as unknown as typeof secretByEvent & object,
    })
    line = await mount(createElement(ShardOfferLine))
  })
  afterEach(async () => {
    await line?.unmount()
    line = null
    useShards.setState({ selectSecret: selectSecret!, secretByEvent: secretByEvent! })
    useShardOffer.setState({ offer: null })
    useTutorial.setState({ active: false })
  })

  it('in VIEW with VIEW\'s bar on the Escape stack (FocusBar mounted; review of #1278), Y opens it', async () => {
    inMain()
    letGo()
    expect(currentPadMode()).toBe('view')
    const bar = await mount(createElement(FocusBar))
    try {
      // VIEW's bar is a chip on the Escape stack, one that needs the pointer: Y opens the shard all the same.
      expect(topEscape()?.layer).toBe('chip')
      expect(pointerEscapeOpen()).toBe(true)
      await offer('tower', 'Tower')
      const e = press('KeyY')
      expect(e.defaultPrevented).toBe(true)
      expect(opened).toEqual(['tower'])
      expect(useShardOffer.getState().offer).toBeNull()
      fire('keyup', 'KeyY')
    } finally { await bar.unmount() }
  })

  it('in MAIN, the walk, through TERRAIN\'s keys and through the rest alike; a held Y opens once', async () => {
    inMain()
    expect(S().walking).toBe(true)
    await offer('tower', 'Tower')
    press('KeyY')
    expect(opened).toEqual(['tower'])
    fire('keyup', 'KeyY')
    const stop = terrainKeys(window as unknown as EventTarget)
    try {
      await offer('arch', 'Arch')
      const e = fire('keydown', 'KeyY') as { defaultPrevented: boolean; stopped?: boolean }
      expect(e.defaultPrevented).toBe(true)
      expect(opened).toEqual(['tower', 'arch'])
      await offer('tower', 'Tower')
      fire('keydown', 'KeyY', true)
      expect(opened).toEqual(['tower', 'arch'])
      fire('keyup', 'KeyY')
    } finally { stop() }
    expect(currentPadMode()).toBe('terrain')
  })

  it('left alone under a modal and with nothing offered; then Y is nothing, as before. The MENU open beside it, Y opens it (review of #1334)', async () => {
    inMain()
    await offer('tower', 'Tower')
    const modal = registerEscape('modal', () => {})
    expect(press('KeyY').defaultPrevented).toBe(false)
    fire('keyup', 'KeyY')
    modal()
    expect(opened).toEqual([])
    const menu = registerEscape('menu', () => {})
    expect(press('KeyY').defaultPrevented).toBe(true)
    fire('keyup', 'KeyY')
    menu()
    expect(opened).toEqual(['tower'])
    useShardOffer.setState({ offer: null })
    expect(press('KeyY').defaultPrevented).toBe(false)
    expect(currentPadMode()).toBe('terrain')
  })

  it('on the teaching list Y is not the chip\'s', async () => {
    useTeachingList.setState({ on: true })
    expect(customModesApply()).toBe(false)
    await offer('tower', 'Tower')
    const stop = terrainKeys(window as unknown as EventTarget)
    try { press('KeyY'); fire('keyup', 'KeyY') } finally { stop() }
    expect(opened).toEqual([])
    expect(useShardOffer.getState().offer).not.toBeNull()
  })
})

describe('the Enter that opens the CHAT, held (review of #1278, when it was C)', () => {
  it('with a mouse its repeats are swallowed until it comes up, so none sends the line; then Enter is Enter again', () => {
    inMain()
    const w = window as unknown as { matchMedia?: unknown }
    const had = w.matchMedia
    w.matchMedia = () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} })
    resetMouseLockForTests()
    setFingerInput(false)
    try {
      useChat.setState({ open: false, focusOnOpen: false })
      press('Enter')
      expect(useChat.getState()).toMatchObject({ open: true, focusOnOpen: true })
      // The caret is in the line now: the repeats come from the field.
      const field = { tagName: 'INPUT', closest: () => null }
      const prev = target.tagName
      target.tagName = field.tagName
      try {
        for (let i = 0; i < 3; i++) expect(fire('keydown', 'Enter', true).defaultPrevented, `repeat ${i}`).toBe(true)
        // A fresh Enter with the flag still up (macOS sends no keyup for an Enter let go with Cmd held): never swallowed.
        expect(fire('keydown', 'Enter').defaultPrevented).toBe(false)
        fire('keyup', 'Enter')
        // Up again: an Enter in the line is the field's (its send), never stopped.
        expect(fire('keydown', 'Enter').defaultPrevented).toBe(false)
        fire('keyup', 'Enter')
      } finally { target.tagName = prev }
    } finally {
      w.matchMedia = had
      resetMouseLockForTests()
      useChat.setState({ open: false, focusOnOpen: false })
    }
  })
})

describe('Y uses the portal you stand in, as USE does (owner, 2026-12-17: "need a keyboard shortcut for portals. Maybe Y again")', () => {
  const used: number[] = []
  const opened: Array<string | null> = []
  let enter: (() => Promise<void>) | null = null
  let selectSecret: ((key: string | null) => void) | null = null
  let secretByEvent: ReturnType<typeof useShards.getState>['secretByEvent'] | null = null
  // The card and the OPEN chip drawn, as App draws them: Y acts only on what you can see.
  let card: Mounted | null = null
  let line: Mounted | null = null
  const at = { x: 1n, y: 2n, z: 3n }
  const portalOffer = (label: string) => ({
    key: `portal-${label}`, portal: { at, plane: 0 as const, boxes: [] }, to: { hex: '0'.repeat(64), position: at, plane: 0 as const, label },
    from: at, fromPlane: 0 as const, distance: 12n, eta: { oneHop: true, seconds: 1 },
  })
  const offerPortal = async (label = 'Gate'): Promise<void> => { usePortals.setState({ offer: portalOffer(label) as never, entering: false }); await settled() }
  const offerShardHere = async (key: string, name: string): Promise<void> => { offerShard(key, name); await settled() }
  /** A keydown with what a real one carries beyond the harness's `fire`: a modifier, or the caret in a field. */
  function keyWith(code: string, extra: { ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; field?: boolean } = {}): { defaultPrevented: boolean } {
    const field = { tagName: 'INPUT', closest: () => ({}) }
    const e = { code, key: 'y', target: extra.field ? field : target, repeat: false, defaultPrevented: false, stopped: false, metaKey: !!extra.metaKey, ctrlKey: !!extra.ctrlKey, altKey: !!extra.altKey, shiftKey: false, preventDefault: () => { e.defaultPrevented = true }, stopImmediatePropagation: () => { e.stopped = true }, stopPropagation: () => { e.stopped = true } }
    for (const f of [...(listeners.get('keydown:capture') ?? []), ...(listeners.get('keydown') ?? [])]) { if (e.stopped) return e; f(e) }
    return e
  }
  beforeEach(async () => {
    used.length = 0
    opened.length = 0
    enter = usePortals.getState().enter
    selectSecret = useShards.getState().selectSecret
    secretByEvent = useShards.getState().secretByEvent
    usePortals.setState({ enter: async () => { used.push(used.length + 1) }, offer: null, near: null, entering: false, returnOffer: null })
    useShards.setState({
      selectSecret: (k: string | null) => { opened.push(k) },
      secretByEvent: ((k: string) => (k === 'tower' ? { key: k } : null)) as unknown as typeof secretByEvent & object,
    })
    card = await mount(createElement(PortalChip))
    line = await mount(createElement(ShardOfferLine))
  })
  afterEach(async () => {
    await card?.unmount()
    await line?.unmount()
    card = null
    line = null
    usePortals.setState({ enter: enter!, offer: null, near: null, entering: false })
    useShards.setState({ selectSecret: selectSecret!, secretByEvent: secretByEvent! })
    useShardOffer.setState({ offer: null })
    useTutorial.setState({ active: false })
  })

  it('the card says USE, with Y printed on it as a desktop keycap (hidden on touch by styles.css), and names Y as its shortcut', async () => {
    await offerPortal('Gate')
    const b = card!.all().find((h) => String(h.props.className ?? '').includes('portalbar__enter'))!
    expect(b.type).toBe('button')
    expect(textOf(b)).toBe('USEY')
    expect(b.props['aria-keyshortcuts']).toBe('Y')
    const k = card!.all().find((h) => h.type === 'kbd')!
    expect(String(k.props.className)).toBe('terrain-key terrain-key--desktop')
    expect(textOf(k)).toBe('Y')
    expect(card!.all().some((h) => textOf(h).includes('ENTER'))).toBe(false)
  })

  it('in MAIN through TERRAIN\'s keys, and in VIEW through the rest: Y goes through, once; a held Y uses it once', async () => {
    inMain()
    const stop = terrainKeys(window as unknown as EventTarget)
    try {
      await offerPortal()
      const e = fire('keydown', 'KeyY') as { defaultPrevented: boolean; stopped?: boolean }
      expect(e.defaultPrevented).toBe(true)
      expect(used).toEqual([1])
      fire('keydown', 'KeyY', true)
      fire('keydown', 'KeyY', true)
      expect(used).toEqual([1])
      fire('keyup', 'KeyY')
    } finally { stop() }
    letGo()
    expect(currentPadMode()).toBe('view')
    await offerPortal('Other')
    expect(press('KeyY').defaultPrevented).toBe(true)
    expect(used).toEqual([1, 2])
    fire('keydown', 'KeyY', true)
    expect(used).toEqual([1, 2])
    fire('keyup', 'KeyY')
  })

  it('never from a field with the caret, never with Ctrl, Cmd or Alt held, and the teaching list keeps its own Y', async () => {
    inMain()
    await offerPortal()
    const stop = terrainKeys(window as unknown as EventTarget)
    try {
      expect(keyWith('KeyY', { field: true }).defaultPrevented).toBe(false)
      for (const mod of ['ctrlKey', 'metaKey', 'altKey'] as const) keyWith('KeyY', { [mod]: true })
      expect(used).toEqual([])
    } finally { stop() }
    keyWith('KeyY', { field: true })
    keyWith('KeyY', { ctrlKey: true })
    expect(used).toEqual([])
    useTeachingList.setState({ on: true })
    expect(customModesApply()).toBe(false)
    const stop2 = terrainKeys(window as unknown as EventTarget)
    try { press('KeyY'); fire('keyup', 'KeyY') } finally { stop2() }
    expect(used).toEqual([])
  })

  it('only while the card is drawn and no modal is up: unseen, going through already, or under a modal, Y does nothing; the MENU open beside it, Y goes through', async () => {
    inMain()
    await offerPortal()
    await card?.unmount()
    card = null
    expect(press('KeyY').defaultPrevented).toBe(false)
    fire('keyup', 'KeyY')
    card = await mount(createElement(PortalChip))
    const modal = registerEscape('modal', () => {})
    expect(press('KeyY').defaultPrevented).toBe(false)
    fire('keyup', 'KeyY')
    modal()
    expect(used).toEqual([])
    // The menu leaves the card drawn, so it leaves the key too (owner, 2026-12-18, as the NEW BLUEPRINT chip's).
    const menu = registerEscape('menu', () => {})
    expect(press('KeyY').defaultPrevented).toBe(true)
    fire('keyup', 'KeyY')
    menu()
    expect(used).toEqual([1])
    used.length = 0
    usePortals.setState({ entering: true })
    await settled()
    expect(press('KeyY').defaultPrevented).toBe(false)
    fire('keyup', 'KeyY')
    expect(used).toEqual([])
  })

  it('with a shard offered too, one press does one thing: the newest offer takes it', async () => {
    inMain()
    // The portal first, then a shard clicked: Y opens the shard, and the portal waits.
    await offerPortal()
    await offerShardHere('tower', 'Tower')
    press('KeyY')
    fire('keyup', 'KeyY')
    expect(opened).toEqual(['tower'])
    expect(used).toEqual([])
    expect(usePortals.getState().offer).not.toBeNull()
    // The shard first, then the portal's card: Y goes through, and the shard stays offered.
    await offerShardHere('tower', 'Tower')
    await offerPortal('Later')
    const stop = terrainKeys(window as unknown as EventTarget)
    try {
      press('KeyY')
      fire('keyup', 'KeyY')
    } finally { stop() }
    expect(used).toEqual([1])
    expect(opened).toEqual(['tower'])
    expect(useShardOffer.getState().offer).not.toBeNull()
  })
})
