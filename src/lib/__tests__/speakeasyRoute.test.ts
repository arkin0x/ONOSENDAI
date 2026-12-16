/**
 * speakeasyRoute.test.ts - SPEAKEASY MODE, step 2 (owner, 2026-12-12, rules
 * 3.1 and 3.3; decisions 2 and 3): where an event goes and where a read is
 * asked, by kind (lib/speakeasyRoute.ts).
 *
 * - The kind table covers every kind ONOSENDAI publishes or reads, and every
 *   publish path goes through lib/relay.ts, where the route is taken.
 * - With no speakeasy active, every route is exactly what was asked.
 * - While one is active: 3333 and account data to main, spatial content and
 *   flares to the speakeasy only; reads of spatial content from the
 *   speakeasy only, flares from both.
 * - A spatial event made inside is bound to its speakeasy: after EXIT, a
 *   switch or a refusal it is sent nowhere, never to main.
 * - Unknown kinds are spatial.
 * Pure: nothing here opens a socket.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// A device's storage: the bindings are kept there.
vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})
import {
  KIND_ROUTES, SPEAKEASY_KEPT, bindComposed, boundTo, composedIn, eventClass, forgetBindings, isSpeakeasyRelay, kindClass,
  noteSpeakeasyAuthRefused, noteSpeakeasyRefusal, noteSpeakeasyUnreachable, onSpeakeasySwitch, refusesYou, routeRead, routeReadOne, routeWrite,
  setSpeakeasyHeadSource, withoutSpeakeasies,
} from '../speakeasyRoute'
import { activeSpeakeasy, enterSpeakeasy, exitSpeakeasy, setSpeakeasyHere, useSpeakeasyMode } from '../../store/speakeasyMode'
import { useToast } from '../../store/useToast'
import type { Speakeasy } from '../speakeasy'

const MAIN = 'wss://relay.onosendai.tech'
const OWN = 'wss://my.relay.example'
const REGION = 'abc'
const ROOM: Speakeasy = { region: REGION, name: null, url: `wss://relay.onosendai.tech/C/${REGION}`, created_at: 1 }
const OTHER: Speakeasy = { region: 'ab', name: 'backroom', url: 'wss://relay.onosendai.tech/C/ab', created_at: 1 }
const INSIDE = REGION + '0'.repeat(61)
const OUTSIDE = 'f'.repeat(64)

let n = 0
const ev = (kind: number, tags: string[][] = []): { id: string; kind: number; tags: string[][] } => ({ id: (++n).toString(16).padStart(64, '0'), kind, tags })

function enter(s: Speakeasy = ROOM, head = INSIDE): void {
  setSpeakeasyHere(head, [s, OTHER].filter((x, i, a) => a.findIndex((y) => y.url === x.url) === i))
  expect(enterSpeakeasy(s)).toBe(true)
}

let deviceHead: string | null = null
setSpeakeasyHeadSource(() => deviceHead)

beforeEach(() => {
  deviceHead = null
  useSpeakeasyMode.setState({ place: null, here: [], active: null })
  useToast.setState({ toast: null })
  forgetBindings()
})

// ---------------------------------------------------------------------------------------------------------------

const SRC = join(__dirname, '..', '..')

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) {
      if (name === '__tests__' || name === 'test') continue
      sourceFiles(p, out)
    } else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith('.d.ts')) out.push(p)
  }
  return out
}

/** Constants named *_KIND (or KIND) that are counts or ports, not event kinds. */
const NOT_A_KIND = new Set(['DRAW_KINDS_EVERY_S', 'DRAW_KINDS_KEPT', 'TOP_KINDS', 'KIND_PORT'])

describe('the kind table', () => {
  const files = sourceFiles(SRC)

  it('names every event kind declared or written in src', () => {
    const missing: string[] = []
    for (const file of files) {
      const text = readFileSync(file, 'utf8')
      for (const m of text.matchAll(/\bconst ([A-Z_]*KIND[A-Z_]*)\s*(?::\s*number)?\s*=\s*(\d+)\b/g)) {
        if (NOT_A_KIND.has(m[1])) continue
        const k = Number(m[2])
        if (k !== 5 && !KIND_ROUTES.some((r) => r.kind === k)) missing.push(`${relative(SRC, file)}: ${m[1]} = ${k}`)
      }
      for (const m of text.matchAll(/\bkind:\s*(\d+)\b/g)) {
        const k = Number(m[1])
        if (k !== 5 && !KIND_ROUTES.some((r) => r.kind === k)) missing.push(`${relative(SRC, file)}: kind: ${k}`)
      }
    }
    expect(missing).toEqual([])
  })

  it('has every kind once', () => {
    const kinds = KIND_ROUTES.map((r) => r.kind)
    expect(new Set(kinds).size).toBe(kinds.length)
  })

  it('every publish path goes through lib/relay.ts (where the route is taken): no other file sends on a pool itself', () => {
    const direct: string[] = []
    for (const file of files) {
      const rel = relative(SRC, file)
      if (rel === join('lib', 'relay.ts')) continue
      const text = readFileSync(file, 'utf8')
      // The NIP-46 signer's own pool (kind 24133, account) is the one other sender.
      if (rel === join('lib', 'signers.ts')) continue
      if (/getPool\(\)\s*\.\s*publish\b|getSignerPool\(\)\s*\.\s*publish\b|\bpool\s*\.\s*publish\(|\.publish\(\s*\[/.test(text)) direct.push(rel)
      if (/new\s+(Abstract)?SimplePool\b|Relay\.connect\(|new\s+WebSocket\(/.test(text)) direct.push(rel)
    }
    expect(direct).toEqual([])
  })

  it('sorts the kinds the owner named as ruled', () => {
    expect(kindClass(3333)).toBe('chain')
    for (const k of [0, 3, 10000, 30078, 10019, 1059]) expect(kindClass(k)).toBe('account')
    for (const k of [23330, 23333, 33331, 33330, 33335, 33339, 7, 1111, 3350, 3351, 3352]) expect(kindClass(k)).toBe('spatial')
    expect(kindClass(13334)).toBe('flare')
  })

  it('takes a kind it does not know for spatial: the private room is the safe side', () => {
    const unknown = [2, 4, 6, 1984, 9735, 30023, 30402, 34550, 39000, 40000, 65535]
    for (const k of unknown) {
      expect(KIND_ROUTES.some((r) => r.kind === k)).toBe(false)
      expect(kindClass(k)).toBe('spatial')
    }
  })

  it('sends a deletion where what it deletes went (its k tags)', () => {
    expect(eventClass(ev(5, [['k', '33330'], ['a', `33330:x:y`]]))).toBe('spatial')
    expect(eventClass(ev(5, [['k', '7']]))).toBe('spatial')
    expect(eventClass(ev(5, [['k', '30078']]))).toBe('account')
    expect(eventClass(ev(5, [['k', '30078'], ['k', '33331']]))).toBe('spatial')
    expect(eventClass(ev(5, []))).toBe('spatial')
  })
})

// ---------------------------------------------------------------------------------------------------------------

describe('publishing', () => {
  it('with no speakeasy active, goes exactly where it was asked, every class', () => {
    const relays = [MAIN, OWN]
    for (const k of [3333, 0, 3, 30078, 23334, 13334, 33330, 33339, 7, 1111, 23330, 1984]) {
      const r = routeWrite(ev(k), relays)
      expect(r).toEqual({ relays, speakeasy: null })
      // The same array, untouched.
      expect('relays' in r && r.relays).toBe(relays)
    }
  })

  it('while active: 3333 and account data stay on the main relays; spatial content and flares go to the speakeasy only', () => {
    enter()
    const relays = [MAIN, OWN]
    for (const k of [3333, 0, 3, 10000, 30078, 10019, 1059, 10050, 23334]) expect(routeWrite(ev(k), relays)).toEqual({ relays, speakeasy: null })
    for (const k of [13334, 33330, 33331, 33335, 33339, 23330, 7, 1111, 3351, 33340, 1984]) {
      const r = routeWrite(ev(k), relays)
      expect('relays' in r && r.relays).toEqual([ROOM.url])
    }
  })

  it('3333 always goes to the main relays, inside or out', () => {
    const relays = [MAIN]
    expect(routeWrite(ev(3333), relays)).toEqual({ relays, speakeasy: null })
    enter()
    expect(routeWrite(ev(3333), relays)).toEqual({ relays, speakeasy: null })
    exitSpeakeasy()
    expect(routeWrite(ev(3333), relays)).toEqual({ relays, speakeasy: null })
  })

  it('a spatial event sent inside is bound: after EXIT it is refused, never sent to main, and the toast says so', () => {
    enter()
    const bag = ev(33330)
    expect(routeWrite(bag, [MAIN])).toMatchObject({ relays: [ROOM.url] })
    expect(boundTo(bag.id)).toBe(ROOM.url)
    exitSpeakeasy()
    expect(routeWrite(bag, [MAIN])).toEqual({ refused: SPEAKEASY_KEPT })
    expect(useToast.getState().toast?.label).toBe('NOTHING PUBLISHED')
    // Its retry finds it bound still: nowhere but its speakeasy, also after a switch to another.
    enter(OTHER)
    expect(routeWrite(bag, [MAIN, OWN])).toEqual({ refused: SPEAKEASY_KEPT })
    enter(ROOM)
    expect(routeWrite(bag, [MAIN])).toMatchObject({ relays: [ROOM.url] })
  })

  it('a spatial event composed inside goes there or nowhere, even when EXIT lands before it is sent', () => {
    enter()
    const room = composedIn()
    exitSpeakeasy()
    const bag = bindComposed({ id: 'f'.repeat(64), kind: 33330, tags: [] }, room)
    expect(routeWrite(bag, [MAIN])).toEqual({ refused: SPEAKEASY_KEPT })
    // Account data composed inside is not bound: it goes to main, as ever.
    const profile = bindComposed({ id: 'e'.repeat(64), kind: 0, tags: [] }, room)
    expect(boundTo(profile.id)).toBeNull()
    expect(routeWrite(profile, [MAIN])).toEqual({ relays: [MAIN], speakeasy: null })
  })

  it('nothing is bound in normal cyberspace', () => {
    const bag = bindComposed({ id: 'd'.repeat(64), kind: 33330, tags: [] }, composedIn())
    expect(boundTo(bag.id)).toBeNull()
    expect(routeWrite(bag, [MAIN])).toEqual({ relays: [MAIN], speakeasy: null })
  })

  it('fails closed: placed outside at the moment of publishing, nothing is sent, you are back in normal cyberspace, and the toast says so', () => {
    enter()
    // The relay's placement moved out before the quiet exit landed.
    useSpeakeasyMode.setState({ place: OUTSIDE })
    const bag = ev(33330)
    expect(routeWrite(bag, [MAIN])).toEqual({ refused: SPEAKEASY_KEPT })
    expect(activeSpeakeasy()).toBeNull()
    expect(useToast.getState().toast?.label).toBe('NOTHING PUBLISHED')
    // And stays unsent: the retry is refused too.
    expect(routeWrite(bag, [MAIN])).toEqual({ refused: SPEAKEASY_KEPT })
  })

  it('the ack window: a hop out not yet on the relays already stops spatial events (the unsent head is checked too)', () => {
    enter()
    deviceHead = INSIDE
    expect(routeWrite(ev(33330), [MAIN])).toMatchObject({ relays: [ROOM.url] })
    // Hopped out; the relays have not taken the move, so the published place is still inside.
    deviceHead = OUTSIDE
    const bag = ev(33330)
    expect(routeWrite(bag, [MAIN])).toEqual({ refused: SPEAKEASY_KEPT })
    expect(activeSpeakeasy()).toBeNull()
    expect(useToast.getState().toast?.label).toBe('NOTHING PUBLISHED')
    // Nothing went to main, then or after.
    expect(routeWrite(bag, [MAIN])).toEqual({ refused: SPEAKEASY_KEPT })
    // Account data and the move itself go to main as ever.
    expect(routeWrite(ev(3333), [MAIN])).toEqual({ relays: [MAIN], speakeasy: null })
  })

  it('bindings survive a reload: a queue sending it again later still finds it bound', async () => {
    enter()
    const bag = ev(33331)
    routeWrite(bag, [MAIN])
    exitSpeakeasy()
    // A fresh module, reading what this device kept.
    vi.resetModules()
    const fresh = await import('../speakeasyRoute')
    expect(fresh.boundTo(bag.id)).toBe(ROOM.url)
    expect(fresh.routeWrite(bag, [MAIN])).toEqual({ refused: SPEAKEASY_KEPT })
  })
})

// ---------------------------------------------------------------------------------------------------------------

describe('reading', () => {
  it('with no speakeasy active, every relay is asked the filter as given', () => {
    const f = { kinds: [33330, 3333], '#d': ['x'] }
    expect(routeRead([MAIN, OWN], f)).toEqual([{ url: MAIN, filter: f }, { url: OWN, filter: f }])
    expect(routeRead([MAIN, OWN], f)[0].filter).toBe(f)
    expect(routeReadOne(MAIN, f, MAIN)).toEqual([{ url: MAIN, filter: f }])
  })

  it('while active: spatial content only from the speakeasy, chains and account data from main', () => {
    enter()
    expect(routeRead([MAIN, OWN], { kinds: [33330] })).toEqual([{ url: ROOM.url, filter: { kinds: [33330] } }])
    expect(routeRead([MAIN, OWN], { kinds: [3333], authors: ['p'] })).toEqual([{ url: MAIN, filter: { kinds: [3333], authors: ['p'] } }, { url: OWN, filter: { kinds: [3333], authors: ['p'] } }])
    expect(routeRead([MAIN], { kinds: [0, 30078] })).toEqual([{ url: MAIN, filter: { kinds: [0, 30078] } }])
    // A mixed filter is split.
    expect(routeRead([MAIN], { kinds: [3333, 33330], since: 5 })).toEqual([
      { url: MAIN, filter: { kinds: [3333], since: 5 } },
      { url: ROOM.url, filter: { kinds: [33330], since: 5 } },
    ])
  })

  it('flares: from the speakeasy AND from main (decision 3)', () => {
    enter()
    expect(routeRead([MAIN, OWN], { kinds: [13334], since: 1 })).toEqual([
      { url: MAIN, filter: { kinds: [13334], since: 1 } },
      { url: OWN, filter: { kinds: [13334], since: 1 } },
      { url: ROOM.url, filter: { kinds: [13334], since: 1 } },
    ])
  })

  it('several filters: each relay its part', () => {
    enter()
    expect(routeRead([MAIN], [{ kinds: [3333] }, { kinds: [7] }])).toEqual([
      { url: MAIN, filter: [{ kinds: [3333] }] },
      { url: ROOM.url, filter: [{ kinds: [7] }] },
    ])
  })

  it('a filter naming no kind (by id) is asked of main and the speakeasy; of one relay alone, only of it', () => {
    enter()
    const f = { ids: ['a'.repeat(64)] }
    expect(routeRead([MAIN], f)).toEqual([{ url: MAIN, filter: f }, { url: ROOM.url, filter: f }])
    expect(routeReadOne(MAIN, f, MAIN)).toEqual([{ url: MAIN, filter: f }])
  })

  it('one relay alone: the speakeasy stands in for the canonical relay; another relay is not asked spatial content', () => {
    enter()
    expect(routeReadOne(MAIN, { kinds: [33331] }, MAIN)).toEqual([{ url: ROOM.url, filter: { kinds: [33331] } }])
    expect(routeReadOne(OWN, { kinds: [33331] }, MAIN)).toEqual([])
    expect(routeReadOne(OWN, { kinds: [3333] }, MAIN)).toEqual([{ url: OWN, filter: { kinds: [3333] } }])
    expect(routeReadOne(MAIN, { kinds: [13334] }, MAIN)).toEqual([{ url: MAIN, filter: { kinds: [13334] } }, { url: ROOM.url, filter: { kinds: [13334] } }])
  })

  it('after EXIT, as before', () => {
    enter()
    exitSpeakeasy()
    const f = { kinds: [33330] }
    expect(routeRead([MAIN], f)).toEqual([{ url: MAIN, filter: f }])
  })
})

// ---------------------------------------------------------------------------------------------------------------

describe('old speakeasy addresses in a relay list', () => {
  it('are kept out of the main relays, inside or out; the list is the same array when there is none', () => {
    const list = [MAIN, OWN]
    expect(withoutSpeakeasies(list)).toBe(list)
    expect(withoutSpeakeasies([MAIN, ROOM.url, 'wss://relay.onosendai.tech/backroom', OWN])).toEqual([MAIN, OWN])
    expect(isSpeakeasyRelay(MAIN)).toBe(false)
    expect(isSpeakeasyRelay(`${MAIN}/`)).toBe(false)
    expect(isSpeakeasyRelay(ROOM.url)).toBe(true)
    // A publish of anything asked of such a list never reaches the speakeasy in normal cyberspace.
    expect(routeWrite(ev(33330), [MAIN, ROOM.url])).toEqual({ relays: [MAIN], speakeasy: null })
    expect(routeWrite(ev(0), [MAIN, OTHER.url])).toEqual({ relays: [MAIN], speakeasy: null })
  })
})

// ---------------------------------------------------------------------------------------------------------------

describe('refusal', () => {
  it('the region verdict returns you to normal cyberspace; a refused publish says nothing was published there', () => {
    enter()
    noteSpeakeasyRefusal(ROOM.url, "restricted: your cyberspace position is outside this relay's region", 'publish')
    expect(activeSpeakeasy()).toBeNull()
    expect(useToast.getState().toast).toMatchObject({ label: 'NOTHING PUBLISHED', mark: 'block' })
  })

  it('a refused read returns you quietly, with no toast', () => {
    enter()
    noteSpeakeasyRefusal(ROOM.url, 'restricted: this relay is only for cyberspace identities inside its region; no movement chain found for your pubkey', 'read')
    expect(activeSpeakeasy()).toBeNull()
    expect(useToast.getState().toast).toBeNull()
  })

  it('"try again" is no verdict, and another relay saying it changes nothing', () => {
    enter()
    noteSpeakeasyRefusal(ROOM.url, 'restricted: relay busy verifying chains, try again', 'publish')
    expect(activeSpeakeasy()).not.toBeNull()
    noteSpeakeasyRefusal(MAIN, "restricted: your cyberspace position is outside this relay's region", 'publish')
    expect(activeSpeakeasy()).not.toBeNull()
    expect(refusesYou('blocked: no')).toBe(false)
    expect(refusesYou(SPEAKEASY_KEPT)).toBe(false)
  })
})

describe('a speakeasy that turns you away or is gone', () => {
  it('the relay turning the AUTH down returns you quietly', () => {
    enter()
    noteSpeakeasyAuthRefused(MAIN)
    expect(activeSpeakeasy()).not.toBeNull()
    noteSpeakeasyAuthRefused(ROOM.url)
    expect(activeSpeakeasy()).toBeNull()
    expect(useToast.getState().toast).toBeNull()
  })

  it('a write still refused for want of AUTH after signing in returns you too; one kind it does not take does not', () => {
    enter()
    noteSpeakeasyRefusal(ROOM.url, 'blocked: kind 1984 is not accepted here', 'publish')
    expect(activeSpeakeasy()).not.toBeNull()
    noteSpeakeasyRefusal(ROOM.url, 'auth-required: this relay only serves readers it can place; authenticate first', 'publish')
    expect(activeSpeakeasy()).toBeNull()
  })

  it('unreachable while discovery still lists it: stays; once discovery no longer lists it (deleted, expired): returns you', () => {
    enter()
    noteSpeakeasyUnreachable(ROOM.url)
    expect(activeSpeakeasy()).not.toBeNull()
    setSpeakeasyHere(INSIDE, [OTHER])
    expect(activeSpeakeasy()).not.toBeNull()
    noteSpeakeasyUnreachable(ROOM.url)
    expect(activeSpeakeasy()).toBeNull()
  })
})

describe('switching', () => {
  it('tells each change of source once: enter, switch, EXIT', () => {
    const heard: Array<string | null> = []
    const stop = onSpeakeasySwitch((a) => heard.push(a?.relay ?? null))
    enter()
    enter(ROOM)
    enter(OTHER)
    exitSpeakeasy()
    exitSpeakeasy()
    stop()
    expect(heard).toEqual([ROOM.url, OTHER.url, null])
  })
})
