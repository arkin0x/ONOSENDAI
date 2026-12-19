/**
 * spectateChainChip.test.tsx: the CHAIN chip while spectating (owner, 2026-12-19: "when i spectate on prod, the chain
 * chip is missing so i cant see an avatars history").
 *
 * A spectated chain is read in link-sized pages (lib/chains.ts plainPageAsk), which for a long chain takes most of a
 * minute, and until it is in the chip was not drawn at all. It stands from the first moment now, amber as your own is
 * while it loads, with no body (your LIVE switch is not theirs), and opens on their chain once it is in. Someone with
 * nothing on the relay still has no chip.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, type Host } from '../../test/elementRoot'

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
vi.mock('../../hooks/useSocial', () => ({ useActionComments: () => ({ comments: [], loading: false, refresh: () => {} }) }))

import { ChainExplorer } from '../ChainExplorer'
import { useChainUi } from '../../store/useChainUi'
import { useCyberspace, type CyberspaceState } from '../../store/useCyberspace'

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { document?: unknown }).document ??= { visibilityState: 'visible', addEventListener: () => undefined, removeEventListener: () => undefined }

const THEM = 'b'.repeat(64)
const SECTOR = '25200497907045552-36003453695486078-14837699276459992'
/** Their chain, `n` actions long. */
const theirChain = (n: number): unknown[] => Array.from({ length: n }, (_, i) => ({
  id: i.toString(16).padStart(64, '0'),
  pubkey: THEM,
  type: i === 0 ? 'spawn' : 'hop',
  name: i === 0 ? 'SPAWN' : 'HOP',
  role: i === 0 ? 'spawn' : 'move',
  position: { x: BigInt(i), y: 2n, z: 3n },
  plane: 0,
  created_at: 1_700_000_000 + i,
  createdAt: 1_700_000_000 + i,
  coordHex: 'c'.repeat(64),
  sector: SECTOR,
  proofHash: 'a'.repeat(64),
  prevCoordHex: null,
}))
/** Spectating THEM, their chain `n` long so far, the read `status`. The explorer opens, as spectating opens it. */
function spectating(n: number, status: NonNullable<CyberspaceState['spectate']>['status']): void {
  const s = useCyberspace.getState()
  useCyberspace.setState({
    spectate: { pubkey: THEM, npub: 'npub1them', events: [], actions: theirChain(n), lastActive: null, status, returnView: s.view.clone(), known: null },
    exploreIndex: null,
    focusStand: () => null,
  } as never)
  useChainUi.setState({ explorerOpen: true })
}

const realStand = useCyberspace.getState().focusStand
afterEach(() => {
  useCyberspace.setState({ spectate: null, exploreIndex: null, forkNotice: null, focusStand: realStand })
  useChainUi.setState({ explorerOpen: false })
})

const cls = (h: Host): string[] => String(h.props.className ?? '').split(' ')
const chainChip = (all: Host[]): Host | undefined => all.find((h) => h.type === 'button' && cls(h).includes('explorer__toggle'))
const bodies = (all: Host[]): Host[] => all.filter((h) => cls(h).includes('explorer__body'))

describe('the CHAIN chip while spectating', () => {
  it('stands while their chain is still being read, amber, with no body over it', async () => {
    spectating(0, 'loading')
    const m = await mount(<ChainExplorer />)
    const chip = chainChip(m.all())
    expect(chip, 'the CHAIN chip is drawn while their chain is read').toBeTruthy()
    expect(cls(chip!)).toContain('is-sync')
    expect(chip!.props['aria-label']).toMatch(/reading their chain/)
    // Not your LIVE switch: their chain is not yours to publish.
    expect(bodies(m.all())).toHaveLength(0)
  })

  it('opens on their chain once it is in', async () => {
    spectating(5, 'live')
    const m = await mount(<ChainExplorer />)
    expect(chainChip(m.all())).toBeTruthy()
    expect(bodies(m.all())).toHaveLength(1)
    expect(m.all().some((h) => cls(h).includes('explorer__count'))).toBe(true)
  })

  it('stands on a chain in hand while the relays are still asked', async () => {
    spectating(3, 'loading')
    const m = await mount(<ChainExplorer />)
    expect(chainChip(m.all())).toBeTruthy()
    expect(bodies(m.all())).toHaveLength(1)
  })

  it('is not drawn for someone with nothing on the relay', async () => {
    spectating(0, 'empty')
    const m = await mount(<ChainExplorer />)
    expect(chainChip(m.all())).toBeUndefined()
  })
})
