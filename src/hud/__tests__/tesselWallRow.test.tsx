/**
 * tesselWallRow.test.tsx - a Tessel's card says its wall by its hX, the label
 * the first-person hX walls put on that same wall (owner, 2026-12-25: "'wall:
 * on a tall wall' sounds like a dr suess book. why don't you just list the
 * hX's size of the wall?"; and of "How it is made": "tall wall... please
 * revise"): the WALL row on the card and in "How it is made" reads "h10" for
 * a dweller on the wall at x = 1024 (2^10), and the panel's words say the
 * wall's h, never how tall it is.
 */
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { mount, textOf, type Host } from '../../test/elementRoot'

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
// Nothing here may reach a relay.
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
vi.mock('../../lib/sprites/blocks', async () => {
  const f = await import('../../lib/sprites/__tests__/spritesFixture')
  return { seedBlocks: () => f.fixtureBlocks(970600) }
})

// The card's copy buttons clear their timers on window when the card goes (hud/ui/CopyValue.tsx), as in spriteOffer.test.tsx.
;(globalThis as { window?: unknown }).window ??= globalThis

import { SpriteCardView } from '../SpriteModal'
import { spriteDetail } from '../../lib/sprites'
import { PATCH_BITS } from '../../lib/sprites/constants'
import { wallDwellerOf, type WallDweller } from '../../lib/sprites/wallDweller'
import { lineHeight } from '../../lib/hxWall'
import { hash, spriteVectors as V, time } from '../../lib/sprites/__tests__/spritesFixture'

const P = 1n << BigInt(PATCH_BITS)
/** The first dweller on the x wall at `x`, scanning patches along y. */
function firstOn(x: bigint): WallDweller {
  for (let i = 0n; i < 200000n; i++) {
    const s = wallDwellerOf(0, x, i * P, 1n << 40n, 0, () => 8)
    if (s) return s
  }
  throw new Error('none found')
}

const rows = (all: Host[], cls: string): Record<string, string> => {
  const out: Record<string, string> = {}
  for (const dl of all.filter((h) => h.type === 'dl' && h.props.className === cls)) {
    for (const row of dl.children as Host[]) {
      const dt = (row.children as Host[]).find((c) => c.type === 'dt')!
      const dd = (row.children as Host[]).find((c) => c.type === 'dd')!
      out[textOf(dt)] = textOf(dd)
    }
  }
  return out
}

describe('a Tessel card\'s wall', () => {
  const s = firstOn(1024n)
  const d = spriteDetail(s.id, null, { wallMs: V.sprites[1].positions[1].t_ms, clock: 970600, time, hash })!

  it('is the wall at x = 1024, which the first-person hX wall labels h10', () => {
    expect(d.name).toBe('Tessel')
    expect(s.bx).toBe(1024n)
    expect(lineHeight(1024n)).toBe(10)
  })

  it('its WALL row, on the card and in "How it is made", reads h10', async () => {
    const m = await mount(createElement(SpriteCardView, { detail: d, yourPlane: 0, onClose: () => {}, onView: () => {} }))
    expect(rows(m.all(), 'spritecard__rows').Wall).toBe('h10')
    expect(rows(m.all(), 'spritecard__genome').Wall).toBe('h10')
    await m.unmount()
  })

  it('"How it is made" says the wall\'s h, and nothing on the card says how tall a wall is', async () => {
    const m = await mount(createElement(SpriteCardView, { detail: d, yourPlane: 0, onClose: () => {}, onView: () => {} }))
    const made = textOf(m.all().find((h) => h.type === 'details' && h.props.className === 'spritecard__made')!)
    expect(made).toContain('Cyberspace is cut by walls, and those of h7 and up stand every 128 gibsons.')
    expect(made).toContain('It lives on an h10 wall; the higher the wall\'s h, the larger the dweller and the more lights it has.')
    const card = m.all().filter((h) => h.type === 'div' && typeof h.props.className === 'string' && h.props.className.includes('spritecard')).map(textOf).join(' ')
    expect(card).not.toMatch(/tall/i)
    await m.unmount()
  })
})
