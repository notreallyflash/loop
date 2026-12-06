/** Renders public/favicon.svg to the PNG sizes browsers and iOS expect. */
import { chromium } from '@playwright/test'
import { readFileSync } from 'node:fs'

const svg = readFileSync('public/favicon.svg', 'utf8')
const targets = [
  { file: 'public/apple-touch-icon.png', size: 180 },
  { file: 'public/icon-192.png', size: 192 },
  { file: 'public/icon-512.png', size: 512 },
]

const browser = await chromium.launch()
for (const { file, size } of targets) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  // iOS applies its own rounded mask, so the touch icon uses a square tile.
  const markup = file.includes('apple') ? svg.replace('rx="8"', 'rx="0"') : svg
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${markup}`,
  )
  await page.screenshot({ path: file, omitBackground: true })
  await page.close()
}
await browser.close()
console.log('Rendered', targets.map((t) => t.file).join(', '))
