/**
 * buildBarActs.test.tsx: the teaching BUILD bar's buttons. Its row of makers
 * (arkinox, 2026-11-09) is one BUILD button now, which opens the BAG on MAKE
 * where the makers are (owner, 2026-12-05: "I want the Bag modal to replace
 * the BUILD overlay"; unified BAG plan, PR 6, decision 3 ruled A), with
 * TERRAIN beside it where the list lets TERRAIN through. Past the tour there
 * is no bar. Pressed through their real onClick (elementRoot.ts). No network.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

vi.mock('../../lib/relay', () => ({
  onAuthChange: () => () => {},
  signInFailed: () => false,
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../../scene/CardSpin', () => ({ CardSpin: () => null }))
vi.mock('../../scene/ShardSpin', () => ({ ShardSpin: () => null }))
// The bar's cover measures a real box.
vi.mock('../../hooks/useCover', () => ({ useCover: () => () => undefined }))

import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { useBuilder } from '../../store/useBuilder'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { useTeachingList } from '../../store/modeOrder'
import { usePlacing } from '../../store/placeSession'
import { useCyberspace } from '../../store/useCyberspace'
import { useShards, type PlacedLast } from '../../store/useShards'
import { useStash } from '../stash'
import { useTerrain } from '../../store/useTerrain'
import { bagClosed, useBagOpen } from '../../terrain/bagOpen'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { moveDirection } from '../../lib/moves'
import { useKeyboard } from '../../hooks/useKeyboard'
import { BuildBar } from '../BuildBar'

/** A message placed once: AGAIN is MAKE's now, never the bar's. */
const placedOnce = (): void => useShards.setState({ placedLast: { pending: { type: 'message', text: 'hello' } } as unknown as PlacedLast })

const acts = (bar: Mounted): Host[] => bar.all().filter((h) => h.type === 'button' && String(h.props.className).split(' ')[0] === 'buildbar__act' && !String(h.props.className).includes('buildbar__home'))
const act = (bar: Mounted, label: string): Host => acts(bar).find((h) => textOf(h) === label)!

beforeEach(() => {
  useCyberspace.setState({ live: false })
  useShards.setState({ pending: null, placedLast: null, deployStatus: 'idle' })
  useStash.getState().close()
  useBuilder.setState({ active: true })
})

afterEach(() => {
  useNewcomer.setState({ record: { seen: [] } }); useTeachingList.setState({ on: false })
  usePlacing.setState({ fromMain: false })
  useTerrain.setState({ sheet: false })
  bagClosed()
  useBuilder.setState({ quiet: false })
  if (useShards.getState().pending) useShards.getState().cancelDeploy()
  useStash.getState().close()
  useBuilder.setState({ active: false })
})

describe('the BUILD bar: one BUILD, which opens the bag on MAKE', () => {
  it('shows BUILD, then TERRAIN where TERRAIN is offered, and none of the old makers', async () => {
    placedOnce()
    const bar = await mount(<BuildBar />)
    expect(acts(bar).map(textOf)).toEqual(['BUILD', 'TERRAIN'])
    for (const old of ['OBJECT', 'MESSAGE', 'AUDIO', 'ITEM', 'CHEST', 'DOOR', 'SEED', 'BLUEPRINT', 'AGAIN']) expect(acts(bar).some((h) => textOf(h) === old)).toBe(false)
    await bar.unmount()
  })

  it('says BUILD once, on its button (no BUILD label in the header too), and every button wears the house chamfer (review of #1147)', async () => {
    useBuilder.setState({ leftAvatar: true })
    const bar = await mount(<BuildBar />)
    const head = bar.all().find((h) => h.props.className === 'buildbar__head')!
    expect(textOf(head).match(/BUILD/g)).toHaveLength(1)
    expect(bar.all().some((h) => h.props.className === 'hyperbar__label')).toBe(false)
    const buttons = bar.all().filter((h) => h.type === 'button' && /buildbar__act|buildbar__exit|explain__pill/.test(String(h.props.className)))
    expect(buttons.length).toBeGreaterThanOrEqual(4)
    for (const b of buttons) expect(String(b.props.className).split(' '), textOf(b)).toContain('chamfered')
    await bar.unmount()
    useBuilder.setState({ leftAvatar: false })
  })

  it('names BUILD by a phrase holding its word, and keeps the verbs in its tooltip; TERRAIN prints its key', async () => {
    const bar = await mount(<BuildBar />)
    const build = act(bar, 'BUILD')
    expect(String(build.props['aria-label']).toUpperCase()).toContain('BUILD')
    expect(build.props.title).toMatch(/message, an item, a chest/)
    expect(act(bar, 'TERRAIN').props.title).toMatch(/^Terrain: .*\(T\)$/)
    expect(bar.all().some((h) => h.type === 'svg' && String(h.props.className).includes('lucide-package-plus'))).toBe(true)
    await bar.unmount()
  })

  it('BUILD opens the bag on MAKE, BUILD mode still on', async () => {
    const bar = await mount(<BuildBar />)
    await bar.press(/^BUILD$/)
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState().tab).toBe('make')
    expect(useBuilder.getState().active).toBe(true)
    await bar.unmount()
  })

  it('nothing is drawn for a quiet placing session past the tour', async () => {
    useBuilder.setState({ active: true, quiet: true })
    const bar = await mount(<BuildBar />)
    expect(bar.all()).toHaveLength(0)
    await bar.unmount()
  })
})

/**
 * RETURN TO AVATAR (arkinox, 2026-11-09: "lets move "Avatar" up to the same
 * row as the exit button. Change it to "Return to Avatar" and make it
 * disappear when its inactive"). In the header beside EXIT, and only while
 * the build cursor is away from your avatar.
 */
describe('the BUILD bar: RETURN TO AVATAR beside EXIT', () => {
  const S = () => useCyberspace.getState()
  const head = (bar: Mounted): Host => bar.all().find((h) => h.props.className === 'buildbar__head')!
  // The header's buttons, its second row's RETURN TO AVATAR among them (BUILD's own row of makers left out).
  const headButtons = (bar: Mounted): string[] => head(bar).children.flatMap((c) => (typeof c !== 'string' && c.props.className === 'buildbar__row' ? c.children : [c]))
    .filter((c): c is Host => typeof c !== 'string' && c.type === 'button').map(textOf)
  const home = (bar: Mounted): Host | undefined => bar.buttons('RETURN TO AVATAR')[0]
  // A real session, as BUILD (B) opens one: the build cursor starts on your avatar. BUILD as a mode is the teaching
  // list's (the newcomer view, the tour): past the tour BUILD opens the bag on MAKE (hud/BagMake.tsx).
  const enter = async (): Promise<void> => {
    useNewcomer.setState({ record: { stage: 'newcomer', choice: 'newcomer', seen: [] } as never }); useTeachingList.setState({ on: true })
    useBuilder.getState().exit()
    S().clearFocus()
    await placeSpawn()
    useBuilder.getState().enter('build')
  }
  const away = (): void => { S().moveCursor(moveDirection(S().axes(), 'up')) }
  const realToAvatar = useBuilder.getState().toAvatar
  afterEach(() => { useBuilder.setState({ toAvatar: realToAvatar }) })
  // The test renderer hands a ref the host record itself (elementRoot.ts),
  // so a focus spy set on EXIT's record is what the bar's ref calls.
  const exitWithFocusSpy = (bar: Mounted): ReturnType<typeof vi.fn> => {
    const exit = bar.buttons(/^EXIT$/)[0] as Host & { focus?: () => void }
    const focus = vi.fn()
    exit.focus = focus
    return focus
  }

  it('is not there at all on your avatar, where it would do nothing', async () => {
    await enter()
    const bar = await mount(<BuildBar />)
    expect(useBuilder.getState().active).toBe(true)
    expect(home(bar)).toBeUndefined()
    expect(headButtons(bar)).toEqual(['EXIT'])
    await bar.unmount()
  })

  it('is in the header, just left of EXIT, when the cursor is away from your avatar', async () => {
    await enter()
    away()
    const bar = await mount(<BuildBar />)
    expect(headButtons(bar)).toEqual(['RETURN TO AVATAR', 'EXIT'])
    // The teaching list's bar: BUILD alone, no TERRAIN, which it does not teach.
    expect(acts(bar).map(textOf)).toEqual(['BUILD'])
    const b = home(bar)!
    expect(b.props.disabled).toBeFalsy()
    expect(b.props['aria-label']).toBe('Return to avatar')
    expect(b.props.title).toMatch(/^Return to avatar: .*\(X\)$/)
    await bar.unmount()
  })

  it('comes as the cursor leaves your avatar and goes once pressed, EXIT staying last', async () => {
    await enter()
    const bar = await mount(<BuildBar />)
    expect(headButtons(bar)).toEqual(['EXIT'])
    away()
    await settled()
    expect(headButtons(bar)).toEqual(['RETURN TO AVATAR', 'EXIT'])
    await bar.press('RETURN TO AVATAR')
    expect(S().cursor).toEqual(S().position)
    expect(useBuilder.getState().active).toBe(true)
    expect(headButtons(bar)).toEqual(['EXIT'])
    await bar.unmount()
  })

  // The real keyboard path: useKeyboard mounted beside the bar, listening on
  // a stand-in window, and a key pressed on a target, as the browser sends it.
  type Listener = (e: unknown) => void
  const keyboard = (): { key: (code: string, target: object) => void } => {
    const listeners = new Map<string, Set<Listener>>()
    vi.stubGlobal('window', {
      addEventListener: (t: string, f: Listener) => { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t)!.add(f) },
      removeEventListener: (t: string, f: Listener) => { listeners.get(t)?.delete(f) },
    })
    return {
      key: (code, target) => {
        const e = { code, key: code.replace(/^Key/, '').toLowerCase(), target, repeat: false, defaultPrevented: false, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, preventDefault: () => { e.defaultPrevented = true } }
        for (const f of listeners.get('keydown') ?? []) f(e)
      },
    }
  }
  function Keys(): null { useKeyboard(); return null }
  const canvas = { tagName: 'CANVAS', closest: () => null }
  const focusedOn = (h: Host): object => ({ tagName: 'BUTTON', closest: () => h })
  afterEach(() => { vi.unstubAllGlobals() })

  it('hands the focus to EXIT when pressed with the focus on it, since it leaves the screen', async () => {
    await enter()
    away()
    const bar = await mount(<BuildBar />)
    const focus = exitWithFocusSpy(bar)
    ;(home(bar)!.props.onFocus as () => void)()
    await bar.press('RETURN TO AVATAR')
    expect(home(bar)).toBeUndefined()
    expect(focus).toHaveBeenCalledTimes(1)
    await bar.unmount()
  })

  it('X with the button focused: the button goes and the focus goes to EXIT', async () => {
    const kb = keyboard()
    await enter()
    away()
    const bar = await mount(<><Keys /><BuildBar /></>)
    const focus = exitWithFocusSpy(bar)
    const b = home(bar)!
    ;(b.props.onFocus as () => void)()
    kb.key('KeyX', focusedOn(b))
    await settled()
    expect(S().cursor).toEqual(S().position)
    expect(home(bar)).toBeUndefined()
    expect(focus).toHaveBeenCalledTimes(1)
    await bar.unmount()
  })

  it('X from the canvas: the button goes and the focus is left alone', async () => {
    const kb = keyboard()
    await enter()
    away()
    const bar = await mount(<><Keys /><BuildBar /></>)
    const focus = exitWithFocusSpy(bar)
    kb.key('KeyX', canvas)
    await settled()
    expect(S().cursor).toEqual(S().position)
    expect(home(bar)).toBeUndefined()
    expect(focus).not.toHaveBeenCalled()
    await bar.unmount()
  })

  it('a focus that left the button first is not taken back to EXIT', async () => {
    const kb = keyboard()
    await enter()
    away()
    const bar = await mount(<><Keys /><BuildBar /></>)
    const focus = exitWithFocusSpy(bar)
    const b = home(bar)!
    ;(b.props.onFocus as () => void)()
    ;(b.props.onBlur as () => void)()
    kb.key('KeyX', canvas)
    await settled()
    expect(home(bar)).toBeUndefined()
    expect(focus).not.toHaveBeenCalled()
    await bar.unmount()
  })

  it('P on your avatar flips the build plane away from your head: the button comes', async () => {
    const kb = keyboard()
    await enter()
    const bar = await mount(<><Keys /><BuildBar /></>)
    expect(home(bar)).toBeUndefined()
    kb.key('KeyP', canvas)
    await settled()
    expect(useBuilder.getState().active).toBe(true)
    expect(S().cursor).toEqual(S().position)
    expect(headButtons(bar)).toEqual(['RETURN TO AVATAR', 'EXIT'])
    kb.key('KeyX', canvas)
    await settled()
    expect(home(bar)).toBeUndefined()
    await bar.unmount()
  })

  it('stays while a chain explorer mark stands with the cursor on your avatar, and pressing it clears the mark', async () => {
    await enter()
    const bar = await mount(<BuildBar />)
    expect(home(bar)).toBeUndefined()
    // A mark on an action standing where you stand (a boarding head).
    useBuilder.setState({ scrub: 0 })
    await settled()
    expect(S().cursor).toEqual(S().position)
    expect(headButtons(bar)).toEqual(['RETURN TO AVATAR', 'EXIT'])
    await bar.press('RETURN TO AVATAR')
    expect(useBuilder.getState().scrub).toBeNull()
    expect(home(bar)).toBeUndefined()
    await bar.unmount()
  })

  it('calls toAvatar when pressed', async () => {
    await enter()
    away()
    const toAvatar = vi.fn()
    useBuilder.setState({ toAvatar })
    const bar = await mount(<BuildBar />)
    await bar.press('RETURN TO AVATAR')
    expect(toAvatar).toHaveBeenCalledTimes(1)
    await bar.unmount()
  })
})
