/**
 * browserFont.test.ts - the browser tests draw text as wide as people's phones and computers do.
 *
 * The app's font is the device's own monospace (styles.css --mono): 0.6 em a letter on Android, iPhone and Mac, 0.55 on
 * Windows. For months the layout tests ran on a Linux font of 0.5 em, and passed over text that was cut on every real
 * phone (2026-12-21). src/test/realFonts.ts now gives them .github/suite/fonts.conf; this fails where that did not take, for
 * example on a machine without Liberation Mono.
 */

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { expect, it } from 'vitest'

const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()

it.skipIf(!HAVE_CHROMIUM)('--mono is 0.6 em a letter in the browser the layout tests start', async () => {
  const css = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
  const mono = /--mono: ([^;]+);/.exec(css)![1]
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.setContent(`<span style='font: 100px ${mono}; position: absolute; white-space: pre'>SCAN HEIGHT 13</span>`)
    const em = await page.evaluate(() => document.querySelector('span')!.getBoundingClientRect().width / 14 / 100)
    expect(em, 'install the fonts-liberation package').toBeGreaterThan(0.595)
    expect(em).toBeLessThan(0.61)
  } finally {
    await browser.close()
  }
}, 30_000)
