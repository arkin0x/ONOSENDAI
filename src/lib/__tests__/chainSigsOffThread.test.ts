/**
 * A long chain's signatures are checked off the main thread (lib/relay query
 * offThread, lib/sigCheck keepAuthentic): checked as they landed, one chain took
 * about 2 s of main thread. Nothing unchecked may reach whoever asked, and no
 * other subscription's event may skip its check. Real keys and signatures; no relay.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, type NostrEvent } from 'nostr-tools/pure'
import { WORKER_FROM, keepAuthentic, keepAuthenticAnswers, sigHolds } from '../sigCheck'
import { alreadyChecked, checkedElsewhere, deferCheck, verifyOnce, verifyUnlessDeferred } from '../verifiedSigs'

const key = generateSecretKey()
const event = (n: number): NostrEvent => finalizeEvent({ kind: 3333, created_at: 1000 + n, tags: [], content: `hop ${n}` }, key) as unknown as NostrEvent
// Through JSON, as a relay hands it over: a spread would keep nostr-tools' mark that it has been verified.
const wire = (e: NostrEvent): NostrEvent => JSON.parse(JSON.stringify(e)) as NostrEvent
const forged = (n: number): NostrEvent => ({ ...wire(event(n)), sig: 'f'.repeat(128) })
const tampered = (n: number): NostrEvent => ({ ...wire(event(n)), content: 'something else' })

describe('a deferred check (review the threat here: a skipped signature)', () => {
  it('skips only the event in hand, once', () => {
    const bad = forged(1)
    deferCheck(bad.id)
    expect(verifyUnlessDeferred(bad)).toBe(true)
    expect(verifyUnlessDeferred({ ...bad })).toBe(false)
  })

  it('does not reach another event', () => {
    const a = forged(2), b = forged(3)
    deferCheck(a.id)
    expect(verifyUnlessDeferred(b)).toBe(false)
  })

  it('does not outlive the frame: a repeat that returned early leaves nothing for the next frame', async () => {
    const bad = forged(4)
    // The pool answered "already have it", so verifyEvent was never asked for this frame.
    deferCheck(bad.id)
    await Promise.resolve()
    // The next frame, another subscription, the same id with a forged signature.
    expect(verifyUnlessDeferred(bad)).toBe(false)
  })

  it('says it is not a repeat, so the event goes on to be handled', () => {
    expect(deferCheck(event(5).id)).toBe(false)
  })

  it('with nothing deferred, it is verifyOnce', () => {
    expect(verifyUnlessDeferred(wire(event(6)))).toBe(true)
    expect(verifyUnlessDeferred(forged(7))).toBe(false)
  })
})

describe('keeping what is authentic', () => {
  it('a short answer: each checked here, the forged and the tampered dropped', async () => {
    const good = wire(event(10)), f = forged(11), t = tampered(12)
    expect(await keepAuthentic([good, f, t])).toEqual([good])
  })

  it('a long answer: the same, however many there are', async () => {
    const good = Array.from({ length: WORKER_FROM + 8 }, (_, i) => wire(event(100 + i)))
    const f = forged(200), t = tampered(201)
    const kept = await keepAuthentic([f, ...good, t])
    expect(kept.map((e) => e.id).sort()).toEqual(good.map((e) => e.id).sort())
  })

  it('a long answer leaves its signatures remembered, so a repeat view is free', async () => {
    const events = Array.from({ length: WORKER_FROM + 2 }, (_, i) => wire(event(300 + i)))
    await keepAuthentic(events)
    expect(alreadyChecked(events.map(wire)).length).toBe(events.length)
  })

  it('a remembered signature does not vouch for changed contents: the id is recomputed', () => {
    const e = wire(event(400))
    expect(verifyOnce(e)).toBe(true)
    const known = new Set(alreadyChecked([e]))
    expect(sigHolds(wire(e), known)).toBe(true)
    // Same id and sig, other contents.
    expect(sigHolds({ ...wire(e), content: 'changed' }, known)).toBe(false)
    expect(sigHolds({ ...wire(e), pubkey: 'a'.repeat(64) }, known)).toBe(false)
  })

  it('a remembered signature does not vouch for another signature on the same id', () => {
    const e = wire(event(401))
    verifyOnce(e)
    expect(sigHolds({ ...wire(e), sig: 'f'.repeat(128) }, new Set(alreadyChecked([e])))).toBe(false)
  })

  it('what comes back good is marked, as the pool would have', () => {
    const e = wire(event(402))
    checkedElsewhere(e)
    expect(Object.getOwnPropertySymbols(e).length).toBe(1)
  })
})

describe('more than one relay', () => {
  it('a forged copy from one relay does not hide the real event from another', async () => {
    const real = event(500)
    const answers = await keepAuthenticAnswers([
      { url: 'a', events: [{ ...wire(real), sig: 'f'.repeat(128) }] },
      { url: 'b', events: [wire(real)] },
    ])
    expect(answers[0].events).toEqual([])
    expect(answers[1].events.map((e) => e.id)).toEqual([real.id])
  })

  it('what one relay\'s answer proved is remembered here, so a repeat view is free', async () => {
    const events = Array.from({ length: WORKER_FROM }, (_, i) => wire(event(600 + i)))
    await keepAuthenticAnswers([{ url: 'a', events }])
    expect(alreadyChecked(events.map(wire)).length).toBe(events.length)
  })
})

describe('where it is used', () => {
  const SRC = path.resolve(__dirname, '../..')
  it('only a whole chain\'s fetch, and a builder key\'s pages, skip the check as events land', () => {
    const relay = fs.readFileSync(path.join(SRC, 'lib/relay.ts'), 'utf8')
    expect(relay.match(/alreadyHaveEvent: deferCheck/g)).toHaveLength(1)
    expect(relay.match(/deferChecks: true/g)).toHaveLength(3)
    // The second: queryAnyUnverified, whose asker checks the few events it decides on (lib/terrain/builderStatus.ts).
    expect(relay).toMatch(/export async function queryAnyUnverified\([^]*?queryRelays\(up, filter, maxWait \?\? LIST_WAIT_MS, \{ stream: LIST_STREAM, deferChecks: true \}\)/)
    // The third: queryAnyFrames, the same read with its frames kept unparsed for a worker (lib/terrain/namingPageClient.ts).
    expect(relay).toMatch(/export async function queryAnyFrames\([^]*?queryRelays\(up, filter, maxWait \?\? LIST_WAIT_MS, \{ stream: LIST_STREAM, deferChecks: true, frames \}\)/)
    // A frame is kept unparsed only where the checks are deferred, and only by asking for it.
    expect(relay).toMatch(/\.\.\.\(frames && deferChecks \? \{ alreadyHaveEvent: keepFrame \} : \{\}\),/)
    expect(relay.match(/frames: framesOf\(/g)).toHaveLength(1)
    // Checked in the worker, still asking a relay that hung (relayHang.test.ts), and
    // not also as they land: askOne is told, or every event is checked twice.
    // The same for a catch-up's pages (queryEach with offThread), and a list read's `stream` rides along.
    // A late window's answer (LateWindow, owner item #46) on this path is checked too: it goes to
    // the caller only through checkedLate, which runs answerChecks' kept on it first.
    expect(relay).toMatch(/answers = await checks\.kept\(await queryRelays\(relays, filter, maxWait, \{ evenHung: opts\.evenHung, perRelay: opts\.perRelay, written: opts\.written, stream: opts\.stream, untilSilent: opts\.untilSilent, lane: opts\.lane, stop: opts\.stop, deferChecks: true, onAnswer: checks\.onAnswer, late: checkedLate\(opts\.late, opts\.check\), arrivals: opts\.arrivals \}\)\)/)
    expect(relay).toMatch(/function checkedLate\(late: LateWindow \| undefined, check: KeepOptions \| undefined\): LateWindow \| undefined \{\n\s*if \(!late\) return undefined\n\s*return \{\n\s*ms: late\.ms,\n\s*onLate: \(a\) => \{\n\s*if \(!a\) \{ late\.onLate\(null\); return \}\n\s*void answerChecks<RelayAnswer>\(check\)\.kept\(\[a\]\)\.then\(\(\[kept\]\) => late\.onLate\(kept\), \(\) => late\.onLate\(null\)\)\n/)
    // The late window reaches askOne in one place only, and never with frames (kept unparsed, unchecked).
    expect(relay.match(/lateWindow: opts\.late/g)).toHaveLength(1)
    expect(relay.match(/late: checkedLate\(/g)).toHaveLength(1)
    expect(relay).toMatch(/const lateWindow = untilSilent \|\| frames \? undefined : opts\.lateWindow/)
    // The other deferred reads (queryAnyUnverified, queryAnyFrames) ask for no late window.
    expect(relay).not.toMatch(/deferChecks: true[^\n]*late:(?! checkedLate\()/)
    // In askOne, a late event is kept only from the subscription's onevent (after the pool's
    // verifyEvent) or another relay's checked copy (receivedEvent), as an in-time one is: take().
    expect(relay).toMatch(/const take = \(e: NostrEvent\): void => \{\n(?:\s*\/\/[^\n]*\n)*\s*if \(lateOpen\) \{ if \(!events\.has\(e\.id\)\) \{ events\.set\(e\.id, e\); arrivals\?\.count\(e\) \} return \}/)
    expect(relay.match(/events\.set\(/g)).toHaveLength(2)
    // A list read's `stream` rides along (ReadOptions.stream), and a tape read's `graceMs` stop
    // (relayGrace.test.ts); the checks are still only deferred when asked.
    // One relay's checked copies are shared with the rest of the question (relayShared.test.ts), never where the checks are deferred.
    expect(relay).toMatch(/\? signInWithin\(url, signInMs\)\.then\(\(signedIn\) => askOne\(url, filter, deadlineFor\(url, signedIn\), \{ decides: !!\(opts\.perRelay \|\| opts\.written\), deliberate: opts\.deliberate, lane: opts\.lane, deferChecks: opts\.deferChecks, shared: opts\.deferChecks \|\| opts\.written \|\| opts\.perRelay \? undefined : shared, stop: early\.signal, \.\.\.\(opts\.stream \? \{ quietMs: opts\.stream\.quietMs, capAt: Date\.now\(\) \+ opts\.stream\.capMs \} : \{\}\), \.\.\.\(opts\.untilSilent \? \{ untilSilent: opts\.untilSilent \} : \{\}\), \.\.\.\(opts\.frames \? \{ frames: framesOf\(opts\.frames, url\) \} : \{\}\), \.\.\.\(opts\.late \? \{ lateWindow: opts\.late \} : \{\}\), \.\.\.\(opts\.arrivals \? \{ arrivals: opts\.arrivals \} : \{\}\) \}\)\)\.then\(\(a\) => \{/)
    expect(relay).toMatch(/opts\.onAnswer\?\.\(a\)\n\s*return a\n/)
    expect(relay).toMatch(/if \(!opts\.offThread\) \{\n\s*answers = await queryRelays\(relays, filter, maxWait, opts\)/)
    const chains = fs.readFileSync(path.join(SRC, 'lib/chains.ts'), 'utf8')
    // A side socket (sidePool) checks what lands as the app's own does, unless whoever asked does; and SPECTATE's pages
    // (fetchNewestFirst), the ones asked there, are all asked with the worker's check.
    expect(relay).toMatch(/function sidePool\(lane: number\)[^]{0,120}new Pool\(\{ verifyEvent: verifyUnlessDeferred,/)
    expect(chains).toMatch(/const read = \{ \.\.\.CHAIN_READ, offThread: true, stream: STRETCH_STREAM,/)
    expect(chains).toMatch(/await queryEach\(f, undefined, \{ \.\.\.read, only: \[url\],/)
    expect(chains).toMatch(/plainPageAsk\(\(f\) => query\(f, \{ \.\.\.CHAIN_READ, offThread: true, \.\.\.\(stop/)
    // Both: every relay, even a hung one (CHAIN_READ, #556), and off the main thread.
    expect(chains).toMatch(/const CHAIN_READ = \{ evenHung: true, perRelay: true \}/)
    expect(chains).toMatch(/query\(f, \{\n\s*\.\.\.CHAIN_READ, offThread: true, \.\.\.\(only \? \{ only \} : \{\}\),\n\s*onAnswers: \(answers\) => \{[^\n]*opts\.onAnswers\?\.\(answers\) \},/)
    // A catch-up's every question on both paths (chains.ts catchUpAsker): the first, the pages, a missing event by id.
    expect(chains).toMatch(/firstQuestion\(f, maxWait, \{ \.\.\.read, offThread: true, untilSilent: silent\(FIRST_SILENT\), onAnswers: opts\.onAnswers \}/)
    // A page's answers go to onPageAnswers first (selfSync.ts compacts the canonical relay's), then onAnswers.
    expect(chains).toMatch(/const read2: ReadOptions = \{ perRelay: true, offThread: true, onAnswers: \(answers\) => \{ opts\.onPageAnswers\?\.\(answers\); opts\.onAnswers\?\.\(answers\) \} \}/)
    // Those three, and SPECTATE's two (above).
    expect(chains.match(/offThread: true/g)).toHaveLength(5)
  })
  it('queryAnyUnverified and queryAnyFrames are used only for builder keys\' pages, which check the events they decide on', () => {
    const usersOf = (call: string): string[] => {
      const users: string[] = []
      const walk = (dir: string): void => {
        for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
          const p = path.join(dir, f.name)
          if (f.isDirectory()) { if (f.name !== '__tests__') walk(p); continue }
          if (!/\.tsx?$/.test(f.name) || p.endsWith(path.join('lib', 'relay.ts'))) continue
          if (fs.readFileSync(p, 'utf8').includes(call)) users.push(path.relative(SRC, p))
        }
      }
      walk(SRC)
      return users.sort()
    }
    expect(usersOf('queryAnyUnverified(')).toEqual(['lib/terrain/namingPageClient.ts', 'store/useTvTerrain.ts'])
    expect(usersOf('queryAnyFrames(')).toEqual(['lib/terrain/namingPageClient.ts'])
    expect(usersOf('askThinned(')).toEqual(['lib/terrain/namingPageClient.ts', 'store/terrainShareLive.ts'])
    const live = fs.readFileSync(path.join(SRC, 'store/terrainShareLive.ts'), 'utf8')
    expect(live).toMatch(/keyChecks\.status\(askThinned\(\[CYBERSPACE_RELAY\], author\), author, keys, hints, skipped\)/)
    const tv = fs.readFileSync(path.join(SRC, 'store/useTvTerrain.ts'), 'utf8')
    expect(tv).toMatch(/keyStatus: \(author, keys, hints\) => keyChecks\.status\(askUnverified, author, keys, hints\)/)
    expect(tv.match(/askUnverified/g)).toHaveLength(2)
  })
  it('the pool checks everything else as it lands, but live movement, which its own reader checks', () => {
    const relay = fs.readFileSync(path.join(SRC, 'lib/relay.ts'), 'utf8')
    expect(relay).toMatch(/verifyEvent: \(ev\) => \(ev\.kind === 321 \|\| ev\.kind === LIVE_KIND \? true : verifyUnlessDeferred\(ev\)\)/)
    // lib/live/__tests__/liveEnvelope.test.ts: a changed signature is turned away there.
    expect(fs.readFileSync(path.join(SRC, 'lib/live/inbox.ts'), 'utf8')).toMatch(/if \(!this\.deps\.verify\(ev\)\) return this\.drop\('signature'\)/)
  })
  it('the frame still goes alreadyHaveEvent then verifyEvent, in one stack, in this nostr-tools', () => {
    const relay = fs.readFileSync(path.resolve(SRC, '../node_modules/nostr-tools/lib/esm/abstract-relay.js'), 'utf8')
    const at = relay.indexOf('_onmessage(ev) {')
    const body = relay.slice(at, relay.indexOf('case "COUNT"', at))
    expect(body.indexOf('so.alreadyHaveEvent?.(id)')).toBeGreaterThan(0)
    expect(body.indexOf('this.verifyEvent(event, this.url)')).toBeGreaterThan(body.indexOf('so.alreadyHaveEvent?.(id)'))
    expect(body.slice(body.indexOf('so.alreadyHaveEvent?.(id)'), body.indexOf('this.verifyEvent(event, this.url)'))).not.toMatch(/await|setTimeout|then\(/)
  })
})

