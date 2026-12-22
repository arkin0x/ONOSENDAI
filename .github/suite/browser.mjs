// Starts Chromium and says how wide its generic fonts are. The browser tests skip themselves when there is no
// browser, and the layout tests measure text: both should be known before the tests, not guessed after.
import { createRequire } from 'node:module'

// From the folder it is run in: shots.yml keeps this file outside the app's.
const { chromium } = createRequire(`${process.cwd()}/package.json`)('playwright')

const browser = await chromium.launch()
const page = await browser.newPage()
const widths = await page.evaluate(() => Object.fromEntries(['monospace', 'sans-serif', 'system-ui'].map((f) => {
  const s = document.createElement('span')
  s.style.cssText = `font: 100px ${f}; position: absolute; white-space: pre`
  s.textContent = 'SCAN HEIGHT 13'
  document.body.append(s)
  return [f, Math.round(s.getBoundingClientRect().width)]
})))
console.log(`chromium ${browser.version()}, "SCAN HEIGHT 13" at 100px:`, widths)
await browser.close()
