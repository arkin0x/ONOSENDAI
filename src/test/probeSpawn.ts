// Scratch branch only: the spawn the probe asks for.
import { nip19 } from 'nostr-tools'
const hex = process.env.PROBE_KEY
if (hex) localStorage.setItem('onosendai:nsec', nip19.nsecEncode(Uint8Array.from(hex.match(/../g)!.map((h) => parseInt(h, 16)))))
