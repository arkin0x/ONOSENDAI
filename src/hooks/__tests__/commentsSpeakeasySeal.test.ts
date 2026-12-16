/**
 * commentsSpeakeasySeal.test.ts - SPEAKEASY MODE: a comment is signed only
 * where it was written (hooks/useComments.ts post, `written`). The room is
 * looked at again once the comment is sealed, before the signer is asked: a
 * quiet return to normal cyberspace landing while it is sealed signs and
 * publishes nothing. The harness is commentsSwitch.test.ts's. No relay is
 * touched.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { finalizeEvent } from 'nostr-tools/pure'

interface Slot { deps?: unknown[]; value?: unknown; cleanup?: () => void }
let slots: Slot[] = []
let si = 0
let pending: Array<() => void> = []
let dirty = false
const flags = vi.hoisted(() => ({ inRender: false }))
const same = (a?: unknown[], b?: unknown[]): boolean => !!a && !!b && a.length === b.length && a.every((d, n) => d === b[n])
// The real module under the hooks this test drives: the store chain reaches createContext (lib/parts.ts via store/portalDraft.ts).
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  useState: (init: unknown) => {
    const k = si++
    slots[k] ??= { value: typeof init === 'function' ? (init as () => unknown)() : init }
    const slot = slots[k]
    return [slot.value, (v: unknown) => { slot.value = typeof v === 'function' ? (v as (p: unknown) => unknown)(slot.value) : v; dirty = true }]
  },
  useMemo: (fn: () => unknown, deps: unknown[]) => {
    const k = si++
    if (slots[k] && same(slots[k].deps, deps)) return slots[k].value
    slots[k] = { deps, value: fn() }
    return slots[k].value
  },
  useCallback: (fn: unknown) => { si++; return fn },
  useEffect: (fn: () => void | (() => void), deps?: unknown[]) => {
    const k = si++
    const prev = slots[k]
    if (prev && same(prev.deps, deps)) return
    slots[k] = { deps, cleanup: prev?.cleanup }
    pending.push(() => { prev?.cleanup?.(); slots[k] = { deps, cleanup: fn() || undefined } })
  },
}))

const relay = vi.hoisted(() => ({ events: [] as unknown[], published: [] as Array<{ content: string; pubkey: string }> }))
vi.mock('../../lib/relay', () => ({
  queryChecked: vi.fn(async () => ({ events: relay.events, trouble: null })),
  publish: vi.fn(async (ev: { content: string; pubkey: string }) => { relay.published.push(ev); return { ok: true } }),
  onCanonicalSignIn: () => () => {},
}))
// The real crypto, with the key derivation watched: it must never run in
// render, and above 20 it refuses exactly as cyberspace-core does.
vi.mock('../../lib/shardCrypto', async (orig) => {
  const real = await orig<typeof import('../../lib/shardCrypto')>()
  return {
    ...real,
    regionKeyAt: vi.fn((_at: unknown, height: number, max: number) => {
      if (flags.inRender) throw new Error('regionKeyAt called during render')
      if (height > max) throw new Error(`height ${height} exceeds maxComputeHeight ${max}`)
      return { key: new Uint8Array(32).fill(7), lookupId: 'l'.repeat(64) }
    }),
  }
})
/** Runs while a comment is sealed, before it is handed back to be signed. */
const seal = vi.hoisted(() => ({ during: null as null | (() => void) }))
vi.mock('../../lib/comments', async (orig) => {
  const real = await orig<typeof import('../../lib/comments')>()
  return { ...real, sealedComment: async (...args: Parameters<typeof real.sealedComment>) => { const t = await real.sealedComment(...args); seal.during?.(); return t } }
})
const worker = vi.hoisted(() => ({ resolve: null as null | ((k: { key: Uint8Array; lookupId: string }) => void) }))
vi.mock('../../lib/regionKeyOffThread', () => ({
  regionKeyOffThread: vi.fn(() => {
    if (flags.inRender) throw new Error('regionKeyOffThread called during render')
    return new Promise((resolve) => { worker.resolve = resolve })
  }),
}))
const limit = vi.hoisted(() => ({ ceiling: 20 }))
vi.mock('../../lib/deployPlan', () => ({ localKeyCeiling: () => limit.ceiling }))

const SK = new Uint8Array(32).fill(3)
const signed: string[] = []
/** Runs once the signature is made, before it is handed back (a bunker answering after a switch). */
const afterSign = { run: null as null | (() => void) }
const cs = {
  identity: { pubkey: '' },
  signEvent: async (t: Parameters<typeof finalizeEvent>[0]) => { signed.push(cs.identity.pubkey); const ev = finalizeEvent(t, SK); afterSign.run?.(); return ev },
}
vi.mock('../../store/useCyberspace', () => ({
  MAX_COMPUTE_HEIGHT: 20,
  useCyberspace: Object.assign((sel: (s: typeof cs) => unknown) => sel(cs), { getState: () => cs }),
}))
const mutes = { muted: { pubkeys: new Set<string>(), items: new Set<string>() } }
vi.mock('../../store/useMutes', () => ({ useMutes: (sel: (s: typeof mutes) => unknown) => sel(mutes) }))

const { useComments } = await import('../useComments')
const { regionKeyAt } = await import('../../lib/shardCrypto')
const { regionKeyOffThread } = await import('../../lib/regionKeyOffThread')
const { queryChecked } = await import('../../lib/relay')
const { bytesToHex } = await import('../../lib/events')
type Subject = import('../../lib/comments').CommentSubject

/** Render, run the effects it queued, and render again while state changed. */
function render(subject: Subject | null): ReturnType<typeof useComments> {
  let out!: ReturnType<typeof useComments>
  for (let n = 0; n < 10; n++) {
    si = 0
    pending = []
    dirty = false
    flags.inRender = true
    try { out = useComments(subject) } finally { flags.inRender = false }
    for (const run of pending) run()
    if (!dirty) return out
  }
  return out
}

/** Let the hook's promises settle and render again, a few rounds (a key, then the read it starts). */
async function settle(subject: Subject | null): Promise<ReturnType<typeof useComments>> {
  let out = render(subject)
  for (let round = 0; round < 4; round++) {
    for (let n = 0; n < 5; n++) await new Promise((r) => setTimeout(r, 0))
    out = render(subject)
  }
  return out
}

const AUTHOR = 'a'.repeat(64)
const BAG_KEY = new Uint8Array(32).fill(9)
const subjectAt = (height: number, bagKeyHex?: string): Subject => ({
  author: AUTHOR, lookupId: 'd'.repeat(64), itemId: 'e'.repeat(64), type: 'message',
  at: { x: 1n << 40n, y: 5n, z: 7n }, height, ...(bagKeyHex ? { bagKeyHex } : {}),
})

beforeEach(() => {
  slots = []
  relay.events = []
  relay.published = []
  worker.resolve = null
  limit.ceiling = 20
  cs.identity.pubkey = 'a1'.repeat(32)
  signed.length = 0
  seal.during = null
  afterSign.run = null
  vi.mocked(regionKeyAt).mockClear()
  vi.mocked(regionKeyOffThread).mockClear()
  vi.mocked(queryChecked).mockClear()
})

const { enterSpeakeasy, exitSpeakeasy, setSpeakeasyHere, useSpeakeasyMode } = await import('../../store/speakeasyMode')
const { composedIn } = await import('../../lib/speakeasyRoute')
const { useToast } = await import('../../store/useToast')
const ROOM = { region: 'abc', name: 'backroom', url: 'wss://relay.onosendai.tech/C/abc', created_at: 1 }
function enter(): void {
  setSpeakeasyHere('abc' + '0'.repeat(61), [ROOM])
  expect(enterSpeakeasy(ROOM)).toBe(true)
}

describe('a quiet return while a comment is sealed', () => {
  beforeEach(() => {
    useSpeakeasyMode.setState({ place: null, here: [], active: null })
    useToast.setState({ toast: null })
  })

  it('written inside, the speakeasy lost while it is sealed: nothing signed or published, and the toast says so', async () => {
    const subject = subjectAt(25, bytesToHex(BAG_KEY))
    const state = await settle(subject)
    enter()
    const written = composedIn()
    seal.during = () => { exitSpeakeasy() }
    expect(await state.post('said inside', undefined, written)).toBe(false)
    expect(signed).toEqual([])
    expect(relay.published).toHaveLength(0)
    expect(useToast.getState().toast).toMatchObject({ label: 'NOT SENT', meta: 'Kept in backroom' })
    // No toast chip on screen here (an item card open): the section's own line says it too.
    expect((await settle(subject)).error).toBe('Not sent. Kept in backroom.')
  })

  it('written and sealed inside, still inside: it goes out', async () => {
    const subject = subjectAt(25, bytesToHex(BAG_KEY))
    const state = await settle(subject)
    enter()
    expect(await state.post('said inside', undefined, composedIn())).toBe(true)
    expect(relay.published).toHaveLength(1)
  })

  it('written outside, a speakeasy entered while it is sealed: nothing signed (it was meant for outside)', async () => {
    const subject = subjectAt(25, bytesToHex(BAG_KEY))
    const state = await settle(subject)
    const written = composedIn()
    seal.during = () => { enter() }
    expect(await state.post('said outside', undefined, written)).toBe(false)
    expect(signed).toEqual([])
    expect(relay.published).toHaveLength(0)
  })
})
