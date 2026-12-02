/**
 * portalRow.test.tsx - the workshop's PORTAL switch (owner, 2026-11-30: "a
 * way to designate a shard as a portal in the workshop"): in the SHARD
 * sheet after BOUNCE, OFF or ON, writing `portal: true` into the payload
 * (DECK-0003 §1.20) and nothing for OFF; and the deploy bar's PORTAL cards
 * then show for a build that holds such a shard, itself or as a part.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../hud/ShardThumb', () => ({ ShardThumb: () => null }))

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

import { newShard, toPayload, type ShardModel } from 'sno-core/shards'
import { useWorkshop } from '../../store/useWorkshop'
import { useCyberspace } from '../../store/useCyberspace'
import { PortalRow } from '../shardRows'
import { placesPortal } from '../../store/portalDraft'
import { isPortal } from '../../lib/portal'

const SOURCE = readFileSync(join(__dirname, '..', 'sheets', 'ShardSheet.tsx'), 'utf8')

function square(name: string): ShardModel {
  return { ...newShard(name), mode: 'solid', vertices: [{ p: [0, 0, 0], c: [1, 1, 1] }, { p: [1, 0, 0], c: [1, 1, 1] }, { p: [0, 1, 0], c: [1, 1, 1] }], faces: [[0, 1, 2]] }
}

const pressed = (html: string): string[] => [...html.matchAll(/aria-pressed="true"[^>]*>([^<]+)</g)].map((m) => m[1])

let win: ShardModel

beforeEach(() => {
  win = square('Window')
  useWorkshop.setState({ shards: [win], currentId: win.id, past: [], future: [] })
})

describe('PORTAL in the SHARD sheet', () => {
  it('sits after BOUNCE', () => {
    const body = SOURCE.slice(SOURCE.indexOf('export function ShardBody('))
    expect(body.indexOf('<PortalRow />')).toBeGreaterThan(body.indexOf('<BounceRow />'))
  })

  it('OFF by default; ON writes portal: true and OFF takes it away', () => {
    expect(pressed(renderToStaticMarkup(<PortalRow />))).toEqual(['OFF'])
    useWorkshop.getState().setPortal(true)
    expect(pressed(renderToStaticMarkup(<PortalRow />))).toEqual(['ON'])
    const on = useWorkshop.getState().current()!
    expect(isPortal(on)).toBe(true)
    expect((toPayload(on) as unknown as Record<string, unknown>).portal).toBe(true)
    useWorkshop.getState().setPortal(false)
    expect('portal' in (toPayload(useWorkshop.getState().current()!) as unknown as Record<string, unknown>)).toBe(false)
  })
})

describe('placing a build that holds a portal', () => {
  it('the PORTAL cards are for the window itself, and for a frame that places it from the workshop', () => {
    useWorkshop.getState().setPortal(true)
    const portal = useWorkshop.getState().current()!
    expect(placesPortal(portal)).toBe(true)
    const me = useCyberspace.getState().identity.pubkey
    const frame: ShardModel = { ...square('Frame'), refs: [['a', `33331:${me}:${portal.id}`]], parts: [{ ref: 0, at: [0, 0, 0], turn: [0, 0, 0], step: 0 }] }
    useWorkshop.setState({ shards: [portal, frame] })
    expect(placesPortal(frame)).toBe(true)
    expect(placesPortal(square('Plain'))).toBe(false)
  })
})
