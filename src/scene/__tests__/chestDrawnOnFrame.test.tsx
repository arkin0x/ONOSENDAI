/**
 * chestDrawnOnFrame.test.tsx: the world says a chest is drawn (store/
 * useOpenCeremony lookDrawn) in the frame that draws it, not at React's
 * commit (review of #1074: the tour's finish card waits for its chest to be
 * drawn, owner's iPad, 2026-12-02). ChestLooks is mounted with a found chest
 * and the frame loop is run by hand: after the commit the chest is not yet
 * drawn; after a frame it is; zoomed out past where chests are drawn, and a
 * frame later, it is not.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

// The frame loop, run by hand: every useFrame callback mounted now.
const frames = vi.hoisted(() => new Set<{ current: () => void }>())
vi.mock('../../lib/relay', () => ({ publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
vi.mock('@react-three/fiber', async (real) => {
  const { useEffect, useRef } = await import('react')
  return {
    ...(await real<object>()),
    useFrame: (cb: () => void) => {
      const ref = useRef(cb)
      ref.current = cb
      useEffect(() => { frames.add(ref); return () => { frames.delete(ref) } }, [])
    },
  }
})
vi.mock('../LookMark', async (real) => {
  const { createElement } = await import('react')
  return { ...(await real<object>()), LookMark: (props: object) => createElement('lookmark', props) }
})

import { createElement } from 'react'
import type { ViewAxes } from '../../lib/space'
import { mount, settled } from '../../test/elementRoot'
import { ChestLooks } from '../ChestLooks'
import { useCyberspace } from '../../store/useCyberspace'
import { useShards } from '../../store/useShards'
import { lookDrawn, setDrawnLooks } from '../../store/useOpenCeremony'
import { MESSAGE_SCALE_MAX } from '../../lib/worldMarks'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } }
const frame = (): void => { for (const f of [...frames]) f.current() }

afterEach(() => { setDrawnLooks([]); useCyberspace.setState({ scaleExp: 0 }) })

describe('a chest is drawn when a frame draws it', () => {
  it('not at the commit; at the next frame; and no longer once zoomed out past chests, a frame later', async () => {
    const here = { x: (1n << 60n) + 9n, y: 1n << 59n, z: 1n << 58n }
    useCyberspace.setState({ anchor: { ...here }, anchorPlane: 0, scaleExp: 0 })
    const author = 'ab'.repeat(32)
    const id = 'a6'.repeat(32)
    const chest = { name: 'Finish Chest', lockPubkey: 'cd'.repeat(32), senderPubkey: 'ce'.repeat(32), requires: 'a key', payload: '' }
    const inner = { id, pubkey: author, kind: 1, created_at: 1, tags: [], content: '', sig: '0'.repeat(128) }
    useShards.getState().addDiscovered([{ eventId: id, keyHex: '11'.repeat(32), bagId: 'ff'.repeat(32), lookupId: 'ab'.repeat(32), author, at: { ...here, x: here.x + 2n }, plane: 0, height: 3, createdAt: 1, type: 'chest', chest, inner }] as never)
    const m = await mount(createElement(ChestLooks, { axes: AXES }))
    expect(m.all().some((h) => h.type === 'lookmark')).toBe(true)
    expect(lookDrawn(id)).toBe(false)
    frame()
    expect(lookDrawn(id)).toBe(true)
    useCyberspace.setState({ scaleExp: MESSAGE_SCALE_MAX + 2 })
    await settled()
    expect(m.all().some((h) => h.type === 'lookmark')).toBe(false)
    expect(lookDrawn(id)).toBe(true)
    frame()
    expect(lookDrawn(id)).toBe(false)
    await m.unmount()
  })
})
