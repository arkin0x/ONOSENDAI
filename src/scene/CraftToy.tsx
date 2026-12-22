/**
 * CraftToy.tsx - a crafted material floating as a prize (PrizeToys.tsx): the loose piece in the metal it wears in the
 * world, its mirror turning as the toy does.
 */

import { useEffect, useMemo } from 'react'
import { Group } from 'three'
import { onePiece } from '../lib/materials/craft/one'
import { craftMark, craftMaterials, craftMeshes, HAND_LOOK } from '../terrain/craftMaterial'

export function CraftToy({ id }: { id: number }): JSX.Element {
  const wear = useMemo(() => craftMaterials({ look: HAND_LOOK }), [])
  useEffect(() => () => wear.dispose(), [wear])
  const group = useMemo(() => {
    const g = new Group()
    g.name = 'prize-toy-craft'
    // In render axes about its middle, as its card's shape is (materialShape.ts).
    g.scale.set(1, 1, -1)
    for (const m of craftMeshes(onePiece(id)!, wear)) {
      if (craftMark(m)?.far) { m.geometry.dispose(); continue }
      m.position.set(-0.5, -0.5, -0.5)
      m.frustumCulled = false
      m.onBeforeRender = () => wear.turnTo(m)
      g.add(m)
    }
    return g
  }, [id, wear])
  useEffect(() => () => { for (const m of group.children) (m as unknown as { geometry: { dispose: () => void } }).geometry.dispose() }, [group])
  return <primitive object={group} />
}
