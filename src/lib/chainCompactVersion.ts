/**
 * chainCompactVersion.ts - the compact form's switch (lib/slimEvent.ts), a
 * module of its own so it stays apart from the chain store's (chainStoreVersion.ts).
 */
/**
 * Whether this build keeps checked actions compact (lib/slimEvent.ts): 1 does,
 * 0 stops it. The deploy's /version.json carries this as `chainCompact`
 * (lib/chainRulesEpoch.ts), and a running build compacts nothing more unless
 * the deploy says 1 (lib/chainStore.ts compactionAllowed), so switching it off
 * is a deploy of this constant set to 0, reaching tabs already open.
 *
 * Shipped 0 (#1033): every build from here reads compact rows and the deploy
 * turns compaction on later, in a one-line change, once the owner has tried it
 * on a preview with his real account (?compact=1 forces it on for one browser,
 * never on the production hosts: lib/chainStore.ts compactionForced). While it
 * is off, compact rows found in a chain are put back whole from the relays
 * (store/useCyberspace.ts dietOnce), so a revert stays safe after a test.
 *
 * NEVER REVERT the compact form's code (#1033): switch it off here instead. A
 * build from before it cannot read a compact row: it would recompute the id,
 * find it wrong, and cut the chain at the first compact action, setting aside
 * every action after it, unsent moves too. Every build from #1033 on reads
 * compact rows whatever this says, from the rows and from the old stores alike
 * (store/useCyberspace.ts trusts a compact action only from this device's own
 * store). Off, nothing new is compacted; what is compact stays readable, and
 * the relays, which hold every compact action whole, give it back whole on any
 * read of the chain.
 */
export const CHAIN_COMPACT: 0 | 1 = 0
