/** blueprintsUnseen.ts - whether the identity on screen holds a blueprint not looked at yet: the dot on the bag's BLUEPRINTS. */

import { isNewBlueprint } from '../lib/itemsSeen'
import { useBlueprints } from './useBlueprints'
import { useItemsSeen } from './useItemsSeen'

export function useBlueprintsUnseen(): boolean {
  const cards = useBlueprints((s) => s.cards), owner = useBlueprints((s) => s.owner)
  const seen = useItemsSeen((s) => (s.ready && !!owner && s.owner === owner ? s.seen : null))
  return !!seen && cards.some((c) => !c.archived && isNewBlueprint(seen, c))
}
