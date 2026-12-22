/**
 * hopPlaneSwitchWorker.test.ts - a plane switch on the spot, end to end with the real proof worker (review of #1163):
 * your own VIEW turned to the other plane with the cursor on your avatar, HOP HERE's commit, the request run through
 * src/workers/proof.worker.ts itself, the answer signed by the store, and the signed hop checked by core's
 * verifyHopLevel1 from the head's plane to the other. Its K is the destination plane's (CYBERSPACE_V2 5.2), so the same
 * proof does not verify as a hop that stayed in the head's plane (when the two planes' K differ there). Nothing reaches
 * the network: the relays and the chain look are mocked, and the worker runs in this process.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

const posted: unknown[] = []
vi.mock('../../lib/relay', () => ({
  publish: vi.fn(async () => ({ ok: true })),
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../../lib/chains', async (orig) => ({
  ...(await orig() as object),
  fetchChainEvents: vi.fn(async () => []),
  confirmChainEvents: vi.fn(async () => []),
}))
vi.mock('../../lib/workers', async (orig) => ({
  ...(await orig() as object),
  postProof: (m: unknown) => { posted.push(m) },
  cancelProof: () => {},
}))

import { coordToXyz, hexToCoord, terrainK, verifyHopLevel1 } from 'cyberspace-core'
import { useCyberspace } from '../useCyberspace'
import { switchMode } from '../padMode'
import { placeSpawn } from '../fixtures/placeSpawn'
import { parseAction } from '../../lib/events'
import type { ProofResponse } from '../../workers/proof.worker'

const S = () => useCyberspace.getState()

/** The real worker module, run in this process: its posts are collected per request id. */
async function realWorker(): Promise<(req: unknown) => Promise<ProofResponse>> {
  const out: Array<{ type?: string; id?: number }> = []
  const g = globalThis as unknown as { self?: unknown; postMessage?: (m: unknown) => void; onmessage?: (e: { data: unknown }) => void }
  const had = { self: g.self, postMessage: g.postMessage }
  g.self = globalThis
  g.postMessage = (m: unknown) => { out.push(m as { type?: string; id?: number }) }
  await import('../../workers/proof.worker')
  const handler = g.onmessage!
  return async (req: unknown) => {
    const id = (req as { id: number }).id
    handler({ data: req })
    await vi.waitFor(() => { expect(out.some((m) => m.id === id && (m.type === 'done' || m.type === 'error'))).toBe(true) }, { timeout: 20_000 })
    if (had.postMessage) g.postMessage = had.postMessage
    return out.find((m) => m.id === id && (m.type === 'done' || m.type === 'error')) as unknown as ProofResponse
  }
}

beforeEach(async () => {
  posted.length = 0
  S().cancel()
  S().clearFocus()
  await placeSpawn()
})

describe('a plane switch on the spot, proved by the real worker', () => {
  it('lands in the other plane and passes verifyHopLevel1 for that plane', async () => {
    const run = await realWorker()
    const head = S().headPlane
    const other = head === 0 ? 1 : 0
    const at = { ...S().position }
    const prev = S().prevEventId
    switchMode('view')
    S().togglePlane()
    expect(S().anchorPlane).toBe(other)
    await S().commit()
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
    expect(posted).toHaveLength(1)
    expect(posted[0]).toMatchObject({ mode: 'hop', from: at, to: at, plane: other })

    const done = await run(posted[0])
    expect(done.type).toBe('done')
    await S().applyProofMessage(done)
    expect(S().proof.status).toBe('done')
    expect(S().headPlane).toBe(other)
    expect(S().position).toEqual(at)

    const event = S().events[S().events.length - 1]
    const action = parseAction(event)!
    expect(action.type).toBe('hop')
    expect(action.previousId).toBe(prev)
    const c = event.tags.find((t) => t[0] === 'C')![1]
    expect(coordToXyz(hexToCoord(c)).plane).toBe(other)
    const tag = (name: string): string => event.tags.find((t) => t[0] === name)![1]
    const check = (toPlane: 0 | 1): string[] => verifyHopLevel1({
      from: { ...at, plane: head }, to: { ...at, plane: toPlane }, previousEventIdHex: prev,
      proof: tag('proof'), nonce: tag('mn'), openings: tag('mp'), eventId: event.id, grandfathered: new Set(),
    })
    expect(check(other)).toEqual([])
    if (terrainK(at.x, at.y, at.z, 0) !== terrainK(at.x, at.y, at.z, 1)) expect(check(head).length).toBeGreaterThan(0)
  }, 60_000)
})
