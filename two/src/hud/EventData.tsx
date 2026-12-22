/**
 * EventData.tsx: the nostr event behind a modal, at the bottom of it, under
 * the actions (arkinox, 2026-10-20): its id, `d` tag, pubkey and created_at,
 * each copied by a tap with COPIED in its place for a moment, and below them
 * the whole event as JSON in Monaspace Krypton. The field has no COPY
 * (arkinox, 2026-10-20: "we don't have to have a full event copy ... if
 * someone wants to copy, they can manually do it"): its text can still be
 * selected.
 *
 * A key item's secret is never shown or copied (lib/chests: "The secret is
 * shown to nobody"): it opens every chest sealed to the key, and a
 * screenshot or a pasted event would hand that to whoever saw it (review of
 * #399). The field shows the event with the secret hidden, and says that
 * the event shown will not verify. A message's nonfungible.cash claim link
 * is the same kind of thing: its key, after the `#`, claims the NFT, so the
 * key is hidden here too, and the link's id is left to read (lib/nftLink).
 * A Cashu token in someone else's letter is hidden while you are not where
 * the letter is (`withholdToken`; store/onSite.ts).
 *
 * Its kind is named too, and for a thing this device hid the card passes
 * the wire facts (WireData) as children, between these fields and the JSON:
 * the wire record folded into this section (arkinox, 2026-10-20: "kind,
 * coord, relays, published status, and test discovery button could be added
 * to our metadata section ... then we can have these unified").
 */

import { useMemo, type ReactNode } from 'react'
import type { NostrEvent } from 'nostr-tools'
import { formatStamp } from '../lib/time'
import { CHEST_KIND, KEY_KIND, MESSAGE_KIND, OBJECT_KIND, SHARD_KIND } from '../lib/hidden'
import { AUDIO_KIND } from '../lib/audioItem'
import { cashuTokensAsWritten } from '../lib/cashu'
import { hasNftLink, maskNftKeys } from '../lib/nftLink'
import { CopyValue } from './ui/CopyValue'

/** What stands in for a hidden secret. */
export const HIDDEN_SECRET = '(hidden)'

/**
 * The event as shown: a key item's secret, in its tag or (keys forged before
 * 2026-10-09) as the content, hidden, a message's claim-link keys hidden,
 * and hidden audio's file key and nonce hidden (DECK-0007: the key is the
 * file, and a screenshot of the card must not hand it out). `which` says
 * which, when anything was.
 */
export function shownEvent(ev: NostrEvent): { event: NostrEvent; hidden: boolean; which?: 'key' | 'nft' | 'audio' } {
  if (ev.kind === AUDIO_KIND) {
    let masked = false
    const tags = ev.tags.map((t) => {
      if (t[0] !== 'decryption-key' && t[0] !== 'decryption-nonce') return t
      masked = true
      return [t[0], HIDDEN_SECRET, ...t.slice(2)]
    })
    return masked ? { event: { ...ev, tags }, hidden: true, which: 'audio' } : { event: ev, hidden: false }
  }
  if (ev.kind === MESSAGE_KIND && typeof ev.content === 'string') {
    if (!hasNftLink(ev.content) && !ev.tags.some((t) => t.some(hasNftLink))) return { event: ev, hidden: false }
    const mask = (s: string): string => maskNftKeys(s, HIDDEN_SECRET)
    return { event: { ...ev, content: mask(ev.content), tags: ev.tags.map((t) => t.map(mask)) }, hidden: true, which: 'nft' }
  }
  if (ev.kind !== KEY_KIND) return { event: ev, hidden: false }
  let hidden = false
  const tags = ev.tags.map((t) => {
    if (t[0] !== 'secret') return t
    hidden = true
    return [t[0], HIDDEN_SECRET, ...t.slice(2)]
  })
  const legacy = /^[0-9a-f]{64}$/i.test(ev.content.trim())
  if (legacy) hidden = true
  return hidden ? { event: { ...ev, tags, content: legacy ? HIDDEN_SECRET : ev.content }, hidden, which: 'key' } : { event: { ...ev, tags, content: ev.content }, hidden }
}

/**
 * The event as JSON in NIP-01's field order, one tag to a line. A rumor (a
 * hidden message, lib/hidden.ts rumorOf) has no `sig`, and none is shown.
 */
export function eventJson(ev: Omit<NostrEvent, 'sig'> & { sig?: string }): string {
  const s = JSON.stringify
  const tags = ev.tags.length === 0 ? '[]' : `[\n${ev.tags.map((t) => `    ${s(t)}`).join(',\n')}\n  ]`
  const sig = ev.sig ? `,\n  "sig": ${s(ev.sig)}` : ''
  return `{\n  "id": ${s(ev.id)},\n  "pubkey": ${s(ev.pubkey)},\n  "created_at": ${s(ev.created_at)},\n  "kind": ${s(ev.kind)},\n  "tags": ${tags},\n  "content": ${s(ev.content)}${sig}\n}`
}

/**
 * What a kind is to a reader, as the wire record named it (arkinox,
 * 2026-10-10: a key item is an item, never a shard). An object of kind
 * 33331 in a bag is a shard hidden by reference. Null for any other kind.
 */
export function kindName(kind: number): string | null {
  switch (kind) {
    case SHARD_KIND: return 'shard'
    case OBJECT_KIND: return 'shard, by reference'
    case MESSAGE_KIND: return 'message'
    case KEY_KIND: return 'item'
    case CHEST_KIND: return 'chest'
    case AUDIO_KIND: return 'audio'
    default: return null
  }
}

/** The event with every Cashu token in it hidden, wherever it is written; the same event when it holds none. */
export function withoutTokens(ev: NostrEvent): NostrEvent {
  const mask = (s: string): string => cashuTokensAsWritten(s).reduce((out, t) => out.replace(t, HIDDEN_SECRET), s)
  const event = { ...ev, content: mask(ev.content), tags: ev.tags.map((t) => t.map(mask)) }
  return JSON.stringify(event) === JSON.stringify(ev) ? ev : event
}

export function EventData({ event: raw, withholdToken = false, children }: { event: NostrEvent; withholdToken?: boolean; children?: ReactNode }): JSX.Element {
  // Once per event: a card re-renders on every store change, and a shard's event runs to tens of KB.
  const { event, which, tokens } = useMemo(() => {
    const shown = shownEvent(raw)
    const event = withholdToken ? withoutTokens(shown.event) : shown.event
    return { event, which: shown.which, tokens: event !== shown.event }
  }, [raw, withholdToken])
  const json = useMemo(() => eventJson(event), [event])
  const d = event.tags.find((t) => t[0] === 'd')?.[1]
  const name = kindName(event.kind)
  const props: [string, string | undefined, string, string?][] = [
    ['event ID', event.id, 'Tap to copy the event id'],
    ['d tag', d || undefined, 'Tap to copy the d tag'],
    ['pubkey', event.pubkey, 'Tap to copy the pubkey (hex)'],
    ['created_at', String(event.created_at), formatStamp(event.created_at)],
    ['kind', String(event.kind), 'Tap to copy the kind', name ? `${event.kind} (${name})` : undefined],
  ]
  return (
    <section className="eventdata" aria-label="Event data">
      <dl className="eventdata__props">
        {props.map(([label, value, title, shown]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {value === undefined
                ? <span className="eventdata__none">none</span>
                : <CopyValue className="eventdata__value" value={value} title={title} shown={shown} />}
            </dd>
          </div>
        ))}
      </dl>
      {children}
      {which === 'key' && <p className="eventdata__note">The key's secret is hidden here, so the event shown will not verify.</p>}
      {which === 'nft' && <p className="eventdata__note">The NFT link's key is hidden here, so the event shown will not verify.</p>}
      {tokens && <p className="eventdata__note">The token is hidden here, so the event shown will not verify.</p>}
      {which === 'audio' && <p className="eventdata__note">The file's key is hidden here.</p>}
      <div className="eventdata__json">
        <pre>{json}</pre>
      </div>
    </section>
  )
}
