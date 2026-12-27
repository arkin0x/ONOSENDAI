/**
 * nudgeScaleKey.test.tsx - X in VIEW with NUDGE open is the pad's 2^x: the scale back to 2^0 (owner, 2026-12-20: "in view
 * mode, nudge panel open - X should reset the 2^x to 2^0"). X is printed on whichever button it presses, the 2^x or
 * RECALL, never on both, and what X had to stop, a region and a placement keep theirs (store/nudgeReset.ts).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { readFileSync } from 'node:fs'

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

import { mount, settled, type Host, type Mounted } from '../../test/elementRoot'
import { keyWindow, printed, tapHost, wears, type KeyWindow } from '../../test/keyWindow'
import { TouchControls } from '../TouchControls'
import { useKeyboard } from '../../hooks/useKeyboard'
import { useCyberspace } from '../../store/useCyberspace'
import { useBuilder } from '../../store/useBuilder'
import { useShards } from '../../store/useShards'
import { useScan } from '../../store/useScan'
import { useRegion } from '../../store/useRegion'
import { useNudge } from '../../store/nudge'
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
/** Where X is printed: on the 2^x, on RECALL, both or neither. RECALL's box is always there, unseen (is-keyless) while X is not its. */
const xOn = (): { scale: boolean; recall: boolean } => ({ scale: printed(button('touchpad__hub'), 'touchpad__keyhint') === 'X', recall: printed(button('touchops__cancel'), 'terrain-key') === 'X' && !wears(button('touchops__cancel'), 'is-keyless') })
const away = (): boolean => S().cursor.x !== S().position.x

describe('X in VIEW with NUDGE open', () => {
  it('sets the scale back to 2^0 as a tap on the 2^x does, which prints it, and leaves the cursor where it is', async () => {
    expect(xOn()).toEqual({ scale: true, recall: false })
    expect(String(button('touchpad__hub').props.title)).toContain('(X)')
    // RECALL keeps the box's room, so opening NUDGE moves nothing on it (review of #1379).
    expect(printed(button('touchops__cancel'), 'terrain-key')).toBe('X')
    expect(readFileSync(new URL('../../styles.css', import.meta.url), 'utf8')).toContain('.touchops__cancel.is-keyless .terrain-key { visibility: hidden; }')
    expect(String(button('touchops__cancel').props.title)).not.toContain('(X)')
    tapHost(button('touchpad__hub'))
    expect(S().scaleExp).toBe(0)
    useCyberspace.setState({ scaleExp: 3 })
    expect(w.key('KeyX')).toBe(true)
    expect(S().scaleExp).toBe(0)
    expect(away()).toBe(true)
    // At 2^0 already, and held: nothing, never RECALL.
    w.key('KeyX')
    w.key('KeyX', { repeat: true })
    expect(S().scaleExp).toBe(0)
    expect(away()).toBe(true)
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
    expect(xOn().scale).toBe(true)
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
