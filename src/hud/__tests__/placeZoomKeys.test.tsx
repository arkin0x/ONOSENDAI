/**
 * placeZoomKeys.test.tsx - the MOVE card's zoom in VIEW: + is Q and − is E, printed, tapped and pressed (owner,
 * 2026-12-20: "in the place Move category card - Q zooms out but E doesnt zoom in"). E pressed HIDE there; over MAIN,
 * which has no zoom, it still does.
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

vi.mock('../../terrain/placingLayout', async (orig) => ({ ...(await orig<typeof import('../../terrain/placingLayout')>()), usePlacingLayout: () => true }))

import { mount, settled, type Host, type Mounted } from '../../test/elementRoot'
import { keyWindow, printed, tapHost, wears, type KeyWindow } from '../../test/keyWindow'
import { DeployBar } from '../DeployBar'
import { useKeyboard } from '../../hooks/useKeyboard'
import { useCyberspace } from '../../store/useCyberspace'
import { useBuilder } from '../../store/useBuilder'
import { useShards } from '../../store/useShards'
import { useNudge } from '../../store/nudge'
import { useHotbarReturn } from '../../store/hotbarPlace'
import { endMainPlacing } from '../../store/mainPlace'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { placeSpawn } from '../../store/fixtures/placeSpawn'

const S = () => useCyberspace.getState()
let w: KeyWindow
let on: Mounted | null = null
const realDeploy = useShards.getState().deploy
const deploy = vi.fn(async () => {})

function Keys(): null { useKeyboard(); return null }

beforeEach(async () => {
  w = keyWindow()
  vi.stubGlobal('window', w.window)
  vi.stubGlobal('document', w.document)
  vi.stubGlobal('requestAnimationFrame', () => 0)
  vi.stubGlobal('cancelAnimationFrame', () => {})
  deploy.mockClear()
  useBuilder.getState().exit()
  S().clearFocus()
  // Past the tour, so a placement is VIEW's quiet session (store/placeSession.ts).
  useNewcomer.setState({ record: { seen: [] } })
  await placeSpawn()
  S().cancel()
  S().viewHere()
  useCyberspace.setState({ scaleExp: 2, cursor: { ...S().position, x: S().position.x + 8n } })
  useShards.setState({ deploy })
})
afterEach(async () => {
  await on?.unmount()
  on = null
  useShards.setState({ deploy: realDeploy })
  useShards.getState().cancelDeploy()
  useBuilder.getState().exit()
  endMainPlacing()
  useHotbarReturn.setState({ on: false, terrainFrom: null })
  useNudge.setState({ open: false })
  S().clearFocus()
  vi.unstubAllGlobals()
})

async function cards(): Promise<void> {
  useShards.setState({ pending: { type: 'message', text: 'hi' } as never })
  on = await mount(createElement('div', null, createElement(DeployBar, { pad: true }), createElement(Keys)))
}
const button = (cls: string): Host => on!.all().find((h) => h.type === 'button' && wears(h, cls))!
const OUT = 'dmove__zoom--out'
const IN = 'dmove__zoom--in'

describe('the MOVE card\'s zoom in VIEW', () => {
  for (const from of ['the bag', 'the hotbar']) {
    it(`lined up from ${from}: + is Q and − is E, the key as the tap, and E places nothing`, async () => {
      if (from === 'the hotbar') useHotbarReturn.setState({ on: true })
      await cards()
      expect(printed(button(OUT), 'dmove__keyhint')).toBe('Q')
      expect(printed(button(IN), 'dmove__keyhint')).toBe('E')
      expect(String(button(IN).props.title)).toContain('(E)')
      expect(printed(button('deploybar__deploy'), 'terrain-key')).toBe('SPACE')
      tapHost(button(OUT))
      expect(S().scaleExp).toBe(3)
      tapHost(button(IN))
      expect(S().scaleExp).toBe(2)
      w.key('KeyQ')
      expect(S().scaleExp).toBe(3)
      w.key('KeyE')
      expect(S().scaleExp).toBe(2)
      // Held, it zooms on, down to 2^0 and no farther.
      for (let i = 0; i < 4; i++) w.key('KeyE', { repeat: true })
      expect(S().scaleExp).toBe(0)
      w.key('KeyE', { type: 'keyup' })
      expect(deploy).not.toHaveBeenCalled()
      // Space places it, as HIDE prints.
      w.key('Space')
      expect(deploy).toHaveBeenCalledTimes(1)
    })
  }

  it('the E that lined it up (PLACE HERE), still held, zooms nothing until it is pressed again', async () => {
    await cards()
    // PLACE HERE took the press itself (terrain/Hotbar.tsx); only its repeats come here.
    w.key('KeyE', { repeat: true })
    w.key('KeyE', { repeat: true })
    expect(S().scaleExp).toBe(2)
    w.key('KeyE', { type: 'keyup' })
    w.key('KeyE')
    expect(S().scaleExp).toBe(1)
  })

  it('a chest: Space is PLACE CHEST, as the button that prints it, and a held Space only places it', async () => {
    const placeChest = vi.fn()
    const real = useShards.getState().placeChest
    useShards.setState({ placeChest, pending: { type: 'chest', name: '', lock: null, requires: '', contents: [] } as never })
    on = await mount(createElement('div', null, createElement(DeployBar, { pad: true }), createElement(Keys)))
    try {
      expect(printed(button('deploybar__deploy'), 'terrain-key')).toBe('SPACE')
      w.key('Space')
      w.key('Space', { repeat: true })
      expect(placeChest).toHaveBeenCalledTimes(1)
      expect(deploy).not.toHaveBeenCalled()
    } finally {
      useShards.setState({ placeChest: real })
    }
  })

  it('NUDGE open over the cards: its pad prints Q and E, the card neither, and the keys do the same', async () => {
    await cards()
    useNudge.setState({ open: true })
    await settled()
    expect(printed(button(IN), 'dmove__keyhint')).toBe('')
    expect(printed(button('touchpad__key--zoomin'), 'touchpad__keyhint')).toBe('E')
    expect(printed(button('deploybar__deploy'), 'terrain-key')).toBe('SPACE')
    w.key('KeyE')
    expect(S().scaleExp).toBe(1)
    expect(deploy).not.toHaveBeenCalled()
  })
})

describe('over MAIN', () => {
  it('there is no zoom: E is HIDE\'s, printed on it, and the MOVE card prints no key', async () => {
    const you = S().position
    S().clearFocus()
    useCyberspace.setState({ scaleExp: 0, placeAim: { ...you, x: you.x + 3n } })
    await cards()
    expect(printed(button('deploybar__deploy'), 'terrain-key')).toBe('E')
    expect(printed(button(OUT), 'dmove__keyhint')).toBe('')
    expect(printed(button(IN), 'dmove__keyhint')).toBe('')
  })
})
