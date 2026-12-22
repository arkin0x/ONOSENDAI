/**
 * spareRandom.test.ts - tabs, a full disk, silent relays, respawns and a second device, in any order: the states a move
 * goes through on this device (lib/spareLines.ts MoveState) and the steps between them are the ones allowed below, and
 * at the end no move is lost, none that was set aside was sent, no two from one place were, and a chain is dead only
 * when the relays really have a fork.
 *
 * Two tabs are two imports of the store over one localStorage and one IndexedDB (spareKeyTabs.test.ts). No network.
 * More runs, or the same again: SPARE_RUNS and SPARE_SEED.
 */

import { provedHop } from '../fixtures/provedHop'
import { spareMoves, spareRecord } from '../fixtures/spareMoves'
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { const g = globalThis as unknown as { __rm?: string[] }; if (m.has(k)) (g.__rm ??= []).push(`${k} = ${m.get(k)} @@ ${new Error().stack!.split('\n').slice(2, 7).map((l) => l.replace(/^.*at (\S+).*?([\w.]+:\d+):\d+\)?$/, '$1 $2')).join(' < ')}`); m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})
/** The relays: what they hold, what they were handed, and whether they answer. */
const world = vi.hoisted(() => ({
  held: new Map<string, unknown>(), handed: new Set<string>(), up: true, looks: 0, asked: 0, pk: '', rnd: (): number => 0, bad: [] as string[], ops: [] as string[],
  take(e: unknown): Promise<{ ok: true } | { ok: false; reason: string }> {
    const id = (e as { id: string }).id
    world.ops.push(`>${id.slice(0, 4)}${world.up ? '' : '?'}`)
    if (localStorage.getItem(`onosendai:chain-unsaved:${world.pk}:aside.${id}`) !== null) world.bad.push(`sent though set aside ${id.slice(0, 4)}`)
    world.handed.add(id)
    // Silent relays may still have got it.
    if (world.up || world.rnd() < 0.4) world.held.set(id, e)
    return Promise.resolve(world.up ? { ok: true } : { ok: false, reason: 'no answer' })
  },
  look(): unknown[] | null { if (world.up) world.looks++; return world.up ? [...world.held.values()] : null },
}))
vi.mock('../../lib/workers', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/workers')>()), postProof: vi.fn(), cancelProof: vi.fn() }))
vi.mock('../../lib/chains', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/chains')>()), fetchChainEvents: vi.fn(async () => []), confirmChainEvents: vi.fn(async (_who: string, _spawn: string, _have: unknown[], o?: { counted?: boolean }) => { if (o?.counted) world.asked++; return world.look() }) }))
vi.mock('../../lib/relay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/relay')>()),
  publish: (e: unknown) => world.take(e),
  publishOnceTo: (_: string, e: unknown) => world.take(e),
  countRelay: async () => 0,
  askRelay: async () => ({ outcome: 'answered', events: [] }),
  publishMany: (urls: string[]) => Promise.resolve({ ok: true as const, accepted: urls }),
}))

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { nip19 } from 'nostr-tools'
import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { hopTemplate, positionHex, spawnTemplate, type NostrEvent } from '../../lib/events'

interface Who { sk: Uint8Array; pk: string; chain: NostrEvent[] }
let me: Who

/** An identity standing away from the lines of the 2^12 grid (a hop over one can take seconds to prove), with a chain of six. */
function identity(): Who {
  for (;;) {
    const sk = generateSecretKey()
    const pk = getPublicKey(sk)
    const home = coordToXyz(hexToCoord(pk))
    if ([home.x, home.y, home.z].some((v) => (v & 4095n) < 50n || (v & 4095n) > 4045n)) continue
    const at = (k: number): { x: bigint; y: bigint; z: bigint } => ({ x: home.x + BigInt(k), y: home.y, z: home.z })
    const chain: NostrEvent[] = [finalizeEvent(spawnTemplate(pk, 1_000), sk) as NostrEvent]
    for (let k = 1; k < 6; k++) {
      chain.push(finalizeEvent(hopTemplate({
        createdAt: 1_000 + k, genesisId: chain[0].id, previousId: chain[k - 1].id, prevCoordHex: k === 1 ? pk : positionHex(at(k - 1), home.plane),
        to: at(k), plane: home.plane, proofHash: '0'.repeat(64), mn: '0'.repeat(16), mp: '00',
      }), sk) as NostrEvent)
    }
    return { sk, pk, chain }
  }
}

interface Tab {
  store: typeof import('../useCyberspace')
  rows: typeof import('../../lib/chainStore')
  publisher: typeof import('../../lib/publisher')
  toast: () => { label: string; meta: string; sticky?: boolean } | null
  S: () => ReturnType<typeof import('../useCyberspace')['useCyberspace']['getState']>
}

const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms))
const opened: Tab[] = []

async function openTab(who: Who = me): Promise<Tab> {
  localStorage.setItem('onosendai:nsec', nip19.nsecEncode(who.sk))
  vi.resetModules()
  const store = await import('../useCyberspace')
  const rows = await import('../../lib/chainStore')
  // A tab cannot be closed here: one killed must not come back half a minute later and save after all.
  rows.setRowsPatience({ retry: 3_600_000 })
  await store.savedChainLoaded()
  store.useCyberspace.setState({ selfCheck: { pubkey: who.pk, status: 'none' } })
  const { useToast } = await import('../useToast')
  const publisher = await import('../../lib/publisher')
  const tab = { store, rows, publisher, S: store.useCyberspace.getState, toast: () => useToast.getState().toast }
  opened.push(tab)
  return tab
}

/** The identity's chain in the database: the relays have all of it but its last move, so there is an answer left to save. */
async function seed(who: Who): Promise<void> {
  vi.resetModules()
  const db = await import('../../lib/chainDb')
  db.writeStoredChain(who.pk, { events: who.chain, published: who.chain.slice(0, 5).map((e) => e.id), stats: { hops: 3 }, held: false, savedAt: 1 }, false)
  await db.chainWritesSettled()
  db.closeChainDb()
  await openTab(who)
}

async function signMove(tab: Tab, axis: 'x' | 'y' = 'x'): Promise<string> {
  const S = tab.S
  tab.store.useCyberspace.setState({ pendingTarget: { ...S().position, [axis]: S().position[axis] + 1n } })
  await S().applyProofMessage({ type: 'done', id: 0, mode: 'hop', elapsedMs: 1, ...provedHop(S()), terrainK: 8, lca: { x: 1, y: 0, z: 0 }, totalOps: 1, prevEventId: S().prevEventId })
  return S().prevEventId
}

/** A disk with no room for another move, though an answer about one it has still fits. Returns what makes room again. */
function noRoomForMoves(...whose: Who[]): () => void {
  const heads = new Set(whose.map((w) => w.chain[5].id))
  const proto = IDBObjectStore.prototype as unknown as { put: (...x: unknown[]) => unknown }
  const real = proto.put
  proto.put = function (this: IDBObjectStore, ...x: unknown[]) {
    if (this.name === 'chains' && !heads.has((x[0] as { headId: string }).headId)) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    return real.apply(this, x)
  }
  const back = (): void => { proto.put = real }
  putBack.push(back)
  return back
}


const putBack: Array<() => void> = []
beforeEach(() => {
  vi.stubGlobal('fetch', async (url: unknown) => {
    if (!String(url).includes('version.json')) throw new Error('no network')
    return { ok: true, json: async () => ({ build: 'deployed', minChainEpoch: 2, chainStore: 2 }) }
  })
  vi.spyOn(console, 'warn').mockImplementation((...x: unknown[]) => { world.ops.push(`{${String(x[0]).replace('[chain] ', '').slice(0, 50)}}`) })
})
afterEach(async () => {
  while (putBack.length > 0) putBack.pop()!()
  for (const t of opened.splice(0)) t.store.useCyberspace.setState({ live: false })
  await tick(30)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const prevOf = (e: NostrEvent): string | undefined => e.tags.find((g) => g[3] === 'previous')?.[1]
/** Whether the relays really have two moves from one place. A chain that is dead of that has no line to choose. */
function forkedOut(): boolean {
  const from = ([...world.held.values()] as NostrEvent[]).map(prevOf).filter((p) => p !== undefined)
  return new Set(from).size < from.length
}

/** What this device says of a move, read as a page just opened would: `gone` when it is in no rows, record, note or mark. */
type Seen = 'gone' | 'unsent' | 'unknown' | 'handed' | 'aside' | 'confirmed'
/** The steps a move may take between two looks. What was set aside, or handed over, or is on a relay, is never forgotten. */
const STEPS: Record<Seen, Seen[]> = {
  gone: ['unsent', 'unknown', 'handed', 'aside', 'confirmed'],
  unsent: ['unknown', 'handed', 'aside', 'confirmed', 'gone'],
  // To `unsent`: in the rows and its record gone, then kept once more by a page that had read that record.
  unknown: ['unsent', 'handed', 'aside', 'confirmed', 'gone'],
  handed: ['aside', 'confirmed'],
  aside: ['confirmed'],
  confirmed: [],
}

const RUNS = Number(process.env.SPARE_RUNS ?? 160)
it('every move goes only from state to state as it may, none is lost, and only a fork the relays have is one', async () => {
  const seedOf = Number(process.env.SPARE_SEED ?? Date.now() % 4294967296) >>> 0
  let state = seedOf
  const rnd = world.rnd = (): number => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296 }
  const failures: string[] = []
  const count = { signed: 0, handed: 0, aside: 0, dead: 0, asked: 0, steps: new Map<string, number>() }
  for (let run = 0; run < RUNS; run++) {
    localStorage.clear(); (globalThis as unknown as { __rm?: string[] }).__rm = []
    localStorage.setItem('onosendai:live', '0')
    ;(globalThis as { indexedDB?: IDBFactory }).indexedDB = new IDBFactory()
    world.held.clear(); world.handed.clear(); world.up = true; world.looks = 0; world.asked = 0
    const ops = world.ops = [] as string[]
    const bad = world.bad = [] as string[]
    const mode = (['', 'respawn', 'device', 'device, all told'] as const)[run % 4]
    // Another device moves; `all told`: every tab hears of it at once, and its version is kept each time.
    const device = mode.startsWith('device')
    const told = mode === 'device, all told'
    me = identity()
    world.pk = me.pk
    await seed(me)
    for (const e of me.chain) world.held.set(e.id, e)
    const name = (id: string): string => id.slice(0, 4)
    const all = new Map<string, NostrEvent>()
    const tabs: Tab[] = []
    let room: (() => void) | null = null
    let chose = 0

    vi.resetModules()
    const db = await import('../../lib/eventDb/connection')
    const { readChain } = await import('../../lib/eventDb/chainRows')
    const { moveStates } = await import('../../lib/spareKey')
    const last = new Map<string, { seen: Seen; looks: number; chose: number }>()
    const look = async (): Promise<Set<string>> => {
      const r = await db.withEventDb((d) => readChain(d, me.pk))
      db.closeEventDb()
      const rows = new Set(r!.events.map((e) => e.id))
      const acked = new Set(r!.published)
      const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).join(' ')
      const records = new Set(spareMoves(me.pk).map((e) => e.id))
      const of = moveStates(me.pk, (id) => acked.has(id))
      for (const id of all.keys()) {
        const seen: Seen = rows.has(id) || records.has(id) || keys.includes(id) ? of(id) as Seen : 'gone'
        const was = last.get(id)
        if (was?.seen === seen) continue
        last.set(id, { seen, looks: world.looks, chose })
        if (!was) continue
        const step = `${was.seen} to ${seen}`
        count.steps.set(step, (count.steps.get(step) ?? 0) + 1)
        // A chain a respawn ended need not be kept here. But a mark goes only once a relay has the move.
        const now = r!.events[0]?.id
        const ended = id !== now && !all.get(id)!.tags.some((g) => g[1] === now)
        const over = mode === 'respawn' && seen === 'gone' && (was.seen === 'aside' ? world.held.has(id) : ended)
        if (!STEPS[was.seen].includes(seen) && !over) {
          const rm = ((globalThis as unknown as { __rm?: string[] }).__rm ?? []).filter((x) => x.includes(id)).map((x) => `RM ${x.split(' = ')[0].slice(-14)} sent=${/"sent":(\d)/.exec(x)?.[1] ?? '-'} by ${x.split('@@')[1]}`)
          const recs = spareMoves(me.pk).map((e) => `${name(e.id)}:${of(e.id)}`)
          bad.push(`${name(id)} went from ${step} ;; rows [${r!.events.map((e) => name(e.id)).slice(5).join(' ')}] genesis ${name(now ?? 'none')} mine ${name(me.chain[0].id)} recs [${recs.join(' ')}] held [${[...world.held.keys()].map(name).slice(-8).join(' ')}] ;; ${rm.join(' ;; ')}`)
        }
        if (step === 'handed to aside' && mode !== 'respawn' && !forkedOut() && was.looks === world.looks && was.chose === chose) bad.push(`${name(id)} was handed over and set aside with nobody asked`)
        if (seen === 'confirmed' && !world.held.has(id)) bad.push(`${name(id)} is said to be on a relay and is not`)
      }
      return rows
    }

    const settle = async (t: Tab): Promise<void> => { await Promise.race([t.rows.chainRowsSettled(), tick(1_500)]) }
    const open = async (live: boolean): Promise<Tab> => {
      const t = await openTab()
      t.S().setPublishStatuses([[me.chain[5].id, 'ok']])
      await settle(t)
      t.publisher.startPublisher()
      if (live) t.store.useCyberspace.setState({ live: true })
      return t
    }
    const step = async (t: Tab, axis: 'x' | 'y'): Promise<void> => {
      const before = new Set(t.S().events.map((e) => e.id))
      await Promise.race([signMove(t, axis).catch(() => null), tick(1_500)])
      for (const e of t.S().events) if (!before.has(e.id) && !all.has(e.id)) { all.set(e.id, e); ops.push(`${tabs.indexOf(t)}+${name(e.id)}`) }
    }
    // Two tabs, each with moves from one place the database refused: then anything.
    tabs.push(await open(false), await open(false))
    world.up = rnd() < 0.5
    // Sometimes a page that is gone sent a move from that place too, and heard nothing: it arrived, or it did not.
    if (rnd() < 0.4) {
      const home = coordToXyz(hexToCoord(me.pk))
      const to = { x: home.x + 5n, y: home.y - 1n, z: home.z }
      const e = finalizeEvent(hopTemplate({ createdAt: 1_006, genesisId: me.chain[0].id, previousId: me.chain[5].id, prevCoordHex: positionHex({ ...to, y: home.y }, home.plane), to, plane: home.plane, proofHash: '0'.repeat(64), mn: '0'.repeat(16), mp: '00' }), me.sk) as NostrEvent
      spareRecord(me.pk, [e], 1)
      all.set(e.id, e)
      if (rnd() < 0.5) world.held.set(e.id, e)
      ops.push(`GONE${world.held.has(e.id) ? '+' : '?'}${name(e.id)}`)
      world.up = false
    }
    room = noRoomForMoves(me)
    for (const [t, axis] of [[tabs[0], 'x'], [tabs[1], 'y']] as Array<[Tab, 'x' | 'y']>) for (let k = 0; k <= Math.floor(rnd() * 3); k++) { await step(t, axis); await settle(t) }
    await look()
    for (let n = 0; n < 10; n++) {
      // On the second device's runs, it moves early on: with the first one's moves still in doubt.
      const r = device && n === 1 ? 0.99 : rnd()
      const t = tabs[Math.floor(rnd() * tabs.length)]
      const which = tabs.indexOf(t)
      if (!t || (r < 0.18 && tabs.length < 4)) { ops.push('open'); tabs.push(await open(rnd() < 0.5)) }
      else if (r < 0.4) { ops.push(`move${which}`); await step(t, rnd() < 0.5 ? 'x' : 'y'); if (rnd() < 0.7) await settle(t) }
      else if (r < 0.5) { if (room) { room(); room = null; ops.push('ROOM') } else { room = noRoomForMoves(me); ops.push('FULL') } }
      else if (r < 0.6) { ops.push(`kill${which}`); if (rnd() < 0.5) t.rows.flushRowsToTail(); else await settle(t); t.store.useCyberspace.setState({ live: false }); tabs.splice(which, 1) }
      else if (r < 0.8) { const live = !t.S().live; ops.push(`${live ? 'live' : 'local'}${which}`); t.store.useCyberspace.setState({ live }); if (live) t.S().publishNow(); await tick(60) }
      else if (r < 0.86 || mode === '') { world.up = !world.up; ops.push(world.up ? 'relays' : 'norelays') }
      else if (mode === 'respawn') {
        await tick(1_050)
        const was = t.S().events[0].id
        await Promise.race([t.S().respawn().catch(() => null), tick(1_500)])
        const spawn = t.S().events[0]
        if (spawn.id !== was) { all.set(spawn.id, spawn); ops.push(`RESPAWN${which}+${name(spawn.id)}`) }
        await settle(t)
      } else {
        // Another device goes on from what the relays have, and this one's tabs hear of it, or not all of them yet.
        const held = [...world.held.values()] as NostrEvent[]
        const followed = new Set(held.map((e) => e.tags.find((g) => g[3] === 'previous')?.[1]))
        // It may not have heard of the newest: then the relays have a fork.
        const tip = !told && rnd() < 0.3 ? me.chain[5] : held.filter((e) => !followed.has(e.id)).at(-1)!
        const home = coordToXyz(hexToCoord(me.pk))
        const to = { x: home.x + 5n, y: home.y, z: home.z + BigInt(n + 1) }
        const theirs = finalizeEvent(hopTemplate({ createdAt: Math.floor(Date.now() / 1000), genesisId: me.chain[0].id, previousId: tip.id, prevCoordHex: positionHex({ ...to, z: to.z - 1n }, home.plane), to, plane: home.plane, proofHash: '0'.repeat(64), mn: '0'.repeat(16), mp: '00' }), me.sk) as NostrEvent
        world.held.set(theirs.id, theirs)
        all.set(theirs.id, theirs)
        ops.push(`DEVICE+${name(theirs.id)}on${name(tip.id)}`)
        for (const u of tabs) {
          if (!told && rnd() < 0.3) continue
          u.S().adoptChain([...world.held.values()] as NostrEvent[])
          if (u.S().chainConflict?.kind === 'branch' && (told || rnd() < 0.7)) { ops.push(`CHOSE${tabs.indexOf(u)}`); chose++; u.S().resolveBranchConflict('relay') }
          await settle(u)
        }
      }
      await look()
    }
    room?.()
    world.up = true
    for (const t of tabs) await settle(t)
    ops.push('==')
    let end!: Tab
    for (let k = 0; k < 2; k++) {
      end = await open(rnd() < 0.5)
      await tick(100)
      await settle(end)
      if (end.rows.askingRelays(me.pk)) {
        await vi.waitFor(() => expect(end.rows.askingRelays(me.pk)).toBe(false), { timeout: 5_000 }).catch(() => bad.push('still asking, though the relays answer'))
        await settle(end)
      }
      // What the relays have reaches it, as the subscription brings it.
      end.S().adoptChain([...world.held.values()] as NostrEvent[])
      if (end.S().chainConflict?.kind === 'branch') { ops.push('CHOSE'); chose++; end.S().resolveBranchConflict('relay') }
      await settle(end)
      await tick(60)
      await look()
    }
    const rows = await look()
    const aside = new Set((await end.rows.rowsSetAside(me.pk)).flatMap((b) => b.events.map((e) => e.id)))
    const records = new Set(spareMoves(me.pk).map((e) => e.id))
    const forked = forkedOut()
    const dead = end.S().actions()[0]?.fork !== undefined
    if (dead && !forked) bad.push('dead, and the relays have no fork')
    const genesis = end.S().events[0].id
    const ofThis = (e: NostrEvent): boolean => e.id === genesis || e.tags.some((g) => g[1] === genesis)
    for (const [id, e] of all) {
      if (mode === 'respawn' && !ofThis(e)) continue
      if (!rows.has(id) && !aside.has(id) && !records.has(id) && !world.held.has(id)) bad.push(`${name(id)} is lost`)
      if (world.held.has(id) && localStorage.getItem(`onosendai:chain-unsaved:${me.pk}:aside.${id}`) !== null) bad.push(`a relay has ${name(id)} and it is marked as set aside`)
      if (world.held.has(id) && ofThis(e) && !forked && !rows.has(id)) bad.push(`a relay has ${name(id)} and the chain here does not`)
    }
    const sentFrom = new Map<string, string>()
    for (const id of world.handed) {
      const p = prevOf(all.get(id) ?? me.chain.find((e) => e.id === id)!)
      if (p === undefined) continue
      const had = sentFrom.get(p)
      if (had !== undefined && world.held.has(had) && world.held.has(id)) bad.push(`${name(had)} and ${name(id)} were sent from one place`)
      sentFrom.set(p, id)
    }
    count.signed += all.size; count.asked += world.asked; count.handed += world.handed.size; count.aside += [...all.keys()].filter((id) => aside.has(id) && !rows.has(id)).length; if (dead) count.dead++
    for (const b of bad) failures.push(`run ${run} ${mode}: ${b} | ${ops.join(' ')}`)
    for (const t of opened.splice(0)) t.store.useCyberspace.setState({ live: false })
    while (putBack.length > 0) putBack.pop()!()
  }
  const said = `seed ${seedOf}, ${RUNS} runs: ${count.signed} moves, ${count.handed} handed over, ${count.aside} set aside, ${count.asked} times asked, ${count.dead} dead; ${[...count.steps].map(([s, n]) => `${s} ${n}`).join(', ')}`
  failures.unshift(said)
  // Whole, so that a failure says what was done.
  if (failures.length > 0) throw new Error([said, ...failures].join('\n'))
}, 60_000 + RUNS * 10_000)
