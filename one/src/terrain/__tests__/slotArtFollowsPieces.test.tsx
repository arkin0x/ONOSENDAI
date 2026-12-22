/**
 * slotArtFollowsPieces.test.tsx - a composite shard of yours on the hotbar is drawn with your own pieces (owner,
 * 2026-12-15), and its slot draws again when one of those pieces is edited in the workshop, though the shard itself
 * is the same object (review, 2026-12-16). Mounted with the real zustand, so a store change re-renders as in the app.
 */
import 'fake-indexeddb/auto'
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { fromPayload, type ShardModel } from 'sno-core/shards'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage ??= { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() } }
  ;(globalThis as { WebSocket?: unknown }).WebSocket = class { static OPEN = 1; readyState = 0; send(): void {} close(): void {} addEventListener(): void {} removeEventListener(): void {} }
})
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
// Nothing here may reach a relay.
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []), queryEach: vi.fn(async () => []), queryChecked: vi.fn(async () => ({ events: [], trouble: null })), relaySet: () => ['wss://relay.test'] }))

import { HeldFace } from '../SlotStrip'
import { useWorkshop } from '../../store/useWorkshop'
import { useThumbs } from '../../store/useThumbs'
import { useCyberspace } from '../../store/useCyberspace'
import { ownThumbKey } from '../../store/localObjects'
import { mount, settled, type Mounted } from '../../test/elementRoot'

const OLD_PNG = 'data:image/png;base64,b2xk'
const NEW_PNG = 'data:image/png;base64,bmV3'

describe('a hotbar slot holding a composite shard of yours', () => {
  it('a piece of yours edited: the slot draws the picture of the new version, not the old one', async () => {
    const me = 'e'.repeat(64)
    const was = { identity: useCyberspace.getState().identity, shards: useWorkshop.getState().shards, urls: useThumbs.getState().urls }
    const pillarOf = (h: number, at: number): ShardModel => ({ ...fromPayload({ v: 2, name: 'Pillar', unit: 0, mode: 'solid', vertices: [[0, 0, 0], [1, 0, 0], [0, h, 0], [0, 0, 1]], colors: [0, 0, 0, 0], faces: [[0, 1, 2], [0, 2, 3], [0, 3, 1], [1, 3, 2]] }, 'pillar')!, updatedAt: at })
    const gate: ShardModel = { ...fromPayload({ v: 2, name: 'Gate', unit: 0, mode: 'solid', vertices: [], colors: [], faces: [] }, 'gate')!, refs: [['a', `33331:${me}:pillar`]], parts: [{ ref: 0, at: [0, 0, 0], turn: [0, 0, 0], step: 0 }], updatedAt: 100 }
    const first = pillarOf(6, 100)
    const edited = pillarOf(9, 200)
    let m: Mounted | null = null
    try {
      useCyberspace.setState({ identity: { ...was.identity, pubkey: me } })
      useWorkshop.setState({ shards: [edited, gate] })
      const after = ownThumbKey(gate)
      useWorkshop.setState({ shards: [first, gate] })
      const before = ownThumbKey(gate)
      expect(after).not.toBe(before)
      useThumbs.setState({ urls: { [before]: OLD_PNG, [after]: NEW_PNG } })
      m = await mount(createElement(HeldFace, { e: { kind: 'shard', id: 'gate', name: 'Gate' } }))
      const src = (): unknown => m!.all().find((h) => h.type === 'img')?.props.src
      expect(src()).toBe(OLD_PNG)
      // Only the piece changes: the gate is the same object, so only the pieces' versions can draw the slot again.
      useWorkshop.setState({ shards: [edited, gate] })
      await settled()
      expect(src()).toBe(NEW_PNG)
    } finally {
      await m?.unmount()
      useCyberspace.setState({ identity: was.identity })
      useWorkshop.setState({ shards: was.shards })
      useThumbs.setState({ urls: was.urls })
    }
  })
})
