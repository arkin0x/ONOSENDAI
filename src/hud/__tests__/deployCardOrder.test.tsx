/**
 * deployCardOrder.test.tsx - the deploy bar's cards lead with TURN, SCALE,
 * HEIGHT, STEP, in that order, whichever of them a mode has (owner,
 * 2026-12-02: "in the deploy overlay, rotation needs to be first. i use it
 * the most. rotation, scale, height, step"). The rest follow in their old
 * order, the bag's last. Rendered for real, read off the pager. No network.
 * And every word on the cards is one of the words they are meant to have, so
 * no note grows back beside a value (the green unit notes the owner had out).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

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
  onAuthChange: () => () => {},
  signInFailed: () => false,
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  queryChecked: vi.fn(async () => ({ events: [], trouble: null })),
  queryAnyChecked: vi.fn(async () => ({ events: [], trouble: null })),
  queryEach: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { BASE_CAPS } from 'sno-core/seeds'
import { newShard } from 'sno-core/shards'
import { forgeKey } from '../../lib/chests'
import { useCyberspace } from '../../store/useCyberspace'
import { useBuilder } from '../../store/useBuilder'
import { useShards } from '../../store/useShards'
import { useWorkshop } from '../../store/useWorkshop'
import { DeployBar, deckKeysOff, pressMain } from '../DeployBar'
import { ORIGINAL_DNAS } from '../../lib/seeds/originalDnas'

/** The cards' ids in the order the pager shows them. */
function order(): string[] {
  for (const store of [useShards, useCyberspace] as const) Object.assign(store.getInitialState(), store.getState())
  const html = renderToStaticMarkup(<DeployBar />)
  return [...html.matchAll(/data-card="([a-z]+)"/g)].map((m) => m[1])
}

/** The card the bar opens on: its pager tile is the selected one. */
function opensOn(): string | undefined {
  for (const store of [useShards, useCyberspace] as const) Object.assign(store.getInitialState(), store.getState())
  const html = renderToStaticMarkup(<DeployBar />)
  return html.match(/<button[^>]*aria-selected="true"[^>]*data-card="([a-z]+)"/)?.[1]
}

const BAG = ['bag', 'heighthint', 'sectorhint', 'contents', 'riddle']

beforeEach(() => {
  useShards.setState({ pending: null, mine: [] })
  useCyberspace.setState({ plane: 1, anchorPlane: 1, focus: null, placeAim: null })
})

describe('the deploy cards\' order', () => {
  it('a shard: TURN, SCALE, HEIGHT, STEP, then COLLISION (its id still walk), then the bag', () => {
    const model = { ...newShard('order-shard'), id: 'order-shard' }
    useWorkshop.setState({ shards: [model] })
    useShards.getState().startDeployShard(model.id)
    expect(order()).toEqual(['turn', 'scale', 'height', 'step', 'walk', ...BAG])
    expect(opensOn()).toBe('turn')
  })

  it('a seed: TURN, HEIGHT, STEP (it has no SCALE)', () => {
    useShards.getState().startDeploySeed({ text: ORIGINAL_DNAS[5].text, caps: BASE_CAPS, scale: 0, title: '' })
    expect(order().slice(0, 3)).toEqual(['turn', 'height', 'step'])
    expect(opensOn()).toBe('turn')
  })

  it('audio: FADE START, FADE END, then HEIGHT, STEP, then the rest of the audio cards', () => {
    useShards.getState().startDeployAudio({
      title: 'Drip', about: '', url: 'https://blossom.test/' + 'ab'.repeat(32), mime: 'audio/mpeg', hash: 'ab'.repeat(32),
      originalHash: 'cd'.repeat(32), size: 2048, keyHex: 'ef'.repeat(32), nonceHex: '01'.repeat(12), autoplay: true, loop: true, retrigger: 'once', walkOnly: false,
    })
    expect(order().slice(0, 4)).toEqual(['fade', 'fadeend', 'height', 'step'])
    expect(order()).toContain('start')
    expect(opensOn()).toBe('fade')
  })

  it('a message: HEIGHT, STEP, then the bag', () => {
    useShards.getState().startDeployMessage('order test')
    expect(order()).toEqual(['height', 'step', ...BAG])
  })

  it('every mode\'s list in the source leads with the four that it has, in that order', () => {
    // The lists DeployBarOpen picks from: a door, a chest, a room or AIM need a sealed door or a chest draft to render.
    const lead = ['turnCard', 'scaleCard', 'heightCard', 'stepCard']
    const bar = readFileSync(join(__dirname, '..', 'DeployBar.tsx'), 'utf8')
    const block = bar.slice(bar.indexOf('const ordered: Array<DeployCardSpec | null>'), bar.indexOf('// While SELECT picks the endpoint'))
    const lists = [...block.matchAll(/^\s*(?:const ordered[^=]*= intoChest\s*)?[?:] \[(.*)\]\s*$/gm)].map((m) => m[1].split(',').map((x) => x.trim()))
    expect(lists.length).toBe(8)
    // Every entry counts, spreads too (the PORTAL and audio cards), so nothing can slip in ahead of the four.
    // Audio alone opens on its fade cards (owner, 2026-12-02): they come off the front first.
    for (const all of lists) {
      const l = all[0] === '...audioLead' ? all.slice(1) : all
      const four = lead.filter((c) => l.includes(c))
      expect(four.length, l.join(' ')).toBeGreaterThan(0)
      expect(l.slice(0, four.length), l.join(' ')).toEqual(four)
    }
  })
})

/**
 * What each card may say, a figure written as #. A size in real units ("one unit = 2 nm") shows only while its value
 * is held (deployDock.test.tsx); a note that shows without a hold is not here, so it fails whatever its class is.
 */
const CARD_WORDS: Record<string, string[]> = {
  TURN: ['AS BUILT', 'A QUARTER AT A TIME', 'X #°', 'Y #°', 'Z #°', 'THE AUTHOR’S'],
  SCALE: ['THIS PLACEMENT ONLY', 'THE AUTHOR’S'],
  HEIGHT: ['THIS EXACT GIBSON', 'THIS DEVICE', 'THE ROOM’S HEIGHT', 'AUTO'],
  STEP: ['KEYS , AND .'],
  COLLISION: ['STOPS AT SOLID FACES', 'STOPS AT EVERY FACE', 'THE AUTHOR’S', 'OFF', 'ALL', 'OPAQUE'],
  'LIVE LINK': ['COPY', 'CREDITED TO ITS AUTHOR', 'FOLLOWS THE AUTHOR’S EDITS'],
  'SNAP TO EARTH': ['ON', 'OFF', 'BOTTOM TO EARTH', 'ON CYBERSPACE AXES'],
  SPIN: ['#°', 'WITH SNAP TO EARTH', 'COMPASS BEARING', 'ORBIT THE VIEW TO AIM', 'ORBIT'],
  'FADE START': ['FULL VOLUME INSIDE', 'AUTO'],
  'FADE END': ['SILENT FROM HERE OUT', 'AUTO'],
  START: ['BY ITSELF', 'ON TAP', 'WHERE IT IS HEARD'],
  REPEAT: ['LOOP', 'ONCE', 'EVERY ENTRY', 'OVER AND OVER'],
  'WALK ONLY': ['OFF', 'ON', 'HEARD ONLY IN WALK'],
  MODEL: ['TREASURE', 'BUILT IN', 'CRAWL', 'DOOR', 'HALL', 'OTHER'],
  ROOM: ['North Door', 'SEALED BEHIND THE DOOR', 'SEALED IN ROOM'],
  'ROOM SIZE': ['HEIGHT FOLLOWS IT'],
  MOVE: ['▲', '◀', '▼', '▶'],
  BAG: ['# B', 'OF # · INLINE', 'NEW BAG', 'ITS SETTINGS ARE THIS REGION’S', 'ROOM BAG', 'BEHIND THE DOOR'],
  'HEIGHT HINT': ['ON', 'OFF', 'THE BAG SAYS ITS HEIGHT', 'NONE', 'IN A ROOM: NONE'],
  'SECTOR HINT': ['ON', 'OFF', 'SEARCH #', 'REGIONS, NOT #', 'NONE', 'IN A ROOM: NONE'],
  'CONTENTS HINT': ['ON', 'OFF', 'HOW MANY OF EACH KIND', 'NONE', 'IN A ROOM: NONE'],
  'HINT MESSAGE': ['PUBLIC: READ WITHOUT FINDING IT', 'IN A ROOM: NONE'],
}
/** On any card: its place in the deck, the printed keys, the steppers and a bare figure. */
const ANY_CARD = ['#/#', 'PGUP', 'PGDN', '-', '=', '−', '+', '#']
/** Around the cards: the name of what is placed, the buttons, who finds it, the pager and the spoken place in the deck. */
const AROUND = ['ITEM', 'SHARD IS EMPTY', 'HIDE', 'HIDE DOOR', 'PLACE CHEST', 'PLACE DOOR', 'SPACE', 'E', 'CANCEL', 'FOUND BY', 'anyone viewing here', 'whoever knows this spot', 'whoever opens North Door', 'NUDGE', 'I', 'GO', ...Object.keys(CARD_WORDS)]

describe('the words on the cards (owner, 2026-11-30: the green unit notes are "not really helpful for users, not even for me")', () => {
  const S = () => useShards.getState()
  const at = { x: (1n << 70n) + 0x1d3c5a7f0n, y: (1n << 60n) + 0x2b0n, z: (1n << 72n) + 0x7e0n }
  const shown = (html: string): string[] => [...html.replace(/<svg[\s\S]*?<\/svg>/g, '').matchAll(/>([^<]+)</g)].map((m) => m[1].trim().replace(/\d[\d,.]*/g, '#')).filter(Boolean)

  it('are the ones they are meant to have, in every way of placing that had a note', () => {
    const seen = new Set<string>()
    const extra: string[] = []
    /** Reads the bar as it stands: every text on it that is not one of its words. */
    const read = (way: string): void => {
      for (const store of [useShards, useCyberspace] as const) Object.assign(store.getInitialState(), store.getState())
      for (const [i, part] of renderToStaticMarkup(<DeployBar />).split('<section').entries()) {
        const [card, after = ''] = i === 0 ? ['', part] : part.split('</section>')
        const label = card.match(/dcard__label">([^<]*)/)?.[1] ?? ''
        if (i > 0) seen.add(label)
        for (const w of i > 0 ? shown(card) : []) if (w !== label && !ANY_CARD.includes(w) && !CARD_WORDS[label]?.includes(w)) extra.push(`${way}, ${label}: ${w}`)
        for (const w of shown(after)) if (!AROUND.includes(w) && !AROUND.includes(w.replace(/, # of #$/, ''))) extra.push(`${way}, the bar: ${w}`)
      }
    }
    const lock = forgeKey('Lock')
    const seed = () => S().startDeploySeed({ text: ORIGINAL_DNAS[5].text, caps: BASE_CAPS, scale: 0, title: 'ITEM' })
    useShards.setState({ mine: [] })
    useCyberspace.setState({ live: true, position: at, anchor: at, cursor: at, placeAim: null })
    const model = { ...newShard('ITEM'), id: 'words-shard' }
    useWorkshop.setState({ shards: [model] })

    S().startDeployShard(model.id); read('a shard')
    useCyberspace.setState({ placeAim: at }); read('a shard over MAIN'); useCyberspace.setState({ placeAim: null })
    S().startDeployObject({ address: `33331:${'f'.repeat(64)}:d`, shard: model, pubkey: 'f'.repeat(64), event: { tags: [] } } as never)
    S().setDeployLink(false); read('a copy from the feed')
    S().setDeployLink(true); read('a live link')
    S().startDeployAudio({
      title: 'ITEM', about: '', url: 'https://blossom.test/' + 'ab'.repeat(32), mime: 'audio/mpeg', hash: 'ab'.repeat(32),
      originalHash: 'cd'.repeat(32), size: 2048, keyHex: 'ef'.repeat(32), nonceHex: '01'.repeat(12), autoplay: true, loop: true, retrigger: 'once', walkOnly: false,
    }); read('audio')
    S().startDeployChest({ name: 'ITEM', lock: { pubkey: lock.itemPubkey, label: 'Lock' }, requires: 'Lock', contents: [{ kind: 'message', text: 'x' }] }); read('a chest')
    S().startPlaceDoor(); S().setDeployHeight(4); read('a door')
    // A room of yours around the cursor, its door as this device keeps one.
    const door = { eventId: 'e'.repeat(64), type: 'chest', chest: { name: 'North Door', door: 4 }, inner: { pubkey: useCyberspace.getState().identity.pubkey, kind: 1, tags: [] }, plane: 1, height: 4, at: { x: String(at.x), y: String(at.y), z: String(at.z) } }
    useShards.setState({ mine: [door as never] })
    S().startDeployMessage('ITEM'); S().setDeployHeight(4); read('in a room')
    useShards.setState({ mine: [] })
    // Dataspace: upright on the ground or not, turned by hand or by the view.
    useCyberspace.setState({ plane: 0, anchorPlane: 0 })
    seed()
    for (const up of [false, true]) { S().setDeployUp(up); read(`a seed, snap ${up}`) }
    S().setDeployFollow(true); read('a seed, turned by the view'); S().setDeployFollow(false)

    expect(extra).toEqual([])
    // Every card named above was drawn, so none passes unread.
    expect([...seen].sort()).toEqual(Object.keys(CARD_WORDS).sort())
  })
})

describe('COLLISION (owner, 2026-12-03: "rename the WALK button to COLLISION")', () => {
  it('the card WALK was is named COLLISION on its card and its pager tile, with a wall for its icon', () => {
    const model = { ...newShard('collision-shard'), id: 'collision-shard' }
    useWorkshop.setState({ shards: [model] })
    useShards.getState().startDeployShard(model.id)
    for (const store of [useShards, useCyberspace] as const) Object.assign(store.getInitialState(), store.getState())
    const html = renderToStaticMarkup(<DeployBar />)
    const tile = html.match(/<button[^>]*data-card="walk"[^>]*>[\s\S]*?<\/button>/)?.[0] ?? ''
    expect(tile).toContain('aria-label="COLLISION"')
    expect(tile).toContain('lucide-brick-wall')
    expect(html).toContain('aria-label="COLLISION, ')
    expect(html).not.toMatch(/aria-label="WALK[,"]/)
  })
})

describe('Ctrl+Enter, the bar\'s main button', () => {
  it('presses it as a tap would, and only when a tap would answer', () => {
    const click = vi.fn()
    expect(pressMain({ disabled: false, click } as unknown as HTMLButtonElement)).toBe(true)
    expect(click).toHaveBeenCalledTimes(1)
    expect(pressMain({ disabled: true, click } as unknown as HTMLButtonElement)).toBe(false)
    // HOSAKA's ask has the row: no main button, nothing pressed.
    expect(pressMain(null)).toBe(false)
    expect(click).toHaveBeenCalledTimes(1)
  })

  it('the main button says its key to a screen reader', () => {
    const model = { ...newShard('ctrl-enter-shard'), id: 'ctrl-enter-shard' }
    useWorkshop.setState({ shards: [model] })
    useShards.getState().startDeployShard(model.id)
    for (const store of [useShards, useCyberspace] as const) Object.assign(store.getInitialState(), store.getState())
    expect(renderToStaticMarkup(<DeployBar />)).toMatch(/class="deploybar__deploy chamfered" aria-keyshortcuts="Space Control\+Enter"/)
  })

  it('the bar\'s keys are not its own walking or with the workshop open', () => {
    // Past the tour a deploy places from VIEW (store/placeSession.ts): out of it first, as WALK is at your head.
    useBuilder.getState().exit()
    useShards.setState({ pending: null })
    if (useCyberspace.getState().focus !== null) useCyberspace.getState().clearFocus()
    useCyberspace.setState({ walking: false })
    useWorkshop.setState({ open: false })
    expect(deckKeysOff()).toBe(false)
    useCyberspace.setState({ walking: true })
    expect(deckKeysOff()).toBe(true)
    useCyberspace.setState({ walking: false })
    useWorkshop.setState({ open: true })
    expect(deckKeysOff()).toBe(true)
    useWorkshop.setState({ open: false })
  })
})
