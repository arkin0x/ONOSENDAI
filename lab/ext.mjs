// What each package costs to import in a fresh Node, alone.
import { spawnSync } from 'node:child_process'
const names = ['lucide-react', 'three', 'nostr-tools', 'nostr-tools/pure', 'nostr-tools/nip46', 'cyberspace-core', 'sno-core/shards', 'sno-core/seeds', 'react', 'react-dom/server', '@react-three/fiber', '@react-three/drei', 'zustand', 'decimal.js', 'fflate', 'fake-indexeddb/auto', 'playwright', 'esbuild', '@noble/curves/secp256k1.js']
for (const n of names) {
  const times = []
  for (let i = 0; i < 3; i++) { const r = spawnSync('node', ['--input-type=module', '-e', `const t = performance.now(); await import(${JSON.stringify(n)}); console.log((performance.now() - t).toFixed(1))`], { encoding: 'utf8' }); times.push(r.stdout.trim() || r.stderr.split('\n').find((l) => /Error/.test(l))) }
  console.log(n.padEnd(30), times.join('  '))
}
