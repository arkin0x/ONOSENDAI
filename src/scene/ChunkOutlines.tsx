/**
 * ChunkOutlines.tsx - every chunk outline in the scene, shown or not by
 * Settings > Protocol visualization > Chunk outlines (store/hudSwitches.ts).
 *
 * Owner, item #49 (2026-12-10): "we need a setting to turn off the chunk
 * outlines". Then item #49b the same day, with both switches off on a phone:
 * "I still see develop chunk outlines, which I should not see, and there's a
 * persistent green chunk outline following me wherever I go." So the one
 * switch covers every outline drawn on a chunk's edges:
 *
 * | Outline | Where it is drawn |
 * |---|---|
 * | The faint mint boxes round the chunks in reach | scene/TerrainLayer.tsx Marks |
 * | The brighter mint box on the chunk SURVEY would fill (the green box that follows you) | scene/TerrainLayer.tsx Marks |
 * | The blue outline of every developed plot near you, and the soft blue glow on the walls of the plot you are in | scene/PlotOutline.tsx |
 * | The gold outlines of your saved chunks near you | scene/StarredChunkMarks.tsx |
 *
 * Only the look. Reach (the block cursor still turns red out of it), SURVEY,
 * DEVELOP and taps work the same either way. Still drawn with it off: the
 * chunk a SURVEY or DEVELOP hold is filling, lit while it is held
 * (scene/SurveyGlow.tsx), the beacon of a saved chunk set as a waypoint,
 * the glow wall at the chunk's edge (its own switch, Chunk walls up close,
 * scene/ChunkWall.tsx), and the hX boxes and walls and the compass's chunk
 * cube, which have switches of their own or are not in the world.
 *
 * Each outline sits in one of these groups, whose `visible` is the switch:
 * no frame reads the setting at all. The groups take a name each, so a test
 * or probe can find them.
 */

import { useEffect, useRef, type ReactNode } from 'react'
import type { Group } from 'three'
import { useChunkOutlines } from '../store/hudSwitches'
import { keepOutOfMirror } from './wellMirror'

/** The group the reach boxes and the SURVEY box sit in. */
export const CHUNK_OUTLINES_GROUP = 'terrain-chunk-outlines'

export function ChunkOutlines({ children, name = CHUNK_OUTLINES_GROUP }: { children: ReactNode; name?: string }): JSX.Element {
  const on = useChunkOutlines()
  const group = useRef<Group>(null)
  // A protocol picture: never in a gravity well's reflection (MirrorOut.tsx; owner, 2026-12-26).
  useEffect(() => (group.current ? keepOutOfMirror(group.current) : undefined), [])
  return <group ref={group} name={name} visible={on}>{children}</group>
}
