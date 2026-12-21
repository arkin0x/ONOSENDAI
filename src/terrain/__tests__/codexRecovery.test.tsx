/**
 * codexRecovery.test.tsx - the CODEX's way back to visits lost in a derezz, wired end to end (owner, 2026-12-21): the
 * CODEX drawn asks the main relay for the rides of earlier chains and shows them; an answer cut off is never taken for
 * the whole; and the app watches for a derezz. Only the socket is stood in for (lib/relay.ts queryEach).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { addEventListener?: unknown }).addEventListener ??= () => {}
;(globalThis as { removeEventListener?: unknown }).removeEventListener ??= () => {}
vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
    key: () => null,
    get length() { return mem.size },
  }
})

const relay = vi.hoisted(() => ({
  filters: [] as Array<Record<string, unknown>>,
  only: [] as unknown[],
  answer: (_f: Record<string, unknown>): { outcome: string; events: unknown[] } => ({ outcome: 'answered', events: [] }),
}))
vi.mock('../../lib/relay', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/relay')>()
  return {
    ...real,
    queryEach: vi.fn(async (f: Record<string, unknown>, _wait: number, opts: { only?: string[] } = {}) => {
      relay.filters.push(f)
      relay.only.push(opts.only)
      return [{ url: real.CYBERSPACE_RELAY.replace(/\/*$/, '/'), reason: '', ...relay.answer(f) }]
    }),
  }
})
vi.mock('../../store/codexPinsLive', () => ({ startCodexPins: () => {} }))
vi.mock('../../store/miningStats', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../store/miningStats')>()), nudgeMining: vi.fn() }))

import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { hyperjumpTemplate, spawnTemplate, type NostrEvent } from '../../lib/events'
import { CYBERSPACE_RELAY } from '../../lib/relay'
import { forgetCodexFinds } from '../../store/codexFinds'
import { forgetCodexPast } from '../../store/codexPast'
import { useCyberspace } from '../../store/useCyberspace'
import { mount, textOf, type Mounted } from '../../test/elementRoot'
import { BagCodex, resetCodexSection } from '../BagCodex'

const sk = generateSecretKey()
const ME = getPublicKey(sk)
const T = 1_765_000_000
const spawn = finalizeEvent(spawnTemplate(ME, T + 1_000), sk) as NostrEvent
const ride = (to: number, at: number): NostrEvent => finalizeEvent(hyperjumpTemplate({ createdAt: at, genesisId: '4'.repeat(64), previousId: '2'.repeat(64), prevCoordHex: ME, toCoordHex: '56db6db6db6db6db6db6db3e27c436f9d3b79fb5fc6457798936b3e749e38f56', fromHeight: 100, toHeight: to, rootHex: '3'.repeat(64), mp: 'aa', mnHex: '0'.repeat(16) }), sk) as NostrEvent
const RIDES = [ride(0, T + 300), ride(525_100, T + 200), ride(500_000, T + 100)]
const matching = (f: Record<string, unknown>): NostrEvent[] => RIDES
  .filter((e) => e.created_at <= (f.until as number) && (!f['#B'] || (f['#B'] as string[]).includes(e.tags.find((t) => t[0] === 'B')![1]!)))
  .slice(0, f.limit as number)

const settle = async (): Promise<void> => { for (let i = 0; i < 40; i++) await new Promise((r) => setTimeout(r, 1)) }
async function landmarks(): Promise<Mounted> {
  const m = await mount(createElement(BagCodex))
  await settle()
  const chip = m.all().find((h) => h.type === 'button' && String(h.props.className ?? '').includes('codex__section') && textOf(h) === 'LANDMARKS')!
  ;(chip.props.onClick as () => void)()
  await settle()
  return m
}
const names = (m: Mounted): string[] => m.all().filter((h) => String(h.props.className ?? '') === 'codex__name').map((h) => textOf(h))

beforeEach(() => {
  localStorage.clear()
  forgetCodexFinds()
  forgetCodexPast()
  resetCodexSection()
  relay.filters = []
  relay.only = []
  useCyberspace.setState({ identity: { pubkey: ME, npub: 'npub1test' }, events: [spawn], genesisId: spawn.id, prevEventId: spawn.id })
})

describe('the CODEX opened after a derezz', () => {
  it('asks the main relay for the rides of the chains before, and shows the famous blocks they reached', async () => {
    relay.answer = (f) => ({ outcome: 'answered', events: matching(f) })
    const m = await landmarks()
    expect(names(m)).toEqual(['Genesis block', 'Cyber City', 'Hearthlight Christmas Village'])
    expect(relay.filters.every((f) => (f.authors as string[]).join() === ME && (f.until as number) <= spawn.created_at)).toBe(true)
    expect(relay.only.every((o) => (o as string[]).join() === CYBERSPACE_RELAY)).toBe(true)
    m.unmount()
    // Read in full: opened again, nothing is asked.
    const n = relay.filters.length
    ;(await landmarks()).unmount()
    expect(relay.filters).toHaveLength(n)
  })

  it('a relay that ran out of time, with some rides sent or none, has not answered in full: the next opening asks again', async () => {
    relay.answer = (f) => ({ outcome: 'unreachable', events: f['#B'] ? [] : matching(f).slice(0, 1) })
    const m = await landmarks()
    expect(names(m)).toEqual(['Genesis block', 'Cyber City', 'Hearthlight Christmas Village'])
    m.unmount()
    const n = relay.filters.length
    relay.answer = () => ({ outcome: 'answered', events: [] })
    ;(await landmarks()).unmount()
    expect(relay.filters.length).toBeGreaterThan(n)
  })

  it('the app watches for a derezz from its start', () => {
    const app = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8')
    expect(app).toMatch(/useEffect\(\(\) => \{[^\n]*\bstartCodexFinds\(\);[^\n]*\}, \[\]\)/)
  })
})
