/**
 * deployCardOrder.test.tsx - the deploy bar's cards lead with TURN, SCALE,
 * HEIGHT, STEP, in that order, whichever of them a mode has (owner,
 * 2026-12-02: "in the deploy overlay, rotation needs to be first. i use it
 * the most. rotation, scale, height, step"). The rest follow in their old
 * order, the bag's last. Rendered for real, read off the pager. No network.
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
  useShards.setState({ pending: null })
  useCyberspace.setState({ plane: 1, anchorPlane: 1, focus: null })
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
