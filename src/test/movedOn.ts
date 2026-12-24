/**
 * movedOn.ts - your chain moved on from where it stands, as when another device of yours made the next move: that move
 * is in hand and a relay has it, which is what proves a paid job's own head gone (lib/paidHead.ts).
 */
import { hopTemplate, positionHex } from '../lib/events'
import type { useCyberspace as Store } from '../store/useCyberspace'

/** The head it moved on from. */
export async function movedOn(store: typeof Store): Promise<string> {
  const { events, genesisId, prevEventId, position, headPlane, signEvent } = store.getState()
  const next = await signEvent(hopTemplate({
    createdAt: events[events.length - 1].created_at + 1, genesisId: genesisId!, previousId: prevEventId!, prevCoordHex: positionHex(position, headPlane),
    to: { ...position, y: position.y ^ 1n }, plane: headPlane, proofHash: '0'.repeat(64), mn: '0'.repeat(16), mp: '00',
  }))
  const now = store.getState()
  store.setState({ events: [...now.events, next], prevEventId: next.id, published: { ...now.published, [next.id]: 'ok' } })
  return prevEventId!
}
