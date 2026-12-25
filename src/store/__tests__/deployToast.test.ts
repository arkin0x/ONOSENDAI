/**
 * deployToast.test.ts: how a hide is going is said in the toast, not on the
 * deploy bar's button (owner, 2026-11-29: "Put those messages in a toast that
 * updates on the interface and make the button just say HIDE"). No network.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}
vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  queryEach: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import type { AudioItem } from '../../lib/audioItem'
import { deployWords, stepLine, watchDeployToast } from '../deployToast'
import { useShards } from '../useShards'
import { BRIEF_TOAST_MS, toastClockMs, useToast } from '../useToast'

const audio: AudioItem = {
  title: 'Drip', about: '', url: 'https://blossom.test/' + 'ab'.repeat(32), mime: 'audio/mpeg', hash: 'ab'.repeat(32),
  originalHash: 'cd'.repeat(32), size: 2048, keyHex: 'ef'.repeat(32), nonceHex: '01'.repeat(12), autoplay: true, loop: true, retrigger: 'once', walkOnly: false,
}

let off: () => void = () => undefined
beforeEach(() => {
  useToast.setState({ toast: null, failure: null })
  useShards.setState({ pending: { type: 'audio', audio }, deployStatus: 'idle', deployNote: null, deployError: null })
  off = watchDeployToast()
})
afterEach(() => { off(); useShards.setState({ pending: null, deployStatus: 'idle', deployNote: null, deployError: null }) })

const toast = () => useToast.getState().toast

describe('the deploy toast', () => {
  it('working: HIDING, the step it is on, updated in place, with no clock', () => {
    useShards.setState({ deployStatus: 'working', deployNote: null })
    expect(toast()?.label).toBe('HIDING')
    expect(toast()?.meta).toBe('')
    expect(toastClockMs(toast()!)).toBeNull()
    useShards.setState({ deployNote: 'Computing the 2^9 key on this machine' })
    expect(toast()?.label).toBe('HIDING')
    expect(toast()?.meta).toBe('Computing the 2^9 key on this machine')
    useShards.setState({ deployNote: 'Sealing and publishing' })
    expect(toast()?.meta).toBe('Sealing and publishing')
    expect(toast()?.mark).toBe('hiding')
  })

  it('its key was not bought: one message, with where the sats are', () => {
    useShards.setState({ deployStatus: 'working', deployNote: null })
    useToast.getState().fail({ about: 'key', label: 'THE KEY WAS NOT BOUGHT', meta: 'HOSAKA did not finish it. Your sats are back on your HOSAKA balance.', mark: 'hosaka' })
    useShards.setState({ deployStatus: 'idle', deployError: 'HOSAKA could not compute it.' })
    expect(toast()).toBeNull()
    expect(useToast.getState().failure).toMatchObject({ label: 'NOT HIDDEN', meta: 'HOSAKA did not finish it. Your sats are back on your HOSAKA balance.' })
  })

  it('done: HIDDEN, brief', () => {
    useShards.setState({ deployStatus: 'working', deployNote: 'Sealing and publishing' })
    useShards.setState({ deployStatus: 'done', deployNote: null })
    expect(toast()?.label).toBe('HIDDEN')
    expect(toastClockMs(toast()!)).toBe(BRIEF_TOAST_MS)
  })

  it('failed: NOT HIDDEN with the reason, until tapped; put away when the error goes', () => {
    useShards.setState({ deployStatus: 'working' })
    useShards.setState({ deployStatus: 'error', deployNote: null, deployError: 'No relay took it.' })
    expect(toast()?.label).toBe('NOT HIDDEN')
    expect(toast()?.meta).toBe('No relay took it.')
    expect(toast()?.sticky).toBe(true)
    useShards.setState({ deployStatus: 'idle', deployError: null })
    expect(toast()).toBeNull()
  })

  it('the same refusal on the next press is said again after the toast was put away (review of #1010)', async () => {
    const { useCyberspace } = await import('../useCyberspace')
    useCyberspace.setState({ live: false })
    // A sector hint on a bag higher than a sector: refused before any work, the same words each time.
    useShards.setState({ deployHeight: 31, deployBag: { ...useShards.getState().deployBag, hint: [30, 30, 30] } })
    await useShards.getState().deploy()
    expect(toast()?.label).toBe('NOT HIDDEN')
    const words = toast()?.meta
    useToast.getState().dismiss()
    expect(toast()).toBeNull()
    await useShards.getState().deploy()
    expect(toast()?.label).toBe('NOT HIDDEN')
    expect(toast()?.meta).toBe(words)
  })

  it('a refusal before any work is said too', () => {
    useShards.setState({ deployStatus: 'error', deployError: 'Turn the hint off or hide lower.' })
    expect(toast()?.label).toBe('NOT HIDDEN')
  })

  it('a move moves', () => {
    useShards.setState({ pending: { type: 'audio', audio, move: { eventId: 'e1' } } })
    useShards.setState({ deployStatus: 'working', deployNote: 'Checking it is still where it was' })
    expect(toast()?.label).toBe('MOVING')
    useShards.setState({ pending: null, deployStatus: 'done' })
    expect(toast()?.label).toBe('MOVED')
  })

  it('never puts away a toast something else showed since', () => {
    useShards.setState({ deployStatus: 'working' })
    useToast.getState().show({ label: 'BUILD MODE ENDED', meta: '', mark: 'build' })
    useShards.setState({ deployStatus: 'idle' })
    expect(toast()?.label).toBe('BUILD MODE ENDED')
  })

  it('words and step lines', () => {
    expect(deployWords(null).working).toBe('HIDING')
    expect(deployWords({ type: 'chest', name: '', lock: null, requires: '', contents: [] } as never).done).toBe('SEALED')
    expect(stepLine('Sealing and publishing…')).toBe('Sealing and publishing')
    expect(stepLine(null)).toBe('')
  })
})
