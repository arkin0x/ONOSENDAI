/**
 * codexFinds.test.ts - the CODEX's reading of your chain (store/codexFinds.ts): a slice at a time with the store
 * filled in as it goes, a grown chain read only from where it was left, another identity's kept apart.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import type { ActionEvent } from '../../lib/events'
import { nebulaId } from '../../lib/codex'
import { SLICE, forgetCodexFinds, readCodexFinds, useCodexFinds } from '../codexFinds'

const at = (k: number, n = 0): string => (k.toString(16).padStart(2, '0') + n.toString(16).padStart(6, '0')).padEnd(64, '0')
let seq = 0
const act = (coordHex: string, createdAt: number): ActionEvent => ({ id: `a${++seq}`, pubkey: 'me', type: 'hop', name: 'hop', role: 'base', plane: 0, coordHex, createdAt, position: { x: 0n, y: 0n, z: 0n }, prevCoordHex: null, genesisId: null, previousId: null, proofHash: null, sector: '' }) as ActionEvent

beforeEach(() => forgetCodexFinds())

describe('reading the chain for the CODEX', () => {
  it('a long chain in slices, the store showing what is proven so far; then what grew, and only that', async () => {
    const asked: string[] = []
    const kOf = (h: string): number => { asked.push(h); return parseInt(h.slice(0, 2), 16) }
    const chain = Array.from({ length: SLICE * 2 + 5 }, (_, i) => act(at(8, i), i))
    chain[SLICE + 3] = act(at(1, 7), 5000)
    const seen: number[] = []
    const off = useCodexFinds.subscribe((s) => seen.push(s.finds.count))
    await readCodexFinds('me', chain, kOf)
    off()
    expect(seen.filter((n, i) => seen.indexOf(n) === i)).toEqual([0, SLICE, SLICE * 2, SLICE * 2 + 5])
    expect(useCodexFinds.getState()).toMatchObject({ owner: 'me', reading: false })
    expect(useCodexFinds.getState().finds.firsts).toEqual({ [nebulaId('blue', 3)]: 5000 })
    asked.length = 0
    await readCodexFinds('me', [...chain, act(at(16, 1), 6000)], kOf)
    expect(asked).toEqual([at(16, 1)])
    expect(useCodexFinds.getState().finds.firsts[nebulaId('red', 4)]).toBe(6000)
  })

  it('each identity has its own; a chain that changed under it is read again from the start', async () => {
    const kOf = (h: string): number => parseInt(h.slice(0, 2), 16)
    await readCodexFinds('me', [act(at(3), 1)], kOf)
    await readCodexFinds('you', [act(at(13), 2)], kOf)
    expect(useCodexFinds.getState()).toMatchObject({ owner: 'you', finds: { firsts: { [nebulaId('red', 1)]: 2 } } })
    await readCodexFinds('me', [act(at(2), 3)], kOf)
    expect(useCodexFinds.getState().finds.firsts).toEqual({ [nebulaId('blue', 2)]: 3 })
  })
})
