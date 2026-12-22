/**
 * materialsOn.ts: a test file that imports this first runs with the materials on, as a preview opened with `?materials=1`
 * does (lib/materials/released.ts). It is settled as the app's modules load, so it must be the first import.
 */
const g = globalThis as { name?: unknown; location?: unknown }
g.location ??= { hostname: 'localhost', search: '' }
if (typeof document === 'undefined') g.name = 'materials'
else localStorage.setItem('onosendai:materials-grant', '1')

export {}
