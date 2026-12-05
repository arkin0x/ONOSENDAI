/**
 * historyKeepsMain.test.tsx - MAIN keeps its layout while you step back through your chain (owner, 2026-12-05: "Look
 * how the layout completely changes when I go back on the back arrow of my chain panel to see my history. Everything
 * should stay the same as it was in the first picture where I'm not running back my chain").
 *
 * - In MAIN, one step back (the CHAIN chip's back one): MAIN stays open, the walk stops (nothing queued, nothing in
 *   flight), and the pad is MAIN's (the stick's place, JUMP and DOWN, VIEW) with none of the old pad (the zoom keys,
 *   the globe and cube, the 2^n hub); MAIN's tools, hotbar and bottom row are drawn; the folded chat stays CHAT.
 * - RETURN TO LATEST, the go-to-head step and closing the chip each bring MAIN back walking at your head.
 * - A press of a MAIN control in history (JUMP, the stick's letters, SMASH's key) comes back to the latest and does
 *   nothing else: no step is queued.
 * - VIEW HERE still opens VIEW at the action in history; a spectation from history closes MAIN, as before.
 */

import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToString } from 'react-dom/server'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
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
  ;(globalThis as { window?: unknown }).window ??= globalThis
})
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
const published = vi.hoisted(() => ({ n: 0 }))
vi.mock('../../lib/relay', async (orig) => ({
  ...(await orig() as object),
  publishMany: vi.fn(async () => { published.n++; return { ok: true } }),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../../lib/chains', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/chains')>()),
  fetchChainEvents: vi.fn(async () => []),
  confirmChainEvents: vi.fn(async () => []),
  watchAuthor: vi.fn(() => () => {}),
}))
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => {
    const hook = real.create(init)
    return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook)
  }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { TouchControls } from '../TouchControls'
import { TerrainDock } from '../../terrain/TerrainDock'
import { useCyberspace } from '../../store/useCyberspace'
import { useWalk } from '../../store/useWalk'
import { useTerrain } from '../../store/useTerrain'
import { useChainUi } from '../../store/useChainUi'
import { stepChain, walkChain } from '../../store/useBuilder'
import { currentPadMode, switchMode } from '../../store/padMode'
import { inMainHistory } from '../../store/mainHistory'
import { walkKeyDown } from '../../hooks/useKeyboard'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { provedHop } from '../../store/fixtures/provedHop'

const S = () => useCyberspace.getState()

type El = ReactElement<Record<string, unknown> & { className?: string; children?: ReactNode }>

/** Every element the pad draws, its hooks run inside a render. */
function pad(): El[] {
  let out: ReactNode = null
  renderToString(createElement(() => { out = TouchControls(); return null }))
  const all: El[] = []
  const walk = (n: ReactNode): void => {
    if (Array.isArray(n)) { n.forEach(walk); return }
    if (!isValidElement(n)) return
    all.push(n as El)
    walk((n as El).props.children)
  }
  walk(out)
  return all
}
const classes = (els: El[]): string[] => els.map((x) => String(x.props.className ?? '')).filter(Boolean)
const has = (el: El, cls: string): boolean => String(el.props.className ?? '').split(' ').includes(cls)
const press = (b: El): void => { (b.props.onPointerDown as (e: unknown) => void)({ preventDefault: () => {}, stopPropagation: () => {}, pointerId: 1, pointerType: 'touch' }) }

/** What the pad's layout is made of: each element's own classes, in order (the state words like is-on aside). */
function layout(): string[] {
  return classes(pad()).map((c) => c.split(' ').filter((w) => !/^is-|^nc-/.test(w)).join(' '))
}

/** The old pad's parts: the zoom keys, the globe and cube, the 2^n hub. */
function oldPadParts(): string[] {
  return classes(pad()).filter((c) => /touchpad__hub|touchpad__key--(earth|cube|zoomout|zoomin|region)\b/.test(c))
}

/** Land one hop of `dx` gibsons along x, as a proof landing does. */
async function land(dx: bigint): Promise<void> {
  const s = S()
  useCyberspace.setState({ pendingTarget: { ...s.position, x: s.position.x + dx } })
  await s.applyProofMessage({
    type: 'done', id: 0, mode: 'hop', elapsedMs: 1, ...provedHop(S()),
    terrainK: 8, lca: { x: 1, y: 0, z: 0 }, totalOps: 1,
  })
}

/** Nothing of the walk queued or under way. */
function walkIdle(): boolean {
  const w = useWalk.getState()
  return w.queue.length === 0 && w.open === null && w.running === null && w.behind === 0
}

beforeEach(async () => {
  if (useTerrain.getState().active) await useTerrain.getState().exit()
  useWalk.getState().exit()
  useWalk.getState().setGravity(false)
  if (S().spectate) S().endSpectate()
  S().clearFocus()
  S().explore(null)
  await placeSpawn()
  if (S().actions().length < 3) { await land(1n); await land(1n) }
  S().cancel()
  useChainUi.setState({ explorerOpen: false })
  switchMode('terrain')
  expect(currentPadMode()).toBe('terrain')
  expect(S().walking).toBe(true)
  published.n = 0
})

describe('MAIN in history (owner, 2026-12-05)', () => {
  it('one step back keeps MAIN open with its layout; the walk stops; the old pad never shows', () => {
    const atHead = layout()
    // MAIN's pad at the head: the stick's place, JUMP and DOWN, the VIEW button.
    expect(atHead.some((c) => c.includes('walkstick-slot'))).toBe(true)
    expect(atHead.some((c) => c.includes('touchpad__key--jump'))).toBe(true)
    expect(oldPadParts()).toEqual([])
    const row = renderToString(createElement(TerrainDock))

    useChainUi.setState({ explorerOpen: true })
    stepChain(-1)
    expect(S().exploreIndex).toBe(1)
    expect(useTerrain.getState().active).toBe(true)
    expect(currentPadMode()).toBe('terrain')
    expect(S().walking).toBe(false)
    expect(walkIdle()).toBe(true)
    expect(inMainHistory()).toBe(true)
    // The same pad, element for element; none of the old one.
    expect(layout()).toEqual(atHead)
    expect(oldPadParts()).toEqual([])
    // MAIN's bottom row as it was.
    expect(renderToString(createElement(TerrainDock))).toBe(row)
    // Further back, the same.
    stepChain(-1)
    expect(S().exploreIndex).toBe(0)
    expect(layout()).toEqual(atHead)
  })

  it.each([
    ['RETURN TO LATEST', () => walkChain(null)],
    ['the go-to-head step', () => stepChain(50)],
    ['closing the CHAIN chip', () => useChainUi.getState().setExplorerOpen(false)],
  ])('%s brings MAIN back walking at your head, nothing published', (_name, leave) => {
    const atHead = layout()
    useChainUi.setState({ explorerOpen: true })
    stepChain(-1)
    expect(inMainHistory()).toBe(true)
    leave()
    expect(S().exploreIndex).toBeNull()
    expect(useTerrain.getState().active).toBe(true)
    expect(S().walking).toBe(true)
    expect(S().atHead()).toBe(true)
    expect(walkIdle()).toBe(true)
    expect(layout()).toEqual(atHead)
    expect(published.n).toBe(0)
  })

  it('a press of a MAIN control in history comes back to the latest and does nothing else', () => {
    const jumpAt = (): El => { const b = pad().find((x) => x.type === 'button' && has(x, 'touchpad__key--jump')); if (!b) throw new Error('no JUMP'); return b }
    const events = S().events.length
    // JUMP on the pad.
    stepChain(-1)
    press(jumpAt())
    expect(S().exploreIndex).toBeNull()
    expect(S().walking).toBe(true)
    expect(walkIdle()).toBe(true)
    // W on the keyboard.
    stepChain(-1)
    expect(walkKeyDown({ code: 'KeyW', ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, preventDefault: () => {} })).toBe(true)
    expect(S().exploreIndex).toBeNull()
    expect(S().walking).toBe(true)
    expect(walkIdle()).toBe(true)
    // Its letters' repeats while held add nothing more, and keys that are not WALK's go on as ever.
    stepChain(-1)
    expect(walkKeyDown({ code: 'KeyP', ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, preventDefault: () => {} })).toBe(false)
    expect(S().exploreIndex).toBe(1)
    walkChain(null)
    expect(S().events.length).toBe(events)
    expect(published.n).toBe(0)
  })

  it('VIEW HERE from history opens VIEW at that action; MAIN closes as before', () => {
    stepChain(-1)
    const there = { ...S().anchor }
    S().viewHere()
    expect(currentPadMode()).toBe('view')
    expect(useTerrain.getState().active).toBe(false)
    expect(S().focus?.position).toEqual(there)
    expect(oldPadParts()).not.toContain('touchpad__hub')
  })

  it('a spectation begun from history closes MAIN, as one begun at the head does', () => {
    stepChain(-1)
    S().beginSpectate('ab'.repeat(32))
    expect(useTerrain.getState().active).toBe(false)
    expect(inMainHistory()).toBe(false)
    S().endSpectate()
  })
})
