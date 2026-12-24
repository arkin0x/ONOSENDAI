/** placeLock.test.ts: which tab may send a move from a place on the chain (lib/placeLock.ts). A tab is an import of the module with its own `navigator.locks`. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { webLocks } from '../../store/fixtures/webLocks'
import type { NostrEvent } from '../events'

const pk = 'a'.repeat(64)
/** An id with a name, as hex. */
const idOf = (name: string): string => Buffer.from(name).toString('hex').padEnd(64, '0')
const move = (name: string, from: string, by = pk): NostrEvent => ({ id: idOf(name), pubkey: by, kind: 3333, created_at: 1, content: '', sig: '', tags: [['A', 'hop'], ['e', idOf('spawn'), '', 'genesis'], ['e', idOf(from), '', 'previous']] })
const [x, y] = [move('x', 'home'), move('y', 'home')]

let all: ReturnType<typeof webLocks>
interface Tab { claim: (e: NostrEvent, over?: (id: string) => boolean, takeOver?: boolean) => Promise<string>; letGo: (e: NostrEvent) => void; sent: (e: NostrEvent) => void; close: () => void }
async function open(): Promise<Tab> {
  vi.resetModules()
  const m = await import('../placeLock')
  const { locks, close } = all.tab()
  const as = <T>(run: () => T): T => { vi.stubGlobal('navigator', { locks }); return run() }
  return { claim: (e, over, takeOver) => as(() => m.claimPlace(e, over, takeOver)), letGo: (e) => as(() => m.letGo(e)), sent: (e) => as(() => m.sentFrom(e)), close }
}
beforeEach(() => { all = webLocks() })
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

describe('one tab at a time sends from one place', () => {
  it('the first has it, also after it has sent; another place and another identity are free', async () => {
    const [a, b] = [await open(), await open()]
    expect(await a.claim(x)).toBe('ours')
    expect(await b.claim(y)).toBe('taken')
    a.sent(x)
    a.letGo(x)
    expect(await b.claim(y)).toBe('taken')
    expect(await a.claim(x)).toBe('ours')
    expect(await b.claim(move('z', 'x'))).toBe('ours')
    expect(await b.claim(move('w', 'home', 'b'.repeat(64)))).toBe('ours')
  })

  it('of both at the same moment, one', async () => {
    for (let i = 0; i < 20; i++) {
      const [a, b] = [await open(), await open()]
      const said = await Promise.all([a.claim(move(`x${i}`, `p${i}`)), b.claim(move(`y${i}`, `p${i}`))])
      expect(said.filter((s) => s === 'ours')).toHaveLength(1)
    }
  })

  it('a tab that did not send lets go; one that is gone has let go', async () => {
    const [a, b] = [await open(), await open()]
    await a.claim(x)
    a.letGo(x)
    await vi.waitFor(() => expect(all.held()).toEqual([]))
    expect(await b.claim(y)).toBe('ours')
    b.sent(y)
    expect(await a.claim(x)).toBe('taken')
    b.close()
    expect(await a.claim(x)).toBe('ours')
  })

  it('the very same move may be sent by both, and then a third tab still sends no other', async () => {
    const [a, b, c] = [await open(), await open(), await open()]
    await a.claim(x)
    a.sent(x)
    expect(await b.claim(x)).toBe('ours')
    b.sent(x)
    expect(await c.claim(y)).toBe('taken')
    a.close()
    expect(await c.claim(y)).toBe('taken')
    b.close()
    expect(await c.claim(y)).toBe('ours')
  })

  it('a move of the other tab that was set aside does not count, and its tab does not have the place any more', async () => {
    const [a, b] = [await open(), await open()]
    await a.claim(x)
    a.sent(x)
    expect(await b.claim(y, (id) => id === x.id)).toBe('ours')
    b.sent(y)
    expect(await a.claim(move('z', 'home'))).toBe('taken')
  })

  it('and after the limit the place is taken over', async () => {
    const [a, b] = [await open(), await open()]
    await a.claim(x)
    a.sent(x)
    expect(await b.claim(y, undefined, true)).toBe('ours')
    b.sent(y)
    expect(await a.claim(move('z', 'home'))).toBe('taken')
  })

  it('keeps the newest places only', async () => {
    const a = await open()
    const { KEPT_PLACES } = await import('../placeLock')
    for (let i = 0; i < KEPT_PLACES + 5; i++) { const e = move(`m${i}`, `p${i}`); await a.claim(e); a.sent(e) }
    await vi.waitFor(() => expect(all.held()).toHaveLength(2 * KEPT_PLACES))
    expect(await (await open()).claim(move('n', `p${KEPT_PLACES + 4}`))).toBe('taken')
  })

  it('with no Web Locks, locks that fail or that never answer, the notes decide as before', async () => {
    vi.resetModules()
    const m = await import('../placeLock')
    vi.stubGlobal('navigator', {})
    expect(await m.claimPlace(x)).toBe('ours')
    vi.stubGlobal('navigator', { locks: { request: () => Promise.reject(new DOMException('no', 'SecurityError')), query: () => Promise.reject(new Error('no')) } })
    expect(await m.claimPlace(x)).toBe('ours')
    vi.useFakeTimers()
    vi.stubGlobal('navigator', { locks: { request: () => new Promise(() => {}), query: () => new Promise(() => {}) } })
    const said = m.claimPlace(move('q', 'elsewhere'))
    await vi.advanceTimersByTimeAsync(m.LOCKS_ANSWER_MS)
    expect(await said).toBe('ours')
  })
})
