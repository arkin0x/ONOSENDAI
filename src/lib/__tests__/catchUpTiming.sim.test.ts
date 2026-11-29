/**
 * catchUpTiming.sim.test.ts - how long catching up takes on a slow phone link,
 * with the owner's real chain (18,250 moves, 140 MB), the real relay.ts and
 * chains.ts and the real nostr-tools pool, over the throttled link of
 * throttledLink.ts on a fake clock. An estimate, not a test of the app:
 * skipped unless CATCHUP_SIM_CHAIN names a JSONL copy of the chain (and
 * CATCHUP_SIM_SPAWN its spawn), so the usual runs never read 140 MB.
 *
 * The driver does what lib/selfSync.ts does around each attempt: every answer
 * kept as it lands (lib/ownBacklog.ts), an attempt cut short tried again
 * after CATCH_UP_RETRY_MS with what was kept handed over as held, until the
 * chain is whole. Network time only: the signature checks run in a worker
 * beside the downloads, and their cost is reported apart.
 */

import { describe, expect, it, vi } from 'vitest'
import { appendFileSync, readFileSync } from 'node:fs'

vi.unmock('../relay')

const env = vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
    removeItem: (k: string) => { m.delete(k) },
    clear: () => { m.clear() },
  }
  return { chain: process.env.CATCHUP_SIM_CHAIN, spawn: process.env.CATCHUP_SIM_SPAWN }
})

import { abandoned, installLink } from './throttledLink'
import { chainGap, type NostrEvent } from '../events'
import { useRelays } from '../../store/useRelays'
import { CATCH_UP_RETRY_MS, CATCH_UP_DEADLINE_MS } from '../selfSync'
import * as chains from '../chains'
import { dropRelays } from '../relay'

const PUB1 = 'wss://pub1.example/'
const PUB2 = 'wss://pub2.example/'
const CANON = 'wss://relay.onosendai.tech/'

const run = env.chain && env.spawn ? describe : describe.skip

run('catch-up timing over a throttled link (estimate)', () => {
  vi.setConfig({ testTimeout: 20 * 60_000 })
  const load = (): { spawn: NostrEvent; chain: NostrEvent[] } => {
    const spawn = JSON.parse(readFileSync(env.spawn!, 'utf8')) as NostrEvent
    const chain = readFileSync(env.chain!, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as NostrEvent)
    chain.sort((a, b) => a.created_at - b.created_at || (a.id < b.id ? -1 : 1))
    return { spawn, chain }
  }
  let data: ReturnType<typeof load> | null = null

  const cases: Array<{ behind: number | 'all'; mbit: number }> = [
    { behind: 4_700, mbit: 10 },
    { behind: 4_700, mbit: 2 },
    { behind: 'all', mbit: 10 },
    { behind: 'all', mbit: 2 },
  ]
  for (const c of cases) {
    it(`${c.behind === 'all' ? 'the whole chain' : `${c.behind} moves behind`} at ${c.mbit} Mbit/s`, async () => {
      data ??= load()
      const { spawn, chain } = data
      dropRelays([CANON, PUB1, PUB2, 'wss://cyberspace.nostr1.com/'])
      // The page size learned on the case before (this branch's chains.ts; nothing on the base).
      ;(chains as unknown as { resetPageSize?: () => void }).resetPageSize?.()
      vi.useFakeTimers()
      const link = installLink({ bytesPerSec: (c.mbit * 1e6) / 8, latencyMs: 80 })
      const all = [spawn, ...chain]
      link.relays.set(CANON, { events: all })
      link.relays.set(PUB1, { events: all })
      link.relays.set(PUB2, { events: all })
      useRelays.getState().reset()
      useRelays.getState().add(PUB1)
      useRelays.getState().add(PUB2)
      const pk = spawn.pubkey
      const have = c.behind === 'all' ? [spawn] : all.slice(0, all.length - c.behind)
      const haveIds = new Set(have.map((e) => e.id))
      const head = all[all.length - 1]
      const kept = new Map<string, NostrEvent>()
      const t0 = Date.now()
      let attempts = 0
      let done = false
      const whole = (): boolean => kept.has(head.id) && chainGap([...have, ...kept.values()], spawn.id) === null
      const drive = async (): Promise<void> => {
        let idle = 0
        while (!whole()) {
          attempts++
          const before = kept.size
          const known = [...have, ...kept.values()]
          const onAnswers = (answers: Array<{ events: NostrEvent[] }>): void => { for (const a of answers) for (const e of a.events) if (!haveIds.has(e.id)) kept.set(e.id, e) }
          const since = c.behind === 'all' ? undefined : have[have.length - 1].created_at
          const opts = { onAnswers, deadline: Date.now() + CATCH_UP_DEADLINE_MS, headOnly: kept.size > 0 }
          try {
            // The load's self-check when nothing is held; the focus catch-up otherwise.
            if (since === undefined) await chains.askChainEvents(pk, spawn.id, known, opts)
            else await chains.fetchChainEvents(pk, spawn.id, known, since, opts)
          } catch { /* a hole: kept, tried again */ }
          if (whole()) break
          idle = kept.size > before ? 0 : idle + 1
          const wait = CATCH_UP_RETRY_MS[Math.min(idle, CATCH_UP_RETRY_MS.length - 1)]
          await new Promise((r) => setTimeout(r, wait))
        }
        done = true
      }
      const cap = 40 * 60_000
      const p = drive()
      while (!done && Date.now() - t0 < cap) await vi.advanceTimersByTimeAsync(250)
      const secs = (Date.now() - t0) / 1000
      const reqs = link.log.filter((l) => l.type === 'REQ')
      const abandonedPages = abandoned(link.log).length
      const line = `[sim] ${c.behind} behind @ ${c.mbit} Mbit/s: ${done ? 'done' : 'NOT DONE'} in ${secs.toFixed(1)} s, ${attempts} attempts, ${reqs.length} REQs, ${(link.bytes / 1e6).toFixed(1)} MB on the link, abandoned-before-EOSE ${abandonedPages}, kept ${kept.size}/${all.length - have.length}`
      if (process.env.CATCHUP_SIM_LOG) appendFileSync(process.env.CATCHUP_SIM_LOG, `${line}\n` + link.log.map((l) => `${((l.at - t0) / 1000).toFixed(2)} ${l.type} ${l.url} ${l.sub} ${l.sent ?? ''} ${JSON.stringify((l.filters ?? []).map((f) => ({ ...f, authors: undefined, kinds: undefined, '#e': f['#e'] ? 1 : undefined, ids: Array.isArray(f.ids) ? f.ids.length : undefined })))}`).join('\n') + '\n')
      if (process.env.CATCHUP_SIM_OUT) appendFileSync(process.env.CATCHUP_SIM_OUT, `${line}\n`)
      vi.useRealTimers()
      if (!done) void p.catch(() => {})
      expect(true).toBe(true)
    })
  }
})
