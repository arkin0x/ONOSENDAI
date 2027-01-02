/**
 * controlsList.test.tsx - the controls list says what the keys do now in VIEW, with NUDGE open, and while something is
 * being placed there, where W moves it into the screen and X brings it home (review of #1379: it told placing VIEW's).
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

import { mount, settled, textOf, type Mounted } from '../../test/elementRoot'
import { Controls } from '../Hud'
import { useCyberspace } from '../../store/useCyberspace'
import { useBuilder } from '../../store/useBuilder'
// Placing past the tour is VIEW's quiet session, which this sets up (the app loads it with the deploy bar).
import '../../store/placeSession'
import { useShards } from '../../store/useShards'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { useShip } from '../../store/useShip'
import { APSIS, NOCTURNE, UNDERTOW } from '../../lib/ships/shipDef'

let on: Mounted | null = null
afterEach(async () => {
  await on?.unmount()
  on = null
  useShards.setState({ pending: null })
  useBuilder.getState().exit()
  useCyberspace.getState().clearFocus()
})

/** The list as key and words. */
function list(): Record<string, string> {
  const rows = on!.all().filter((h) => h.type === 'dt').map(textOf)
  const words = on!.all().filter((h) => h.type === 'dd').map(textOf)
  return Object.fromEntries(rows.map((k, i) => [k, words[i]!]))
}

describe('the controls list in VIEW', () => {
  beforeEach(async () => {
    useNewcomer.setState({ record: { seen: [] } })
    await placeSpawn()
    useCyberspace.getState().cancel()
    useCyberspace.getState().viewHere()
    on = await mount(createElement(Controls))
  })

  it('NUDGE open: W up, S down, R into the screen, F out of it, and X the scale above 2^0, else recall', () => {
    const l = list()
    expect(l['NUDGE open']).toContain('W up, A left, S or C down, D right, R into the screen, F out of it')
    expect(l['X (NUDGE open)']).toBe('scale back to 2^0 (RESET ZOOM); at 2^0, recall')
  })

  it('placing: its own rows, none of NUDGE\'s, X the way home, and no SCAN; VIEW\'s again after', async () => {
    useShards.setState({ pending: { type: 'message', text: 'hi' } as never })
    await settled()
    const l = list()
    expect(l['W A S D']).toContain('into the screen, left, out of it, right')
    expect(l['R / F or C']).toContain('up / down')
    expect(l['Q / E']).toContain('zoom')
    expect(l.Space).toContain('place it')
    expect(l.X).toContain('back to your avatar')
    expect(Object.keys(l).filter((k) => /NUDGE open|^N$/.test(k))).toEqual([])
    useShards.setState({ pending: null })
    useBuilder.getState().exit()
    useCyberspace.getState().viewHere()
    await settled()
    expect(list()['NUDGE open']).toBeTruthy()
  })
})

describe('the controls list in a hovercraft\'s seat', () => {
  afterEach(() => { useShip.setState({ seated: null }) })

  it('its own keys under its name, H the AUTO AIRBRAKE switch, on every racer', async () => {
    for (const k of [UNDERTOW, APSIS, NOCTURNE]) {
      useShip.setState({ seated: k })
      on = await mount(createElement(Controls))
      const l = list()
      expect(on.all().filter((h) => h.type === 'h2').map(textOf)).toEqual([k.name])
      expect(l.H).toBe('AUTO AIRBRAKE on / off')
      expect(l['Q / E']).toBe('left / right airbrake')
      expect(l['W / SHIFT']).toContain('locks at full')
      if (k === APSIS) expect(l['SPACE / C']).toBe('float height up / down')
      await on.unmount()
      on = null
    }
  })
})
