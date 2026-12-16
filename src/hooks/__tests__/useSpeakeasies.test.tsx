/**
 * useSpeakeasies.test.tsx: the speakeasies a coordinate stands in, from a
 * lookup (hooks/useSpeakeasies.ts). Moved here from the Position panel's
 * speakeasy line's tests when the red door chip replaced that line (decision
 * 4, ruled 12-12). The fetch is a stub: nothing goes out.
 */
import { describe, expect, it } from 'vitest'
import { mountHook, settle } from '../../test/hookRoot'
import { createSpeakeasyLookup, type Speakeasy, type SpeakeasyLookup } from '../../lib/speakeasy'
import { useSpeakeasies } from '../useSpeakeasies'

const HEAD = '0fe6b3deeb67e952f852e8c1df15' + 'a'.repeat(36)
const PLAIN: Speakeasy = { region: '0fe6', name: null, url: 'wss://relay.onosendai.tech/C/0fe6', created_at: 1762300000 }

function fakeLookup(list: Speakeasy[]): SpeakeasyLookup {
  return { update: () => undefined, current: () => list, subscribe: () => () => undefined, watch: () => () => undefined }
}

describe('mounted again after the head moved (a component that unmounts and mounts again)', () => {
  const REGION = '0fe6b3deeb67e952f852e8c1df15'
  const OUT = 'f'.repeat(64)

  it('the first render already leaves out a speakeasy the head has left: no flash', async () => {
    const fetchFn = (async () => new Response(JSON.stringify({ speakeasies: [{ region: REGION, name: null, url: `wss://relay.onosendai.tech/C/${REGION}`, created_at: 1 }] }), { status: 200 })) as unknown as typeof fetch
    const lookup = createSpeakeasyLookup({ fetchFn, base: 'https://relay.onosendai.tech', debounceMs: 1 })
    const seen: string[][] = []
    const hook = (c: string | null): Speakeasy[] => { const r = useSpeakeasies(c, false, lookup); seen.push(r.map((s) => s.region)); return r }
    const a = mountHook(hook, HEAD)
    await new Promise((r) => setTimeout(r, 20))
    await settle()
    expect(a.current().map((s) => s.region)).toEqual([REGION])
    await a.unmount()
    seen.length = 0
    const b = mountHook(hook, OUT)
    await settle()
    expect(seen.length).toBeGreaterThan(0)
    for (const render of seen) expect(render).toEqual([])
    await b.unmount()
  })

  it('and keeps the very same list while nothing changes', async () => {
    const lookup = fakeLookup([PLAIN])
    const lists: Speakeasy[][] = []
    const h = mountHook((c: string | null) => { const r = useSpeakeasies(c, false, lookup); lists.push(r); return r }, HEAD)
    await settle()
    await h.render(HEAD)
    expect(lists.length).toBeGreaterThan(1)
    expect(new Set(lists).size).toBe(1)
    await h.unmount()
  })
})
