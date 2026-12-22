import 'fake-indexeddb/auto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as any).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() }, key: () => null, get length() { return mem.size } }
  ;(globalThis as any).WebSocket = class { static OPEN = 1; readyState = 0; send() {} close() {} addEventListener() {} removeEventListener() {} }
  ;(globalThis as any).window ??= globalThis
})
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../placingLayout', async (orig) => ({ ...(await orig() as object), usePlacingLayout: () => true }))
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
vi.mock('../../lib/chains', async (orig) => ({ ...(await orig() as object), fetchChainEvents: vi.fn(async () => []), confirmChainEvents: vi.fn(async () => []), watchAuthor: vi.fn(() => () => {}) }))
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: any) => { const hook = (real as any).create(init); return Object.assign((sel: any = (x: any) => x) => sel(hook.getState()), hook) }
  return { ...real, create: (init?: any) => (init === undefined ? live : live(init)) }
})
import { TouchControls } from '../../hud/TouchControls'
import { ViewFlyButtons } from '../../hud/ViewFlyButtons'
import { ChatDock } from '../../hud/ChatDock'
import { ViewHotbar } from '../Hotbar'
import { DeployBar } from '../../hud/DeployBar'
import { InventorySheet } from '../TerrainView'
import { SavedChunks } from '../SavedChunks'
import { openSavedChunks, closeSavedChunks } from '../savedChunksUi'
import { useBagOpen } from '../bagOpen'
import { useShards } from '../../store/useShards'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { useCyberspace } from '../../store/useCyberspace'
import { useViewToggle } from '../../store/viewToggle'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { useTerrain } from '../../store/useTerrain'
import { emptyInventory } from '../../lib/terrain/terrainDb'
import { useNudge } from '../../store/nudge'
import { useLadder } from '../../store/useLadder'
import { NO_PROGRESS } from '../../lib/ladder/ladder'
import { setFingerInput } from '../../hooks/useFingerInput'
import { resetStarredChunks, setStarredDeps, starChunk } from '../../store/starredChunks'
import { chunkKey } from '../../lib/terrain/coords'

const CSS = readFileSync('src/styles.css', 'utf8')
const CHAMFER = readFileSync('src/hud/ui/chamfer.css', 'utf8')
const OUT = process.env.SHOT_HTML!
const save = (name: string, body: string, app = 'app'): void => {
  writeFileSync(`${OUT}/${name}.html`, `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${CHAMFER}\n${CSS}\nbody{margin:0;background:linear-gradient(160deg,#0a1a2a,#03070c)}</style></head><body><div class="${app}">${body}</div></body></html>`)
}
it('writes the pages', async () => {
  mkdirSync(OUT, { recursive: true })
  await placeSpawn()
  const S = () => useCyberspace.getState()
  S().cancel(); S().viewHere()
  useViewToggle.setState({ fromMain: true })
  useNewcomer.setState({ record: { seen: [] } })
  useTerrain.setState({ inventory: { ...emptyInventory(), counts: { 1: 12 } } })
  for (const [size, finger] of [['390x844', true], ['1440x900', false]] as const) {
    setFingerInput(finger)
    useCyberspace.setState({ scaleExp: 2, cursor: { ...S().position, x: S().position.x + 8n } })
    save(`2-view-nudge-shut-${size}`, [TouchControls, ViewHotbar, ChatDock, ViewFlyButtons].map((c) => renderToString(createElement(c as any))).join(''))
    useNudge.setState({ open: true })
    save(`1-view-nudge-${size}`, '<button type="button" class="hamburger-menu chamfered" aria-label="Show panels"><span class="hamburger-menu__bars"></span></button>' + [TouchControls, ViewHotbar, ChatDock, ViewFlyButtons].map((c) => renderToString(createElement(c as any))).join(''))
    useNudge.setState({ open: false })
    useShards.setState({ pending: { type: 'message', text: 'hi' } as never })
    save(`3-place-move-${size}`, [TouchControls, ViewHotbar].map((c) => renderToString(createElement(c as any))).join('') + renderToString(createElement(DeployBar, { pad: true })))
    useShards.getState().cancelDeploy()
    S().viewHere()
  }
  const pk = S().identity.pubkey
  useLadder.setState({ owner: pk, progress: { ...NO_PROGRESS, earned: { 'first-survey': 10, 'first-dig': 11 }, seen: 10 }, decode: null } as never)
  useTerrain.setState({ sheet: true })
  for (const size of ['390x844', '1440x900']) {
    save(`4-badge-dot-${size}`, renderToString(createElement(InventorySheet)), 'app app--bag')
    useBagOpen.setState({ tab: 'badges' } as never)
    save(`4-badge-dot-lit-${size}`, renderToString(createElement(InventorySheet)), 'app app--bag')
    useBagOpen.setState({ tab: 'resources' } as never)
  }
  resetStarredChunks()
  setStarredDeps({ self: () => 'a'.repeat(64), live: () => false, storage: null, prefs: null })
  const key = chunkKey({ x: 0x1234567890abcdef12340n, y: 0xfedcba0987654321fed80n, z: 0x0f0f0f0f0f0f0f0f0f0e0n, plane: 0 })
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 16, 12))
  starChunk(key, { g: 'volcanic', k: 14, m: 11, r: [[42, 1, 0, 1], [7, 40, 3, 0], [1, 9000, 12, 1]], d: '07'.repeat(24) + '00'.repeat(8), v: 1795799000 } as never)
  now.mockRestore()
  openSavedChunks(key)
  for (const size of ['390x844', '1440x900']) save(`5-saved-card-${size}`, renderToString(createElement(SavedChunks)))
  closeSavedChunks()
}, 120_000)
