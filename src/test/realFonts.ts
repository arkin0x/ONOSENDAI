/**
 * realFonts.ts - the browsers the layout tests start measure text as wide as a real phone does (vite.config.ts
 * setupFiles). .github/suite/fonts.conf names the fonts; a bare Linux server's own monospace is a sixth narrower, and
 * hid cut text. Set before any test starts its browser, which takes it from here. Only Linux reads it.
 */
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

process.env.FONTCONFIG_FILE = resolve(dirname(fileURLToPath(import.meta.url)), '../../.github/suite/fonts.conf')
