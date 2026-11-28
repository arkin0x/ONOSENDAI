/**
 * legacyCorner.ts - the LEGACY world (published 2026-11-13: no door, the
 * game-only key and gate) laid out for shard origins at a gibson's corner
 * (ONOSENDAI #988), for the tests that check this client still plays a world
 * with no door by the LEGACY rules (lib/games/progress.ts).
 *
 * The world as published that day was built for origins at a gibson's centre,
 * and has not been on any relay since the world with a door replaced it
 * (2026-11-14). Here it is the v1 fixture with every piece moved back to its
 * gibson's centre (worldDeploy.ts cornerShifted), each re-signed, with the same
 * place and tags, by a throwaway game key, in one bag sealed to the same region.
 */

import { finalizeEvent, getPublicKey } from 'nostr-tools/pure'
import { fromPayload, toPayload } from 'sno-core/shards'
import { bagTemplate, HIDDEN_KIND, SHARD_KIND, type BagEntry, type Rumor } from '../../hidden'
import { hexToBytes, type NostrEvent } from '../../events'
import { tutorialGameFor } from '../tutorialGame'
import { bagList, worldKey } from '../world'
import { cornerShifted } from '../worldDeploy'
import type { GameDef } from '../types'
import v1 from './tutorialDungeon.v1.fixture.json'

/** The throwaway key the LEGACY world is signed with here: a test key, never anyone's. */
const LEGACY_SK = hexToBytes('22'.repeat(32))

/** The LEGACY game: the tutorial game for the throwaway key, its world the moved v1 fixture. */
export async function legacyCornerGame(): Promise<GameDef> {
  const pk = getPublicKey(LEGACY_SK)
  const base = tutorialGameFor(pk)
  const { key, lookupId } = worldKey(base)
  const source = v1.events[0] as NostrEvent
  const list = (await bagList(source, key)) ?? []
  const entries = list.map((e) => {
    const item = e as Rumor
    const shard = fromPayload(JSON.parse(item.content), 'legacy')
    if (item.kind !== SHARD_KIND || !shard) throw new Error('the v1 fixture holds only shards')
    return finalizeEvent({ kind: SHARD_KIND, created_at: item.created_at, tags: item.tags, content: JSON.stringify(toPayload(cornerShifted(shard))) }, LEGACY_SK) as unknown as BagEntry
  })
  const bag = finalizeEvent(await bagTemplate(entries, key, lookupId, base.region.height, source.created_at, HIDDEN_KIND), LEGACY_SK) as NostrEvent
  return { ...base, world: { kind: 'fixture', load: async () => [bag] } }
}
