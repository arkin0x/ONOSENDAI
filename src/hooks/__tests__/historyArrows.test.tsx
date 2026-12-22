/**
 * historyArrows.test.tsx - past the tour the arrow keys never turn the world, looking back along the chain included
 * (owner: the arrows never turn the world in TERRAIN or WALK; merge-gate review of #1051). Built from real landed hops,
 * as hud/__tests__/historyKeepsMain.test.tsx builds its chain, and driven through the real keys:
 *
 * - From VIEW: V, [ (one step back, where the pad drops to the old HOP and VIEW's keys and TERRAIN are off), the
 *   arrows, End, V back to MAIN: the view and GRAVITY's down are as they were, and MAIN walks.
 * - From MAIN: [ (MAIN looks back, TERRAIN on and the walk stopped), the arrows, End: the same.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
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

import { mount, type Mounted } from '../../test/elementRoot'
import { useKeyboard } from '../useKeyboard'
import { following } from '../../store/followView'
import { useCyberspace } from '../../store/useCyberspace'
import { useWalk, walkDown } from '../../store/useWalk'
import { useTutorial } from '../../store/useTutorial'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { currentPadMode, enterTerrainMode } from '../../store/padMode'
import { customModesApply, resetModes } from '../../store/modeOrder'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { provedHop } from '../../store/fixtures/provedHop'
import { inMainHistory } from '../../store/mainHistory'
import { useTerrain } from '../../store/useTerrain'

const S = () => useCyberspace.getState()

type Listener = (e: unknown) => void
const listeners = new Map<string, Set<Listener>>()
const target = { tagName: 'CANVAS', closest: () => null }
function fire(type: string, code: string): void {
  const e = { code, key: code.replace(/^Key/, '').toLowerCase(), target, repeat: false, defaultPrevented: false, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, preventDefault: () => { e.defaultPrevented = true }, stopPropagation: () => {}, stopImmediatePropagation: () => {} }
  for (const f of [...(listeners.get(`${type}:capture`) ?? []), ...(listeners.get(type) ?? [])]) f(e)
}
const tap = (code: string): void => { fire('keydown', code); fire('keyup', code) }
const ARROWS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']

/** Land one hop of `dx` gibsons along x, as a proof landing does (hud/__tests__/historyKeepsMain.test.tsx). */
async function land(dx: bigint): Promise<void> {
  const s = S()
  useCyberspace.setState({ pendingTarget: { ...s.position, x: s.position.x + dx } })
  await s.applyProofMessage({
    type: 'done', id: 0, mode: 'hop', elapsedMs: 1, ...provedHop(S()),
    terrainK: 8, lca: { x: 1, y: 0, z: 0 }, totalOps: 1,
  })
}

function Keys(): null { useKeyboard(); return null }
let mounted: Mounted | null = null

beforeAll(async () => {
  // A chain of three actions, landed before anything else asks for a proof (a request id of 0 is the first).
  await placeSpawn()
  await land(1n)
  await land(1n)
  expect(S().actions().length).toBeGreaterThanOrEqual(3)
})

beforeEach(async () => {
  listeners.clear()
  const phase = (t: string, o?: unknown): string => (o === true || (typeof o === 'object' && o !== null && (o as { capture?: boolean }).capture) ? `${t}:capture` : t)
  const on = (t: string, f: Listener, o?: unknown) => { const k = phase(t, o); if (!listeners.has(k)) listeners.set(k, new Set()); listeners.get(k)!.add(f) }
  const off = (t: string, f: Listener, o?: unknown) => { listeners.get(phase(t, o))?.delete(f) }
  vi.stubGlobal('window', { addEventListener: on, removeEventListener: off })
  vi.stubGlobal('document', { addEventListener: () => {}, removeEventListener: () => {}, querySelector: () => null, pointerLockElement: null, exitPointerLock: () => {}, hidden: false })
  useTutorial.setState({ active: false })
  useNewcomer.setState({ record: { seen: [] } })
  resetModes()
  S().explore(null)
  mounted = await mount(createElement(() => { Keys(); return null }))
  expect(customModesApply()).toBe(true)
  enterTerrainMode()
  expect(currentPadMode()).toBe('terrain')
  expect(S().walking).toBe(true)
})

afterEach(async () => {
  await mounted?.unmount()
  mounted = null
  S().explore(null)
  useWalk.getState().exit()
  vi.unstubAllGlobals()
})

describe('past the tour the arrows never turn the world looking back along the chain', () => {
  it('from VIEW behind you: V, [, the arrows, End, V back to MAIN; the view and GRAVITY\'s down are as they were', () => {
    const view = S().view.clone()
    const down = { ...walkDown() }
    tap('KeyV')
    expect(following()).toBe(true)
    tap('BracketLeft')
    expect(S().exploreIndex).not.toBeNull()
    expect(following()).toBe(false)
    for (const code of ARROWS) {
      tap(code)
      expect(S().view.equals(view), code).toBe(true)
      expect(walkDown(), code).toEqual(down)
    }
    tap('End')
    expect(S().exploreIndex).toBeNull()
    // Back at the latest, the camera is behind you again.
    expect(following()).toBe(true)
    tap('KeyV')
    expect(following()).toBe(false)
    expect(currentPadMode()).toBe('terrain')
    expect(S().walking).toBe(true)
    expect(S().view.equals(view)).toBe(true)
    expect(walkDown()).toEqual(down)
  })

  it('from MAIN: [, the arrows, End; the view and GRAVITY\'s down are as they were, and MAIN walks', () => {
    const view = S().view.clone()
    const down = { ...walkDown() }
    tap('BracketLeft')
    expect(inMainHistory()).toBe(true)
    expect(S().walking).toBe(false)
    for (const code of ARROWS) {
      tap(code)
      expect(S().view.equals(view), code).toBe(true)
      expect(walkDown(), code).toEqual(down)
    }
    expect(inMainHistory()).toBe(true)
    tap('End')
    expect(inMainHistory()).toBe(false)
    expect(S().walking).toBe(true)
    expect(S().view.equals(view)).toBe(true)
    expect(walkDown()).toEqual(down)
  })
})
