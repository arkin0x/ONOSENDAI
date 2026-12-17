/**
 * useNebulaFar.ts - the terrain K the nebulas are drawn from past the volume
 * round you (owner, 2026-12-16: "they seem to disappear far too quickly when
 * I'm traveling away from them. I need to be basically in the same chunk to
 * see them. I'd like to see them from a greater distance").
 *
 * The volume round you (useTerrainVolume) reaches VOLUME_RADIUS cells. Past
 * it the cloud is drawn from coarser samples of the same world: far level m
 * is a ball of VOLUME_RADIUS cells at 2^m times the step, centred on the
 * cell of that coarser grid your cursor is in. Each of its cells is one real
 * cell of the world, the K of its own coordinate (as a cell at a coarser zoom
 * is), standing for the 2^m cells either side of it. NEBULA_FAR_LEVELS
 * levels reach 2^4 = 16 times as far as the volume, at any zoom.
 *
 * What it costs: a ball of about 3,050 cells a level (layoutVolume `ball`),
 * asked for behind every other terrain run (readVolume `background`) and
 * only once the volume round you is whole, so it never holds back the dots.
 * A level is laid out again only when your cursor crosses one of its cells,
 * 2^m cells of the volume's; below the block size (terrainCache BLOCK_SIZE)
 * its cells share blocks, so at 2^0 the first two levels cost a few hundred
 * samples between them.
 *
 * Nothing here reads or changes K, a proof, a move or the chain: it is drawing.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import type { Plane } from 'cyberspace-core'
import { alignTo, MAX_SCALE_EXP, type Position, type ViewAxes } from '../lib/space'
import { onTerrainData } from '../lib/terrainCache'
import { UNKNOWN } from '../lib/terrainUnknown'
import { layoutVolume, readVolume, VOLUME_RADIUS, type TerrainVolume, type VolumeLayout } from './useTerrainVolume'

/** How many coarser levels past the volume: the cloud reaches 2^this times the volume's radius. */
export const NEBULA_FAR_LEVELS = 4

/** A far level's K: a ball of VOLUME_RADIUS cells at scaleExp (the volume's plus `level`), round `centre`. */
export interface FarVolume extends TerrainVolume {
  level: number
}

/** Rebuilds are throttled to this: the far cloud is never in a hurry. */
const FAR_FLUSH_MS = 300

/** The far levels a zoom can have: 1 to NEBULA_FAR_LEVELS, none past the coarsest zoom. */
export function farLevels(scaleExp: number): number[] {
  const out: number[] = []
  for (let m = 1; m <= NEBULA_FAR_LEVELS && scaleExp + m <= MAX_SCALE_EXP; m++) out.push(m)
  return out
}

/** The middle of a far level at `scaleExp`: the cell of that grid holding `centre`. */
export function farCentre(centre: Position, scaleExp: number): Position {
  return { x: alignTo(centre.x, scaleExp), y: alignTo(centre.y, scaleExp), z: alignTo(centre.z, scaleExp) }
}

const AXIS_MAX = (1n << 85n) - 1n

/** Every cell known, or the volume reaches past the world's edge, where some never will be (terrain.worker.ts). */
function whole(volume: TerrainVolume): boolean {
  const reach = BigInt(volume.radius) << BigInt(volume.scaleExp)
  const { x, y, z } = volume.centre
  for (const v of [x, y, z]) if (v - reach < 0n || v + reach > AXIS_MAX) return true
  const values = volume.values
  for (let i = 0; i < values.length; i++) if (values[i] === UNKNOWN) return false
  return true
}

/**
 * The far levels round `inner` (the volume round you), each a new object
 * only when something in it became known. While the volume round you is
 * still loading (a step, a turn, a zoom), nothing is asked for and the levels
 * last read stay as they were, so a walk never blinks the far cloud; a zoom
 * or a turn drops them at once, since they no longer fit the view.
 */
export function useNebulaFar(inner: TerrainVolume, plane: Plane, suspend: boolean): readonly FarVolume[] {
  const [version, setVersion] = useState(0)
  useEffect(() => {
    if (suspend) return
    let handle: number | null = null
    const unsubscribe = onTerrainData(() => {
      if (handle !== null) return
      handle = window.setTimeout(() => { handle = null; setVersion((v) => v + 1) }, FAR_FLUSH_MS)
    })
    return () => {
      unsubscribe()
      if (handle !== null) clearTimeout(handle)
    }
  }, [suspend])

  // inner.centre and inner.scaleExp change only with its values.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ready = useMemo(() => !suspend && whole(inner), [inner.values, suspend])

  const levels = suspend ? [] : farLevels(inner.scaleExp)
  const centres = levels.map((m) => farCentre(inner.centre, inner.scaleExp + m))
  const key = `${inner.scaleExp},${plane},${centres.map((c) => `${c.x.toString(16)},${c.y.toString(16)},${c.z.toString(16)}`).join('|')}`
  const layouts = useMemo<{ level: number; centre: Position; layout: VolumeLayout }[]>(
    () => levels.map((level, i) => ({ level, centre: centres[i], layout: layoutVolume(centres[i], inner.axes, inner.scaleExp + level, plane, true) })),
    // The key carries the zoom, the plane and every level's middle; levels and centres only go along with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, inner.axes, suspend],
  )

  const last = useRef<readonly FarVolume[]>([])
  return useMemo(() => {
    const fits = (v: FarVolume): boolean => v.scaleExp - v.level === inner.scaleExp && v.axes === inner.axes
    if (suspend) {
      last.current = []
      return last.current
    }
    if (!ready) {
      if (!last.current.every(fits)) last.current = last.current.filter(fits)
      return last.current
    }
    let changed = layouts.length !== last.current.length
    const out = layouts.map(({ level, centre, layout }, i) => {
      const values = readVolume(layout, true)
      const was = last.current[i]
      if (was && was.level === level && was.values === values && was.centre === centre) return was
      changed = true
      return { values, radius: VOLUME_RADIUS, centre, axes: inner.axes as ViewAxes, scaleExp: inner.scaleExp + level, level }
    })
    if (changed) last.current = out
    return last.current
    // inner.scaleExp and inner.axes go along with the layouts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layouts, version, ready, suspend])
}
