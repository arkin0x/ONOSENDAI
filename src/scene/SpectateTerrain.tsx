/**
 * SpectateTerrain.tsx - the blocks round the avatar you spectate, as of now
 * (owner, 2026-12-11: "clicking on the flair chip should spectate that user,
 * so then everything loads as expected"). For every spectation, from a
 * flare, the avatar modal's SPECTATE or anywhere else.
 *
 * Your own field (TerrainLayer) loads only round your own head, so a
 * spectated avatar far from you stood in empty space. While you spectate,
 * the chunk they stand in and its 26 neighbours are read with TV's reader
 * (lib/tv/terrainReader.ts: anyone's chunks, their region keys worked out
 * from the public coordinate), stacked as of now, meshed off the page and
 * drawn as TV draws a TERRAIN shot (scene/TvTerrain.tsx), less the chunks
 * your own field already draws, which keep yours. A live subscription for
 * layers (kind 33339) in those chunks reads one again as a layer lands.
 * store/useTvTerrain.ts spectateTerrainTick does the work, a few times a
 * second, never per frame; it all stops and is let go when the spectation
 * ends (RETURN) or TV comes on.
 *
 * Reading only: nothing here signs, publishes or keeps anything past the
 * spectation.
 */

import { useEffect } from 'react'
import type { ViewAxes } from '../lib/space'
import { useCyberspace } from '../store/useCyberspace'
import { startSpectateTerrain, spectateTerrainTick, stopSpectateTerrain } from '../store/useTvTerrain'
import { terrainSession } from '../store/useTerrain'
import { TvTerrain } from './TvTerrain'

/** How often the spectated avatar's chunks are worked out again, ms. */
export const SPECTATE_TERRAIN_MS = 500

/** Whether your own field draws the chunk `key` (lib/terrain/coords.ts chunkKey): its blocks are in hand. */
export function ownFieldDraws(key: string): boolean {
  const slot = terrainSession?.world.slotByKey(key)
  return !!slot && !!slot.blocks
}

/** The spectated avatar's chunks, as of now, while you spectate. */
export function SpectateTerrain({ axes }: { axes: ViewAxes }): JSX.Element | null {
  const who = useCyberspace((s) => s.spectate?.pubkey ?? null)
  useEffect(() => {
    if (!who) return
    startSpectateTerrain()
    const tick = (): void => {
      const cs = useCyberspace.getState()
      if (cs.spectate?.pubkey !== who) return
      spectateTerrainTick({ pubkey: who, position: cs.anchor, plane: cs.anchorPlane, now: Math.floor(Date.now() / 1000), ownDraws: ownFieldDraws })
    }
    tick()
    const timer = setInterval(tick, SPECTATE_TERRAIN_MS)
    return () => { clearInterval(timer); stopSpectateTerrain() }
  }, [who])
  return who ? <TvTerrain axes={axes} cutaway={false} /> : null
}
