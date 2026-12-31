/**
 * viewPanel.test.ts - the Settings panel (titled View until arkinox renamed
 * it, 2026-11-02), the one home of the scene's switches
 * (arkinox, 2026-10-09: toggles "in the style of the Proof Chain panel's show
 * chain trail toggle, not buttons. Each on its own row, each with a title and
 * short subtitle in gray", then moved together into a View panel).
 *
 * Twenty-three Field rows with a Switch each, in five groups under subheadings
 * with a rule between them (arkinox, 2026-11-22): Protocol visualization
 * (Chain trail, Chain settling, Terrain dots, hX boxes, Region keys, Spatial Audio), Movement
 * (Gravity in WALK, Hard Mode Gravity, Fluid WALK, Optimize chain, Share live movement), Interface
 * (Look sphere in WALK, Ask before a wasted smash, No HUD, XOR BITS), Effects (Headlamp, Glow, Hide avatar in WALK, Sound
 * effects, kept per identity in IndexedDB; owner, 2026-11-24, mute all) and
 * Sync (Sync hidden list). Each drives the flag its old control drove and is
 * remembered the same way. The old controls are gone: no chips under Movement proof, no
 * trail switch in Proof chain, no checkbox in the Region keys list.
 */

import { describe, expect, it, vi } from 'vitest'
import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToString } from 'react-dom/server'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
})
vi.mock('../../lib/workers', async (orig) => ({ ...(await orig() as object), postProof: () => {}, cancelProof: () => {} }))

// The Region keys modal renders through a portal into document.body; here
// there is no document, and the element itself is what is rendered.
vi.mock('react-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-dom')>()),
  createPortal: (el: ReactElement) => el,
}))

// A server render reads a zustand store's server snapshot, which is its
// initial state; here each store's hook reads the live state, as a mounted
// component in the browser does.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => {
    const hook = real.create(init)
    return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook)
  }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { BLOCK_STARS_HINT, FLUID_PAUSED_HINT, HX_WALLS_HINT, NEBULAS_HINT, SPRITES_HINT, SETTINGS_GROUPS, ViewPanel, WALK_LIMITS_HINT, WALK_LIMITS_TITLE } from '../ViewPanel'
import { WALK_LIMITS_ROW } from '../settingsLink'
import { ProofPanel } from '../ProofPanel'
import { ChainPanel } from '../ChainPanel'
import { SecretsModal } from '../SecretsModal'
import { Switch } from '../ui/Switch'
import { LAYERS_KEY, useLayers } from '../../store/useLayers'
import { useCyberspace } from '../../store/useCyberspace'
import { useWalk } from '../../store/useWalk'
import { GRAVITY_KEY, HARD_GRAVITY_KEY } from '../../store/walkGravity'
import { LIVE_MOVEMENT_HINT, LIVE_MOVEMENT_TITLE } from '../ViewPanel'
import { HARD_GRAVITY_HINT, HARD_GRAVITY_TITLE, SPATIAL_AUDIO_HINT, SPATIAL_AUDIO_TITLE } from '../ViewPanel'
import { FLUID_KEY, useFluidWalk } from '../../store/fluidSwitch'
import { SFX_PREFIX, forgetSfxSwitch, sfxOn } from '../../store/sfxSwitch'
import { kvGet, movesToKv } from '../../lib/kvStore'
import { CHAIN_SETTLE_PREFIX, chainSettleShown, forgetChainSettleSwitch } from '../../store/chainSettleSwitch'
import { CHAIN_SETTLE_HINT, CHAIN_SETTLE_TITLE } from '../ViewPanel'
import { CHAIN_TRAIL_PREFIX, CHAIN_TRAIL_RECENT_PREFIX, chainTrail, chainTrailRecent, trailMode } from '../../store/trailSwitch'
import { CHAIN_TRAIL_RECENT_ROW, CHAIN_TRAIL_RECENT_TITLE } from '../ViewPanel'
import { CHUNK_OUTLINES_PREFIX, CHUNK_WALLS_PREFIX, NO_HUD_PREFIX, XOR_BITS_PREFIX, chunkOutlines, chunkWalls, noHud, xorBits } from '../../store/hudSwitches'

type SwitchEl = ReactElement<{ id: string; checked: boolean; onCheckedChange: (v: boolean) => void }>

/** The View panel's switch with this id, as the panel returns it now (its hooks run inside a render). */
function viewSwitch(id: string): SwitchEl {
  let out: ReactNode = null
  renderToString(createElement(() => { out = ViewPanel(); return null }))
  const find = (node: ReactNode): SwitchEl | null => {
    if (Array.isArray(node)) {
      for (const n of node) { const hit = find(n); if (hit) return hit }
      return null
    }
    if (!isValidElement(node)) return null
    const props = node.props as { id?: string; children?: ReactNode }
    if (node.type === Switch && props.id === id) return node as SwitchEl
    return find(props.children)
  }
  const hit = find(out)
  if (!hit) throw new Error(`no switch ${id}`)
  return hit
}

/** The opening tag of the rendered switch with this id. */
function switchTag(html: string, id: string): string {
  const m = html.match(new RegExp(`<button[^>]*id="${id}"[^>]*>`))
  if (!m) throw new Error(`no switch ${id}`)
  return m[0]
}

const view = (): string => renderToString(createElement(ViewPanel))

/** [switch id, title as rendered, subtitle ('' for none)], in the panel's order. */
const ROWS: Array<[string, string, string]> = [
  ['view-terrain-dots', 'Terrain dots', 'Terrain difficulty: warmer dots cost more work to hop to.'],
  ['view-nebulas', 'Nebulas', NEBULAS_HINT],
  ['view-sprites', 'Sprites', SPRITES_HINT],
  ['view-block-stars', 'Block stars', BLOCK_STARS_HINT],
  ['view-hx-boxes', '<span class="view__hx">h</span>X boxes', 'The math barriers where moving costs increase.'],
  ['view-hx-walls', '<span class="view__hx">h</span>X boundaries', HX_WALLS_HINT],
  ['view-walk-avatar', 'Hide avatar in WALK', 'Walk without your own avatar around the camera.'],
  ['view-walk-look', 'Look sphere in WALK', 'A ball in the bottom right to drag and look around.'],
  ['view-smash-ask', 'Ask before a wasted smash', 'Wrong recipes and placed rare blocks.'],
  ['view-no-hud', 'No HUD', 'Only the scene while the menu is closed. A tap where the menu button sits brings the HUD back for a few seconds. A key shows the menu button.'],
  ['view-xor-bits', 'XOR BITS', 'Shows what the move you are lining up costs, in bits.'],
  // No gray line under these two (owner, item #49): the titles say it.
  ['view-chunk-outlines', 'Chunk outlines', ''],
  ['view-chunk-walls', 'Chunk walls up close', ''],
  ['view-walk-gravity', 'Gravity in WALK', 'Fall, land and jump.'],
  ['view-walk-gravity-hard', 'Hard Mode Gravity', 'Gravity will not turn off if there is nothing to catch your fall.'],
  ['view-walk-fluid', 'Fluid WALK', 'Hold to glide. Moves still land on whole gibsons.'],
  ['view-walk-limits', 'Optimize chain', WALK_LIMITS_HINT],
  ['view-live-movement', LIVE_MOVEMENT_TITLE, LIVE_MOVEMENT_HINT],
  ['view-chain-trail', 'Chain trail', 'The red line of your movement history.'],
  // Under Chain trail while it is off (owner, 2026-12-14), as it is by default: no gray line.
  ['view-chain-trail-recent', 'Show only last 1,000 movements', ''],
  ['view-chain-settle', 'Chain settling', 'An outline and a box as each move lands on your chain.'],
  ['view-region-keys', 'Region keys', 'Green cages on the regions you hold keys for.'],
  ['view-headlamp', 'Headlamp', 'Light shards and nearby blocks from your view.'],
  ['view-spatial-audio', 'Spatial Audio', 'See spatial audio sources and fade perimeters.'],
  ['view-glow', 'Glow', 'Light and fog that objects cast.'],
  ['view-block-shading', 'Block shading', 'Darker caves and corners.'],
  ['view-sfx', 'Sound effects', 'Short game sounds, like the boing when you bounce.'],
  ['view-mute-all', 'Mute all', 'Sound effects and hidden audio, not TV.'],
  ['view-hides-sync', 'Sync hidden list', 'Your hidden things on every device signed in as you.'],
  ['view-mining-sync', 'Sync mining stats', 'Your MINING stats on every device signed in as you.'],
  ['view-inventory-sync', 'Sync inventory', 'Your TERRAIN blocks, Compiler and Quarry Charges on every device signed in as you.'],
  ['view-starred-sync', 'Sync starred chunks', 'Your saved chunks on every device signed in as you.'],
]

/** The owner's groups (arkinox, 2026-11-22; Hide avatar moved to Effects the same day): [subheading, switch ids in order]. */
const GROUPS: Array<[string, string[]]> = [
  // The two chunk rows moved here from Interface (owner, item #49b, 2026-12-10: "the chunk visualization settings should be in the visualization category").
  ['Protocol visualization', ['view-chain-trail', 'view-chain-trail-recent', 'view-chain-settle', 'view-terrain-dots', 'view-nebulas', 'view-sprites', 'view-block-stars', 'view-hx-boxes', 'view-hx-walls', 'view-chunk-outlines', 'view-chunk-walls', 'view-region-keys', 'view-spatial-audio']],
  ['Movement', ['view-walk-gravity', 'view-walk-gravity-hard', 'view-walk-fluid', 'view-walk-limits', 'view-live-movement']],
  ['Interface', ['view-walk-look', 'view-smash-ask', 'view-no-hud', 'view-xor-bits']],
  ['Effects', ['view-headlamp', 'view-glow', 'view-block-shading', 'view-walk-avatar', 'view-sfx', 'view-mute-all']],
  ['Sync', ['view-hides-sync', 'view-mining-sync', 'view-inventory-sync', 'view-starred-sync']],
]

/** ROWS above in the panel's order since the grouping: group by group, row by row. */
const IN_ORDER: Array<[string, string, string]> = GROUPS.flatMap(([, ids]) => ids).map((id) => {
  const row = ROWS.find(([rid]) => rid === id)
  if (!row) throw new Error(`no row ${id}`)
  return row
})

describe('the Settings panel', () => {
  it('is a panel titled Settings with its switches one to a row, each a title and a gray subtitle (or none), in order', () => {
    const html = view()
    expect(html).toMatch(/^<section class="panel panel--view">/)
    expect(html).toContain('<h2>Settings</h2>')
    expect(html).not.toContain('<h2>View</h2>')
    expect(html.match(/class="ui-field( ui-field--sub)?"/g)).toHaveLength(ROWS.length)
    expect(html.match(/role="switch"/g)).toHaveLength(ROWS.length)
    let at = 0
    for (const [id, title, hint] of IN_ORDER) {
      const label = `<label class="ui-field__text" for="${id}"><span class="ui-field__label">${title}</span>${hint ? `<span class="ui-field__hint">${hint.replace("'", '&#x27;')}</span>` : ''}</label>`
      const where = html.indexOf(label)
      expect(where, id).toBeGreaterThan(at)
      at = where
      expect(switchTag(html, id)).toContain('role="switch"')
    }
  })

  it('Terrain dots and hX boxes drive the layer store, remembered on this device', () => {
    expect(useLayers.getState()).toMatchObject({ dots: true, boxes: true })
    expect(switchTag(view(), 'view-terrain-dots')).toContain('aria-checked="true"')

    viewSwitch('view-terrain-dots').props.onCheckedChange(false)
    expect(useLayers.getState()).toMatchObject({ dots: false, boxes: true })
    expect(JSON.parse(localStorage.getItem(LAYERS_KEY) ?? 'null')).toEqual({ dots: false, boxes: true, walkAvatarHidden: false, walkLookSphere: false, headlamp: true, spatialAudio: false, glow: true, walkLimits: true, blockShading: true, hxWalls: true, nebulas: true, sprites: true, blockStars: true })
    expect(switchTag(view(), 'view-terrain-dots')).toContain('aria-checked="false"')
    expect(switchTag(view(), 'view-hx-boxes')).toContain('aria-checked="true"')

    viewSwitch('view-hx-boxes').props.onCheckedChange(false)
    viewSwitch('view-terrain-dots').props.onCheckedChange(true)
    expect(useLayers.getState()).toMatchObject({ dots: true, boxes: false })
    expect(JSON.parse(localStorage.getItem(LAYERS_KEY) ?? 'null')).toEqual({ dots: true, boxes: false, walkAvatarHidden: false, walkLookSphere: false, headlamp: true, spatialAudio: false, glow: true, walkLimits: true, blockShading: true, hxWalls: true, nebulas: true, sprites: true, blockStars: true })
    expect(viewSwitch('view-hx-boxes').props.checked).toBe(false)

    viewSwitch('view-hx-boxes').props.onCheckedChange(true)
    expect(useLayers.getState()).toMatchObject({ dots: true, boxes: true })
  })

  it('hX boundaries starts on, sits under hX boxes, and drives the layer store, remembered on this device (owner, 2026-12-06)', () => {
    expect(useLayers.getState().hxWalls).toBe(true)
    expect(switchTag(view(), 'view-hx-walls')).toContain('aria-checked="true"')
    viewSwitch('view-hx-walls').props.onCheckedChange(false)
    expect(useLayers.getState()).toMatchObject({ hxWalls: false, boxes: true })
    expect(JSON.parse(localStorage.getItem(LAYERS_KEY) ?? 'null')).toMatchObject({ hxWalls: false })
    expect(switchTag(view(), 'view-hx-walls')).toContain('aria-checked="false"')
    viewSwitch('view-hx-walls').props.onCheckedChange(true)
    expect(useLayers.getState().hxWalls).toBe(true)
    const rows = SETTINGS_GROUPS[0].rows
    expect(rows.indexOf('view-hx-walls')).toBe(rows.indexOf('view-hx-boxes') + 1)
    expect(HX_WALLS_HINT).not.toMatch(/[\u2013\u2014]/)
  })

  it('Nebulas starts on, sits under Terrain dots, and drives the layer store, remembered on this device (owner, 2026-12-14)', () => {
    expect(useLayers.getState().nebulas).toBe(true)
    expect(switchTag(view(), 'view-nebulas')).toContain('aria-checked="true"')
    viewSwitch('view-nebulas').props.onCheckedChange(false)
    expect(useLayers.getState()).toMatchObject({ nebulas: false, dots: true })
    expect(JSON.parse(localStorage.getItem(LAYERS_KEY) ?? 'null')).toMatchObject({ nebulas: false, dots: true })
    expect(switchTag(view(), 'view-nebulas')).toContain('aria-checked="false"')
    viewSwitch('view-nebulas').props.onCheckedChange(true)
    expect(useLayers.getState().nebulas).toBe(true)
    expect(JSON.parse(localStorage.getItem(LAYERS_KEY) ?? 'null')).toMatchObject({ nebulas: true })
    const rows = SETTINGS_GROUPS.find((g) => g.id === 'protocol')!.rows
    expect(rows.indexOf('view-nebulas')).toBe(rows.indexOf('view-terrain-dots') + 1)
    // House style: no dashes in copy, and a gray line like its neighbours'.
    expect(NEBULAS_HINT).not.toMatch(/[\u2013\u2014]/)
    expect(NEBULAS_HINT.length).toBeLessThan(80)
  })

  it('Sprites starts on, sits under Nebulas, and drives the layer store, remembered on this device (owner, 2026-12-19)', () => {
    expect(useLayers.getState().sprites).toBe(true)
    expect(switchTag(view(), 'view-sprites')).toContain('aria-checked="true"')
    viewSwitch('view-sprites').props.onCheckedChange(false)
    expect(useLayers.getState()).toMatchObject({ sprites: false, nebulas: true, dots: true })
    expect(JSON.parse(localStorage.getItem(LAYERS_KEY) ?? 'null')).toMatchObject({ sprites: false, nebulas: true })
    expect(switchTag(view(), 'view-sprites')).toContain('aria-checked="false"')
    viewSwitch('view-sprites').props.onCheckedChange(true)
    expect(useLayers.getState().sprites).toBe(true)
    expect(JSON.parse(localStorage.getItem(LAYERS_KEY) ?? 'null')).toMatchObject({ sprites: true })
    const rows = SETTINGS_GROUPS.find((g) => g.id === 'protocol')!.rows
    expect(rows.indexOf('view-sprites')).toBe(rows.indexOf('view-nebulas') + 1)
    // House style: no dashes in copy, and a gray line like its neighbours'.
    expect(SPRITES_HINT).not.toMatch(/[\u2013\u2014]/)
    expect(SPRITES_HINT.length).toBeLessThan(80)
  })

  it('Block stars starts on, sits under Sprites, and drives the layer store, remembered on this device (owner, 2026-12-27)', () => {
    expect(useLayers.getState().blockStars).toBe(true)
    expect(switchTag(view(), 'view-block-stars')).toContain('aria-checked="true"')
    viewSwitch('view-block-stars').props.onCheckedChange(false)
    expect(useLayers.getState()).toMatchObject({ blockStars: false, sprites: true, nebulas: true, dots: true })
    expect(JSON.parse(localStorage.getItem(LAYERS_KEY) ?? 'null')).toMatchObject({ blockStars: false, sprites: true })
    expect(switchTag(view(), 'view-block-stars')).toContain('aria-checked="false"')
    viewSwitch('view-block-stars').props.onCheckedChange(true)
    expect(useLayers.getState().blockStars).toBe(true)
    expect(JSON.parse(localStorage.getItem(LAYERS_KEY) ?? 'null')).toMatchObject({ blockStars: true })
    const rows = SETTINGS_GROUPS.find((g) => g.id === 'protocol')!.rows
    expect(rows.indexOf('view-block-stars')).toBe(rows.indexOf('view-sprites') + 1)
    // House style: no dashes in copy, and a gray line like its neighbours'.
    expect(BLOCK_STARS_HINT).toBe('Bitcoin blocks shown as distant stars.')
    expect(BLOCK_STARS_HINT).not.toMatch(/[\u2013\u2014]/)
  })

  it('the chunk rows sit in Protocol visualization after hX boundaries, under the records they always had (owner, item #49b)', () => {
    const protocol = SETTINGS_GROUPS.find((g) => g.id === 'protocol')!.rows
    const at = protocol.indexOf('view-hx-walls')
    expect(protocol.slice(at + 1, at + 3)).toEqual(['view-chunk-outlines', 'view-chunk-walls'])
    expect(SETTINGS_GROUPS.find((g) => g.id === 'interface')!.rows).not.toContain('view-chunk-outlines')
    expect(SETTINGS_GROUPS.find((g) => g.id === 'interface')!.rows).not.toContain('view-chunk-walls')
    // Rendered under the Protocol visualization heading, before Movement's.
    const html = view()
    const from = html.indexOf('>Protocol visualization</h3>'), to = html.indexOf('>Movement</h3>')
    for (const id of ['view-chunk-outlines', 'view-chunk-walls']) {
      const i = html.indexOf(`id="${id}"`)
      expect(i).toBeGreaterThan(from)
      expect(i).toBeLessThan(to)
    }
    // Nobody's choice resets: the same records as before the move.
    expect(CHUNK_OUTLINES_PREFIX).toBe('onosendai:chunk-outlines:')
    expect(CHUNK_WALLS_PREFIX).toBe('onosendai:chunk-walls:')
  })

  it('Hide avatar in WALK starts off and drives the layer store, remembered on this device', () => {
    expect(useLayers.getState().walkAvatarHidden).toBe(false)
    expect(switchTag(view(), 'view-walk-avatar')).toContain('aria-checked="false"')
    viewSwitch('view-walk-avatar').props.onCheckedChange(true)
    expect(useLayers.getState().walkAvatarHidden).toBe(true)
    expect(JSON.parse(localStorage.getItem(LAYERS_KEY) ?? 'null')).toMatchObject({ walkAvatarHidden: true })
    expect(switchTag(view(), 'view-walk-avatar')).toContain('aria-checked="true"')
    viewSwitch('view-walk-avatar').props.onCheckedChange(false)
    expect(useLayers.getState().walkAvatarHidden).toBe(false)
  })

  it('Look sphere in WALK starts off for a new device and drives the layer store, remembered on this device', () => {
    expect(useLayers.getState().walkLookSphere).toBe(false)
    expect(switchTag(view(), 'view-walk-look')).toContain('aria-checked="false"')
    viewSwitch('view-walk-look').props.onCheckedChange(true)
    expect(useLayers.getState().walkLookSphere).toBe(true)
    expect(JSON.parse(localStorage.getItem(LAYERS_KEY) ?? 'null')).toMatchObject({ walkLookSphere: true })
    expect(switchTag(view(), 'view-walk-look')).toContain('aria-checked="true"')
    viewSwitch('view-walk-look').props.onCheckedChange(false)
    expect(useLayers.getState().walkLookSphere).toBe(false)
  })

  it('Headlamp starts on and drives the layer store, remembered on this device', () => {
    expect(useLayers.getState().headlamp).toBe(true)
    expect(switchTag(view(), 'view-headlamp')).toContain('aria-checked="true"')
    viewSwitch('view-headlamp').props.onCheckedChange(false)
    expect(useLayers.getState().headlamp).toBe(false)
    expect(JSON.parse(localStorage.getItem(LAYERS_KEY) ?? 'null')).toMatchObject({ headlamp: false })
    expect(switchTag(view(), 'view-headlamp')).toContain('aria-checked="false"')
    viewSwitch('view-headlamp').props.onCheckedChange(true)
    expect(useLayers.getState().headlamp).toBe(true)
    expect(JSON.parse(localStorage.getItem(LAYERS_KEY) ?? 'null')).toMatchObject({ headlamp: true })
  })

  it('Glow starts on and drives the layer store, remembered on this device', () => {
    expect(useLayers.getState().glow).toBe(true)
    expect(switchTag(view(), 'view-glow')).toContain('aria-checked="true"')
    viewSwitch('view-glow').props.onCheckedChange(false)
    expect(useLayers.getState().glow).toBe(false)
    expect(JSON.parse(localStorage.getItem(LAYERS_KEY) ?? 'null')).toMatchObject({ glow: false })
    viewSwitch('view-glow').props.onCheckedChange(true)
    expect(useLayers.getState().glow).toBe(true)
  })

  it('Gravity in WALK says no key in its subtitle (arkinox, 2026-11-02: no trailing Z)', () => {
    expect(view()).toContain('<span class="ui-field__hint">Fall, land and jump.</span>')
    expect(view()).not.toContain('jump. Z.')
  })

  it('Spatial Audio is the owner\'s title and line, no dash, and starts off; it drives the layer store, remembered on this device (arkinox, 2026-11-22)', () => {
    expect(SPATIAL_AUDIO_TITLE).toBe('Spatial Audio')
    expect(SPATIAL_AUDIO_HINT).toBe('See spatial audio sources and fade perimeters.')
    const html = view()
    expect(html).toContain('<label class="ui-field__text" for="view-spatial-audio"><span class="ui-field__label">Spatial Audio</span><span class="ui-field__hint">See spatial audio sources and fade perimeters.</span></label>')
    expect(html).not.toContain('Sound spheres')
    expect(html).not.toMatch(/Spatial Audio\s*[-\u2013\u2014]/)
    expect(useLayers.getState().spatialAudio).toBe(false)
    expect(switchTag(html, 'view-spatial-audio')).toContain('aria-checked="false"')
    viewSwitch('view-spatial-audio').props.onCheckedChange(true)
    expect(useLayers.getState().spatialAudio).toBe(true)
    expect(JSON.parse(localStorage.getItem(LAYERS_KEY) ?? 'null')).toMatchObject({ spatialAudio: true })
    expect(switchTag(view(), 'view-spatial-audio')).toContain('aria-checked="true"')
    viewSwitch('view-spatial-audio').props.onCheckedChange(false)
    expect(useLayers.getState().spatialAudio).toBe(false)
    expect(JSON.parse(localStorage.getItem(LAYERS_KEY) ?? 'null')).toMatchObject({ spatialAudio: false })
  })

  it('Fluid WALK drives the switch, remembered on this device', () => {
    useFluidWalk.setState({ on: false })
    expect(switchTag(view(), 'view-walk-fluid')).toContain('aria-checked="false"')
    viewSwitch('view-walk-fluid').props.onCheckedChange(true)
    expect(useFluidWalk.getState().on).toBe(true)
    expect(localStorage.getItem(FLUID_KEY)).toBe('on')
    expect(switchTag(view(), 'view-walk-fluid')).toContain('aria-checked="true"')
    viewSwitch('view-walk-fluid').props.onCheckedChange(false)
    expect(useFluidWalk.getState().on).toBe(false)
    expect(localStorage.getItem(FLUID_KEY)).toBe('off')
  })

  it('Fluid WALK paused for the chain keeps your choice on the switch and says it is paused; a tap turns it off, ends the pause and keeps it off (arkinox, 2026-11-22)', () => {
    useFluidWalk.setState({ on: true, paused: true, resumedAt: 0 })
    const html = view()
    expect(switchTag(html, 'view-walk-fluid')).toContain('aria-checked="true"')
    expect(html).toContain(`<span class="ui-field__hint">${FLUID_PAUSED_HINT}</span>`)
    expect(FLUID_PAUSED_HINT).not.toMatch(/\u2014/)
    viewSwitch('view-walk-fluid').props.onCheckedChange(false)
    expect(useFluidWalk.getState()).toMatchObject({ on: false, paused: false, resumedAt: 0 })
    expect(localStorage.getItem(FLUID_KEY)).toBe('off')
    const after = view()
    expect(switchTag(after, 'view-walk-fluid')).toContain('aria-checked="false"')
    expect(after).not.toContain(FLUID_PAUSED_HINT)
  })

  it('Gravity in WALK starts off and drives the walk, remembered on this device', () => {
    expect(useWalk.getState().gravity).toBe(false)
    expect(switchTag(view(), 'view-walk-gravity')).toContain('aria-checked="false"')
    viewSwitch('view-walk-gravity').props.onCheckedChange(true)
    expect(useWalk.getState().gravity).toBe(true)
    expect(localStorage.getItem(GRAVITY_KEY)).toBe('on')
    expect(switchTag(view(), 'view-walk-gravity')).toContain('aria-checked="true"')
    viewSwitch('view-walk-gravity').props.onCheckedChange(false)
    expect(useWalk.getState().gravity).toBe(false)
    expect(localStorage.getItem(GRAVITY_KEY)).toBe('off')
  })

  it('Hard Mode Gravity, in the owner\'s words with no dash, starts off and drives the walk, remembered on this device (arkinox, 2026-11-22)', () => {
    expect(HARD_GRAVITY_TITLE).toBe('Hard Mode Gravity')
    expect(HARD_GRAVITY_HINT).toBe('Gravity will not turn off if there is nothing to catch your fall.')
    expect(HARD_GRAVITY_TITLE + HARD_GRAVITY_HINT).not.toMatch(/[\u2013\u2014]/)
    expect(useWalk.getState().hardGravity).toBe(false)
    expect(switchTag(view(), 'view-walk-gravity-hard')).toContain('aria-checked="false"')
    viewSwitch('view-walk-gravity-hard').props.onCheckedChange(true)
    expect(useWalk.getState().hardGravity).toBe(true)
    expect(localStorage.getItem(HARD_GRAVITY_KEY)).toBe('on')
    expect(switchTag(view(), 'view-walk-gravity-hard')).toContain('aria-checked="true"')
    viewSwitch('view-walk-gravity-hard').props.onCheckedChange(false)
    expect(useWalk.getState().hardGravity).toBe(false)
    expect(localStorage.getItem(HARD_GRAVITY_KEY)).toBe('off')
  })

  it('Chain trail starts off with Show only last 1,000 movements on under it; both kept for each identity on its own (owner, 2026-12-14)', () => {
    const me = useCyberspace.getState().identity
    const other = { pubkey: 'c7'.repeat(32), npub: 'npub-other' }
    expect(CHAIN_TRAIL_RECENT_TITLE).toBe('Show only last 1,000 movements')
    expect(movesToKv(CHAIN_TRAIL_PREFIX + me.pubkey)).toBe(true)
    expect(movesToKv(CHAIN_TRAIL_RECENT_PREFIX + me.pubkey)).toBe(true)
    // The new default: the whole trail off, the last 1,000 on, and the row under it indented, the same switch.
    expect(trailMode()).toBe('recent')
    let html = view()
    expect(switchTag(html, 'view-chain-trail')).toContain('aria-checked="false"')
    expect(switchTag(html, CHAIN_TRAIL_RECENT_ROW)).toContain('aria-checked="true"')
    expect(html).toContain(`<div class="ui-field ui-field--sub"><button type="button" role="switch" aria-checked="true"`)
    expect(html.indexOf(`id="${CHAIN_TRAIL_RECENT_ROW}"`)).toBeGreaterThan(html.indexOf('id="view-chain-trail"'))
    expect(html.indexOf(`id="${CHAIN_TRAIL_RECENT_ROW}"`)).toBeLessThan(html.indexOf('id="view-chain-settle"'))

    // Both off: no trail at all.
    viewSwitch(CHAIN_TRAIL_RECENT_ROW).props.onCheckedChange(false)
    expect(trailMode()).toBe('off')
    expect(kvGet(CHAIN_TRAIL_RECENT_PREFIX + me.pubkey)).toBe('0')
    expect(switchTag(view(), CHAIN_TRAIL_RECENT_ROW)).toContain('aria-checked="false"')

    // The whole trail on: the row under it goes, its choice kept.
    viewSwitch('view-chain-trail').props.onCheckedChange(true)
    expect(trailMode()).toBe('full')
    expect(kvGet(CHAIN_TRAIL_PREFIX + me.pubkey)).toBe('1')
    html = view()
    expect(switchTag(html, 'view-chain-trail')).toContain('aria-checked="true"')
    expect(html).not.toContain(`id="${CHAIN_TRAIL_RECENT_ROW}"`)
    expect(html).not.toContain('ui-field--sub')

    // Another identity has its own: the defaults.
    useCyberspace.setState({ identity: other })
    try {
      expect(trailMode()).toBe('recent')
      expect(kvGet(CHAIN_TRAIL_PREFIX + other.pubkey)).toBeNull()
    } finally {
      useCyberspace.setState({ identity: me })
    }
    // Read again from storage, as a fresh load does.
    chainTrail.forget()
    chainTrailRecent.forget()
    expect(trailMode()).toBe('full')
    viewSwitch('view-chain-trail').props.onCheckedChange(false)
    expect(trailMode()).toBe('off')
    viewSwitch(CHAIN_TRAIL_RECENT_ROW).props.onCheckedChange(true)
    expect(trailMode()).toBe('recent')
    // The old device-wide record is never written.
    expect(localStorage.getItem('onosendai:showTrail')).toBeNull()
  })

  it('an identity with no trail record of its own keeps the choice this device made with the old switch', () => {
    const fresh = { pubkey: 'c8'.repeat(32), npub: 'npub-fresh' }
    const me = useCyberspace.getState().identity
    useCyberspace.setState({ identity: fresh })
    try {
      // Turned off with the old switch: no trail at all, not the last 1,000.
      localStorage.setItem('onosendai:showTrail', '0')
      expect(trailMode()).toBe('off')
      // Turned back on with it: the whole trail, as before.
      localStorage.setItem('onosendai:showTrail', '1')
      expect(trailMode()).toBe('full')
      // A choice of its own wins over the device's.
      chainTrail.set(false)
      expect(trailMode()).toBe('recent')
      localStorage.removeItem('onosendai:showTrail')
      expect(trailMode()).toBe('recent')
    } finally {
      useCyberspace.setState({ identity: me })
    }
  })

  it('Region keys drives showSecrets, the flag the scene draws the cages from, off until turned on, remembered on this device', () => {
    // Off by default (arkinox, 2026-11-12): a device that never touched the switch saved nothing.
    expect(useCyberspace.getState().showSecrets).toBe(false)
    expect(switchTag(view(), 'view-region-keys')).toContain('aria-checked="false"')

    viewSwitch('view-region-keys').props.onCheckedChange(true)
    expect(useCyberspace.getState().showSecrets).toBe(true)
    expect(localStorage.getItem('onosendai:showSecrets')).toBe('1')
    expect(switchTag(view(), 'view-region-keys')).toContain('aria-checked="true"')

    viewSwitch('view-region-keys').props.onCheckedChange(false)
    expect(useCyberspace.getState().showSecrets).toBe(false)
    expect(localStorage.getItem('onosendai:showSecrets')).toBe('0')
  })

  it('Sound effects starts on, turns off and on, and is kept for each identity on its own (owner, 2026-11-24)', () => {
    const me = useCyberspace.getState().identity
    const other = { pubkey: 'c3'.repeat(32), npub: 'npub-other' }
    // A record per identity that kvStore keeps in IndexedDB, not localStorage.
    expect(movesToKv(SFX_PREFIX + me.pubkey)).toBe(true)
    expect(sfxOn()).toBe(true)
    expect(switchTag(view(), 'view-sfx')).toContain('aria-checked="true"')
    viewSwitch('view-sfx').props.onCheckedChange(false)
    expect(sfxOn()).toBe(false)
    expect(kvGet(SFX_PREFIX + me.pubkey)).toBe('0')
    expect(switchTag(view(), 'view-sfx')).toContain('aria-checked="false"')
    // Another identity has its own switch, on by default; switching back finds yours as you left it.
    useCyberspace.setState({ identity: other })
    try {
      expect(switchTag(view(), 'view-sfx')).toContain('aria-checked="true"')
      expect(kvGet(SFX_PREFIX + other.pubkey)).toBeNull()
    } finally {
      useCyberspace.setState({ identity: me })
    }
    // Read again from storage, as a fresh load does.
    forgetSfxSwitch()
    expect(switchTag(view(), 'view-sfx')).toContain('aria-checked="false"')
    viewSwitch('view-sfx').props.onCheckedChange(true)
    expect(sfxOn()).toBe(true)
    expect(kvGet(SFX_PREFIX + me.pubkey)).toBe('1')
  })

  it('Chain settling starts off for everyone, turns on and off, and is kept for each identity on its own (owner, 2026-12-02)', () => {
    expect([CHAIN_SETTLE_TITLE, CHAIN_SETTLE_HINT]).toEqual(['Chain settling', 'An outline and a box as each move lands on your chain.'])
    const me = useCyberspace.getState().identity
    const other = { pubkey: 'c4'.repeat(32), npub: 'npub-other' }
    expect(movesToKv(CHAIN_SETTLE_PREFIX + me.pubkey)).toBe(true)
    expect(chainSettleShown()).toBe(false)
    expect(switchTag(view(), 'view-chain-settle')).toContain('aria-checked="false"')
    viewSwitch('view-chain-settle').props.onCheckedChange(true)
    expect(chainSettleShown()).toBe(true)
    expect(kvGet(CHAIN_SETTLE_PREFIX + me.pubkey)).toBe('1')
    expect(switchTag(view(), 'view-chain-settle')).toContain('aria-checked="true"')
    // Another identity has its own switch, off by default; switching back finds yours as you left it.
    useCyberspace.setState({ identity: other })
    try {
      expect(switchTag(view(), 'view-chain-settle')).toContain('aria-checked="false"')
      expect(kvGet(CHAIN_SETTLE_PREFIX + other.pubkey)).toBeNull()
    } finally {
      useCyberspace.setState({ identity: me })
    }
    // Read again from storage, as a fresh load does.
    forgetChainSettleSwitch()
    expect(switchTag(view(), 'view-chain-settle')).toContain('aria-checked="true"')
    viewSwitch('view-chain-settle').props.onCheckedChange(false)
    expect(chainSettleShown()).toBe(false)
    expect(kvGet(CHAIN_SETTLE_PREFIX + me.pubkey)).toBe('0')
  })

  it('No HUD and XOR BITS start off, each turns and is kept for each identity on its own (owner, 2026-12-03)', () => {
    const me = useCyberspace.getState().identity
    const other = { pubkey: 'c5'.repeat(32), npub: 'npub-other' }
    for (const [id, sw, prefix, byDefault] of [['view-no-hud', noHud, NO_HUD_PREFIX, false], ['view-xor-bits', xorBits, XOR_BITS_PREFIX, false]] as const) {
      expect(movesToKv(prefix + me.pubkey)).toBe(true)
      expect(sw.on()).toBe(byDefault)
      expect(switchTag(view(), id)).toContain(`aria-checked="${byDefault}"`)
      viewSwitch(id).props.onCheckedChange(!byDefault)
      expect(sw.on()).toBe(!byDefault)
      expect(kvGet(prefix + me.pubkey)).toBe(byDefault ? '0' : '1')
      expect(switchTag(view(), id)).toContain(`aria-checked="${!byDefault}"`)
      useCyberspace.setState({ identity: other })
      try {
        expect(switchTag(view(), id)).toContain(`aria-checked="${byDefault}"`)
        expect(kvGet(prefix + other.pubkey)).toBeNull()
      } finally {
        useCyberspace.setState({ identity: me })
      }
      // Read again from storage, as a fresh load does.
      sw.forget()
      expect(switchTag(view(), id)).toContain(`aria-checked="${!byDefault}"`)
      viewSwitch(id).props.onCheckedChange(byDefault)
      expect(sw.on()).toBe(byDefault)
    }
  })

  it('Chunk outlines and Chunk walls up close start on, each turns and is kept for each identity on its own (owner, item #49)', () => {
    const me = useCyberspace.getState().identity
    const other = { pubkey: 'c6'.repeat(32), npub: 'npub-other' }
    for (const [id, sw, prefix] of [['view-chunk-outlines', chunkOutlines, CHUNK_OUTLINES_PREFIX], ['view-chunk-walls', chunkWalls, CHUNK_WALLS_PREFIX]] as const) {
      expect(movesToKv(prefix + me.pubkey)).toBe(true)
      expect(sw.on()).toBe(true)
      expect(switchTag(view(), id)).toContain('aria-checked="true"')
      viewSwitch(id).props.onCheckedChange(false)
      expect(sw.on()).toBe(false)
      expect(kvGet(prefix + me.pubkey)).toBe('0')
      expect(switchTag(view(), id)).toContain('aria-checked="false"')
      useCyberspace.setState({ identity: other })
      try {
        expect(switchTag(view(), id)).toContain('aria-checked="true"')
        expect(kvGet(prefix + other.pubkey)).toBeNull()
      } finally {
        useCyberspace.setState({ identity: me })
      }
      // Read again from storage, as a fresh load does.
      sw.forget()
      expect(switchTag(view(), id)).toContain('aria-checked="false"')
      viewSwitch(id).props.onCheckedChange(true)
      expect(sw.on()).toBe(true)
    }
  })

  it('touches no other flag: each switch changes only its own', () => {
    // From every switch on (Region keys starts off: turned on first).
    useCyberspace.getState().setShowSecrets(true)
    chainTrail.set(true)
    const flags = () => ({ ...useLayers.getState(), trail: chainTrail.on(), keys: useCyberspace.getState().showSecrets })
    const pick = ({ dots, boxes, trail, keys }: ReturnType<typeof flags>) => ({ dots, boxes, trail, keys })
    const all = { dots: true, boxes: true, trail: true, keys: true }
    expect(pick(flags())).toEqual(all)
    const named: Array<[string, keyof typeof all]> = [
      ['view-terrain-dots', 'dots'], ['view-hx-boxes', 'boxes'], ['view-chain-trail', 'trail'], ['view-region-keys', 'keys'],
    ]
    for (const [id, flag] of named) {
      viewSwitch(id).props.onCheckedChange(false)
      expect(pick(flags()), id).toEqual({ ...all, [flag]: false })
      viewSwitch(id).props.onCheckedChange(true)
    }
    // Back to the default, the whole trail off, for the tests after.
    chainTrail.set(false)
  })
})

describe('the Settings groups (arkinox, 2026-11-22: "group the settings ... with subheadings and HRs")', () => {
  it('five subheadings in the owner\'s order, each with its rows in order', () => {
    expect(SETTINGS_GROUPS.map((g) => [g.title, [...g.rows]])).toEqual(GROUPS)
    const html = view()
    const titles = [...html.matchAll(/<h3 class="view__subhead" id="view-group-[a-z]+">([^<]+)<\/h3>/g)].map((m) => m[1])
    expect(titles).toEqual(GROUPS.map(([t]) => t))
    // Each row's switch sits after its own subheading and before the next one.
    const at = (s: string): number => html.indexOf(s)
    GROUPS.forEach(([title, ids], i) => {
      const from = at(`>${title}</h3>`)
      const to = i + 1 < GROUPS.length ? at(`>${GROUPS[i + 1][0]}</h3>`) : html.length
      let last = from
      for (const id of ids) {
        const where = at(`id="${id}"`)
        expect(where, `${id} under ${title}`).toBeGreaterThan(last)
        expect(where, `${id} under ${title}`).toBeLessThan(to)
        last = where
      }
    })
  })

  it('a thin rule between groups, none before the first or after the last', () => {
    const html = view()
    expect(html.match(/<hr class="view__rule"\/>/g)).toHaveLength(GROUPS.length - 1)
    expect(html.indexOf('<hr')).toBeGreaterThan(html.indexOf('>Protocol visualization</h3>'))
    expect(html.lastIndexOf('<hr')).toBeLessThan(html.indexOf('>Sync</h3>'))
  })

  it('each group is labeled by its subheading for a screen reader', () => {
    const html = view()
    for (const g of SETTINGS_GROUPS) {
      expect(html).toContain(`<div class="view__group" role="group" aria-labelledby="view-group-${g.id}"><h3 class="view__subhead" id="view-group-${g.id}">${g.title}</h3>`)
    }
  })

  it('loses no setting: every row is in exactly one group, and every switch in the panel is in one', () => {
    const grouped = SETTINGS_GROUPS.flatMap((g) => g.rows)
    expect(new Set(grouped).size).toBe(grouped.length)
    expect([...grouped].sort()).toEqual(ROWS.map(([id]) => id).sort())
    const switches = [...view().matchAll(/<button[^>]*role="switch"[^>]*id="([^"]+)"|<button[^>]*id="([^"]+)"[^>]*role="switch"/g)].map((m) => m[1] ?? m[2])
    expect(switches).toEqual(IN_ORDER.map(([id]) => id))
  })

  it('no dash in a subheading', () => {
    for (const g of SETTINGS_GROUPS) expect(g.title).not.toMatch(/[\u2013\u2014-]/)
  })

  it('Optimize chain is the sync limit row renamed: same switch id, same store flag, the default on, kept on this device', () => {
    expect(WALK_LIMITS_TITLE).toBe('Optimize chain')
    expect(WALK_LIMITS_HINT).toBe('Pauses fluid walk when the chain falls behind. Walking without fluid makes fewer new chain events, so the chain catches up.')
    expect(WALK_LIMITS_ROW).toBe('view-walk-limits')
    const html = view()
    expect(html).not.toContain('Pause fluid walk when the chain falls behind</span>')
    expect(html).toContain(`<label class="ui-field__text" for="${WALK_LIMITS_ROW}"><span class="ui-field__label">Optimize chain</span>`)
    expect(useLayers.getState().walkLimits).toBe(true)
    expect(switchTag(html, WALK_LIMITS_ROW)).toContain('aria-checked="true"')
    viewSwitch(WALK_LIMITS_ROW).props.onCheckedChange(false)
    expect(useLayers.getState().walkLimits).toBe(false)
    expect(JSON.parse(localStorage.getItem(LAYERS_KEY) ?? 'null')).toMatchObject({ walkLimits: false })
    viewSwitch(WALK_LIMITS_ROW).props.onCheckedChange(true)
    expect(useLayers.getState().walkLimits).toBe(true)
  })
})

describe('the switches have one home: their old controls are gone', () => {
  it('the Movement proof panel has no layer chips and no switch', () => {
    const html = renderToString(createElement(ProofPanel))
    expect(html).toContain('KEYRING')
    expect(html).not.toContain('REGION KEYS')
    expect(html).not.toContain('proof__layers')
    expect(html).not.toContain('hX BOXES')
    expect(html).not.toContain('role="switch"')
  })

  it('the Proof chain panel has no trail switch', () => {
    const html = renderToString(createElement(ChainPanel))
    expect(html).toContain('Proof chain')
    expect(html).not.toContain('chain-show-trail')
    expect(html).not.toContain('Show chain trail')
    expect(html).not.toContain('role="switch"')
  })

  it('the KEYRING list (once Region keys) has no draw-in-the-scene checkbox', () => {
    if (typeof document === 'undefined') (globalThis as { document?: unknown }).document = { body: {} }
    const html = renderToString(createElement(SecretsModal, { onClose: () => {} }))
    expect(html).toContain('Keyring')
    expect(html).not.toContain('secrets-draw')
    expect(html).not.toContain('Draw them in the scene')
    expect(html).not.toContain('ui-checkbox')
  })
})

describe('the tutorial is not in Settings (owner, 2026-11-13: moved into the menu\'s Tutorial panel)', () => {
  it('has no tutorial switch, RESUME or RESTART, whatever the switch says', async () => {
    const { useTutorialSwitch } = await import('../../tutorial/gate')
    for (const value of [null, true, false]) {
      useTutorialSwitch.setState({ value })
      expect(view()).not.toContain('view-tutorial')
      expect(view()).not.toContain('TUTORIAL')
    }
    useTutorialSwitch.setState({ value: null })
  })
})

describe('Sync hidden list (owner ruling, 2026-11-15)', () => {
  it('starts on, turns off and on, is remembered on this device, and says what it does in EXPLAIN', async () => {
    const { useHidesSync } = await import('../../store/hidesSync')
    expect(useHidesSync.getState().enabled).toBe(true)
    expect(switchTag(view(), 'view-hides-sync')).toContain('aria-checked="true"')
    viewSwitch('view-hides-sync').props.onCheckedChange(false)
    expect(useHidesSync.getState().enabled).toBe(false)
    expect(localStorage.getItem('onosendai:hides-sync')).toBe('0')
    expect(switchTag(view(), 'view-hides-sync')).toContain('aria-checked="false"')
    viewSwitch('view-hides-sync').props.onCheckedChange(true)
    expect(localStorage.getItem('onosendai:hides-sync')).toBe('1')
    // EXPLAIN is folded until tapped: its words, from the panel's element tree.
    const words = (n: ReactNode): string => (typeof n === 'string' ? n : Array.isArray(n) ? n.map(words).join('') : isValidElement(n) ? words((n.props as { children?: ReactNode }).children) : '')
    const explain = words((ViewPanel() as ReactElement<{ children: ReactNode }>).props.children).replace(/\s+/g, ' ')
    expect(explain).toContain('Your list of hidden things is saved to the relay, encrypted so only you can read it.')
    expect(explain).toContain('Any device signed in as you shows the same list')
    expect(explain).toContain('no NIP-44')
    expect(explain).not.toContain('—')
  })

  it('a signer with no NIP-44 says so under the switch', async () => {
    const { useHidesSync } = await import('../../store/hidesSync')
    useHidesSync.setState({ enabled: true, status: 'unsupported', note: 'Your signer has no NIP-44 encryption, so your list of hidden things stays on this device.' })
    expect(view()).toContain('Your signer has no NIP-44 encryption')
    useHidesSync.setState({ status: 'idle', note: null })
  })
})
