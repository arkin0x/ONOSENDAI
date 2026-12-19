/**
 * codexFinds.test.ts - the CODEX's reading of your chain (store/codexFinds.ts): on a frame budget (the thread given
 * back once FRAME_MS of reading have gone), the store told at most once a SHOW_MS and at the end; stopped when the
 * CODEX closes and gone on with from there when it opens; a grown chain read only from where it was left; another
 * identity's kept apart.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import type { ActionEvent } from '../../lib/events'
import { nebulaId } from '../../lib/codex'
import { FRAME_MS, STEP, forgetCodexFinds, readCodexFinds, stopCodexFinds, useCodexFinds } from '../codexFinds'

const at = (k: number, n = 0): string => (k.toString(16).padStart(2, '0') + n.toString(16).padStart(6, '0')).padEnd(64, '0')
let seq = 0
const act = (coordHex: string, createdAt: number): ActionEvent => ({ id: `a${++seq}`, pubkey: 'me', type: 'hop', name: 'hop', role: 'base', plane: 0, coordHex, createdAt, position: { x: 0n, y: 0n, z: 0n }, prevCoordHex: null, genesisId: null, previousId: null, proofHash: null, sector: '' }) as ActionEvent
const kOf = (h: string): number => parseInt(h.slice(0, 2), 16)
/** A K that keeps the thread `ms` (four SHA-256 on a slow phone). */
const slowK = (ms: number) => (h: string): number => { const end = performance.now() + ms; while (performance.now() < end) { /* busy */ } return kOf(h) }

beforeEach(() => forgetCodexFinds())

describe('reading the chain for the CODEX', () => {
  it('gives the thread back once FRAME_MS have gone: no stretch of reading is much longer, however long the chain', async () => {
    const chain = Array.from({ length: 600 }, (_, i) => act(at(8, i), i))
    // Counted in K reads, each at least 0.2 ms, not in wall time: a busy machine pausing the test makes a stretch
    // longer in time but never longer in reads, so the bound holds however loaded the machine is.
    const stretches: number[] = []
    let reads = 0
    const counted = (h: string): number => { reads++; return slowK(0.2)(h) }
    const yieldNow = async (): Promise<void> => { stretches.push(reads); reads = 0; await new Promise((r) => setTimeout(r, 0)) }
    await readCodexFinds('me', chain, counted, yieldNow)
    expect(useCodexFinds.getState().finds.count).toBe(600)
    expect(stretches.length).toBeGreaterThan(5)
    // At most the budget's worth of reads plus one step's.
    for (const n of stretches) expect(n).toBeLessThanOrEqual(Math.ceil(FRAME_MS / 0.2) + STEP)
  })

  it('a short chain is read at once, with no yield and the store told once at the end', async () => {
    const chain = Array.from({ length: 40 }, (_, i) => act(at(3, i), 100 + i))
    let yields = 0
    const told: number[] = []
    const off = useCodexFinds.subscribe((s) => told.push(s.finds.count))
    await readCodexFinds('me', chain, kOf, async () => { yields++ })
    off()
    expect(yields).toBe(0)
    expect(told).toEqual([0, 40])
    expect(useCodexFinds.getState().finds.firsts).toEqual({ [nebulaId('blue', 1)]: 100 })
  })

  it('stops when the CODEX closes, and goes on from there when it opens again: nothing read twice', async () => {
    const chain = Array.from({ length: 400 }, (_, i) => act(at(8, i), i))
    const asked: string[] = []
    const k = (h: string): number => { asked.push(h); return slowK(0.2)(h) }
    let yields = 0
    const read = readCodexFinds('me', chain, k, async () => { if (++yields === 2) stopCodexFinds(); await new Promise((r) => setTimeout(r, 0)) })
    await read
    const stoppedAt = asked.length
    expect(stoppedAt).toBeGreaterThan(0)
    expect(stoppedAt).toBeLessThan(400)
    expect(useCodexFinds.getState().reading).toBe(false)
    await readCodexFinds('me', chain, k, async () => {})
    expect(asked).toHaveLength(400)
    expect(new Set(asked).size).toBe(400)
    expect(useCodexFinds.getState().finds.count).toBe(400)
  })

  it('a grown chain is read only from where it was left', async () => {
    const asked: string[] = []
    const k = (h: string): number => { asked.push(h); return kOf(h) }
    const chain = Array.from({ length: 50 }, (_, i) => act(at(8, i), i))
    await readCodexFinds('me', chain, k)
    asked.length = 0
    await readCodexFinds('me', [...chain, act(at(16, 1), 6000)], k)
    expect(asked).toEqual([at(16, 1)])
    expect(useCodexFinds.getState().finds.firsts[nebulaId('red', 4)]).toBe(6000)
  })

  it('each identity has its own; a chain that changed under it is read again from the start', async () => {
    await readCodexFinds('me', [act(at(3), 1)], kOf)
    await readCodexFinds('you', [act(at(13), 2)], kOf)
    expect(useCodexFinds.getState()).toMatchObject({ owner: 'you', finds: { firsts: { [nebulaId('red', 1)]: 2 } } })
    await readCodexFinds('me', [act(at(2), 3)], kOf)
    expect(useCodexFinds.getState().finds.firsts).toEqual({ [nebulaId('blue', 2)]: 3 })
  })
})
