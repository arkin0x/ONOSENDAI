/**
 * nudgeScaleKey.test.tsx - X in VIEW with NUDGE open and the scale above 2^0: the scale back to 2^0 (owner, 2026-12-20:
 * "in view mode, nudge panel open - X should reset the 2^x to 2^0"), and RECALL's button reads RESET ZOOM and does the
 * same; at 2^0 X recalls the cursor to your avatar and the button reads RECALL (owner, 2026-12-31: "I want to be able to
 * press X to return the cursor to my avatar"). X is printed on that button either way, never on the 2^x, and what X had
 * to stop, a region and a placement keep theirs (store/nudgeReset.ts).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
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
    send(): void {}
    close(): void {}
    addEventListener(): void {}
    removeEventListener(): void {}
  }
})
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/relay', async (orig) => ({
  ...(await orig() as object),
  ...(await import('../../test/offlineRelay')).offlineRelay,
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../../lib/chains', async (orig) => ({
  ...(await orig<typeof import('../../lib/chains')>()),
  fetchChainEvents: vi.fn(async () => []),
  confirmChainEvents: vi.fn(async () => []),
  watchAuthor: vi.fn(() => () => {}),
}))
// Mounted with no layout (test/elementRoot.ts): the HUD's covers and guards measure nothing.
vi.mock('../../hooks/useCover', async (orig) => ({ ...(await orig<typeof import('../../hooks/useCover')>()), useCover: () => () => {}, useGuard: () => () => {} }))

import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { keyWindow, printed, tapHost, wears, type KeyWindow } from '../../test/keyWindow'
import { TouchControls } from '../TouchControls'
import { useKeyboard } from '../../hooks/useKeyboard'
import { useCyberspace } from '../../store/useCyberspace'
import { useBuilder } from '../../store/useBuilder'
import { useShards } from '../../store/useShards'
import { useScan } from '../../store/useScan'
import { useRegion } from '../../store/useRegion'
import { useNudge } from '../../store/nudge'
import { useDemo } from '../../store/useDemo'
import { following } from '../../store/followView'
import { useTerrain } from '../../store/useTerrain'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { placeSpawn } from '../../store/fixtures/placeSpawn'

const S = () => useCyberspace.getState()
const CELL = 8n
let w: KeyWindow
let on: Mounted | null = null

function Keys(): null { useKeyboard(); return null }

beforeEach(async () => {
  if (useTerrain.getState().active) await useTerrain.getState().exit()
  w = keyWindow()
  vi.stubGlobal('window', w.window)
  vi.stubGlobal('document', w.document)
  useShards.setState({ pending: null })
  useBuilder.getState().exit()
  useScan.getState().exit()
  S().clearFocus()
  // Past the tour, where VIEW has NUDGE.
  useNewcomer.setState({ record: { seen: [] } })
  await placeSpawn()
  S().cancel()
  S().viewHere()
  // Zoomed out, the cursor off your avatar, so RECALL stands and has something to bring back.
  useCyberspace.setState({ scaleExp: 3, cursor: { ...S().position, x: S().position.x + CELL } })
  useNudge.setState({ open: true })
  on = await mount(createElement('div', null, createElement(TouchControls), createElement(Keys)))
})
afterEach(async () => {
  await on?.unmount()
  on = null
  useNudge.setState({ open: false })
  useRegion.getState().exit()
  useShards.setState({ pending: null })
  useBuilder.setState({ active: false, quiet: false })
  useScan.setState({ job: null, confirm: null })
  useScan.getState().exit()
  S().clearFocus()
  vi.unstubAllGlobals()
})

const button = (cls: string): Host => on!.all().find((h) => h.type === 'button' && wears(h, cls))!
/** Where X is printed: on the 2^x, on RECALL's button, both or neither. */
const xOn = (): { scale: boolean; recall: boolean } => ({ scale: printed(button('touchpad__hub'), 'touchpad__keyhint') === 'X', recall: printed(button('touchops__cancel'), 'terrain-key') === 'X' })
/** RECALL's button's word: RECALL, RESET ZOOM, STOP or RESET (shown in VIEW's slot, for a screen reader in the STOP column). */
const word = (): string => {
  const b = button('touchops__cancel')
  const span = b.children.find((c): c is Host => typeof c !== 'string' && (wears(c, 'touchops__word') || wears(c, 'touchops__sr')))
  return span ? textOf(span) : ''
}
const away = (): boolean => S().cursor.x !== S().position.x || S().cursor.y !== S().position.y || S().cursor.z !== S().position.z

describe('X in VIEW with NUDGE open', () => {
  it('above 2^0 sets the scale back to 2^0, RECALL\'s button reading RESET ZOOM with X on it, and leaves the cursor where it is', async () => {
    expect(xOn()).toEqual({ scale: false, recall: true })
    expect(word()).toBe('RESET ZOOM')
    expect(String(button('touchops__cancel').props.title)).toBe('Reset the zoom to 2^0 (X)')
    expect(String(button('touchpad__hub').props.title)).not.toContain('(X)')
    // The 2^x still resets on a tap; so does a tap of RESET ZOOM.
    tapHost(button('touchpad__hub'))
    expect(S().scaleExp).toBe(0)
    useCyberspace.setState({ scaleExp: 3 })
    await settled()
    tapHost(button('touchops__cancel'))
    expect(S().scaleExp).toBe(0)
    expect(away()).toBe(true)
    useCyberspace.setState({ scaleExp: 3 })
    await settled()
    expect(w.key('KeyX')).toBe(true)
    expect(S().scaleExp).toBe(0)
    expect(away()).toBe(true)
    // Held: its repeats do nothing more, never RECALL (the cursor stays where it is) nor a second reset.
    w.key('KeyX', { repeat: true })
    w.key('KeyX', { repeat: true })
    expect(S().scaleExp).toBe(0)
    expect(away()).toBe(true)
    useCyberspace.setState({ scaleExp: 3 })
    w.key('KeyX', { repeat: true })
    expect(S().scaleExp).toBe(3)
  })

  it('at 2^0, X recalls the cursor to your avatar, still in VIEW, and the button reads RECALL with X on it', async () => {
    useCyberspace.setState({ scaleExp: 0 })
    await settled()
    expect(xOn()).toEqual({ scale: false, recall: true })
    expect(word()).toBe('RECALL')
    expect(String(button('touchops__cancel').props.title)).toContain('(X)')
    w.key('KeyX')
    expect(away()).toBe(false)
    expect(S().viewing()).toBe(true)
    expect(useNudge.getState().open).toBe(true)
  })

  it('NUDGE open, the cursor moved and zoomed out: X resets the zoom (RESET ZOOM), and X again recalls the cursor (RECALL)', async () => {
    // From home at 2^0, as a player starts: the cursor on the avatar.
    useCyberspace.setState({ scaleExp: 0, cursor: { ...S().position } })
    await settled()
    expect(away()).toBe(false)
    // Moved with NUDGE's keys (D steps it a cell), then zoomed out with Q.
    w.key('KeyD')
    expect(away()).toBe(true)
    w.key('KeyQ')
    w.key('KeyQ')
    await settled()
    expect(S().scaleExp).toBeGreaterThan(0)
    expect(word()).toBe('RESET ZOOM')
    expect(xOn()).toEqual({ scale: false, recall: true })
    w.key('KeyX')
    await settled()
    expect(S().scaleExp).toBe(0)
    expect(away()).toBe(true)
    expect(word()).toBe('RECALL')
    expect(xOn()).toEqual({ scale: false, recall: true })
    w.key('KeyX')
    await settled()
    expect(away()).toBe(false)
    expect(S().viewing()).toBe(true)
  })

  it('in a tour\'s VIEW with the cursor home, where RECALL\'s button is not on screen, X is printed on the 2^x and resets it', async () => {
    useDemo.setState({ active: true })
    try {
      useCyberspace.setState({ scaleExp: 3, cursor: { ...S().position } })
      await settled()
      expect(on!.all().some((h) => h.type === 'button' && wears(h, 'touchops__recall'))).toBe(false)
      expect(printed(button('touchpad__hub'), 'touchpad__keyhint')).toBe('X')
      expect(String(button('touchpad__hub').props.title)).toContain('(X)')
      w.key('KeyX')
      expect(S().scaleExp).toBe(0)
      await settled()
      expect(printed(button('touchpad__hub'), 'touchpad__keyhint')).toBe('')
    } finally {
      useDemo.setState({ active: false })
    }
  })

  it('NUDGE shut, X is RECALL again: the cursor home, still in VIEW (owner, 2026-12-27); again, you behind yourself at the controls, at their 2^0 (owner, 2026-12-21)', async () => {
    useNudge.setState({ open: false })
    await settled()
    expect(xOn()).toEqual({ scale: false, recall: true })
    w.key('KeyX')
    expect(away()).toBe(false)
    expect(following()).toBe(false)
    expect(S().viewing()).toBe(true)
    w.key('KeyX')
    expect(away()).toBe(false)
    expect(following()).toBe(true)
    expect(S().scaleExp).toBe(0)
  })

  it('a proof under way: X is STOP\'s, NUDGE open or not', async () => {
    const cancelled = vi.fn()
    const real = S().cancel
    useCyberspace.setState({ cancel: cancelled, proof: { ...S().proof, status: 'computing' } as never })
    try {
      await settled()
      expect(xOn()).toEqual({ scale: false, recall: true })
      w.key('KeyX')
      expect(cancelled).toHaveBeenCalledTimes(1)
      expect(S().scaleExp).toBe(3)
    } finally {
      useCyberspace.setState({ cancel: real, proof: { ...S().proof, status: 'idle' } as never })
    }
  })

  it('region mode keeps its X, and a scan under way is canceled before the scale is touched', async () => {
    useRegion.setState({ active: true })
    await settled()
    expect(xOn().scale).toBe(false)
    const collapse = vi.fn()
    const real = useRegion.getState().collapseToEntry
    useRegion.setState({ collapseToEntry: collapse })
    w.key('KeyX')
    expect(collapse).toHaveBeenCalledTimes(1)
    useRegion.setState({ active: false, collapseToEntry: real })
    useScan.getState().enter()
    useScan.setState({ confirm: { key: 'x', sats: 1 } as never })
    await settled()
    expect(xOn().scale).toBe(false)
    w.key('KeyX')
    expect(S().scaleExp).toBe(3)
    // Canceled: the next X is the scale's, SCAN's visor still on.
    useScan.setState({ job: null, confirm: null })
    await settled()
    expect(word()).toBe('RESET ZOOM')
    w.key('KeyX')
    expect(S().scaleExp).toBe(0)
  })

  it('something lined up in VIEW: X is the build cursor\'s way home, as before', async () => {
    useBuilder.setState({ active: true, quiet: true })
    useShards.setState({ pending: { type: 'message', text: 'hi' } as never })
    useNudge.setState({ open: true })
    await settled()
    w.key('KeyX')
    expect(S().scaleExp).toBe(3)
    expect(away()).toBe(false)
  })
})
