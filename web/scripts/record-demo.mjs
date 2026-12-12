// Records the demo video from a running site:
//   node scripts/record-demo.mjs [url] [out-dir]
// Writes a .webm; docs/media holds the mp4 and gif made from it with ffmpeg.

import { chromium } from 'playwright'

const url = process.argv[2] ?? 'https://longpole-traces.vercel.app/'
const out = process.argv[3] ?? 'demo-out'
const pause = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await chromium.launch()
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  recordVideo: { dir: out, size: { width: 1440, height: 900 } },
})
const page = await context.newPage()
await page.goto(url)
await page.waitForLoadState('networkidle')
await pause(2500)

// The findings, biggest saving first: each one replays the trace with its fix.
for (const name of [/failed attempt/, /ran one after another/, /same query ran/]) {
  await page.getByRole('button', { name }).click()
  await pause(2800)
}
await page.keyboard.press('Escape')
await pause(1000)

// Any span: make it faster and watch whether the request does.
await page.getByRole('treeitem', { name: /check warehouse levels/ }).dblclick()
await pause(1200)
for (const label of ['50%', 'Instant']) {
  await page.getByRole('button', { name: label, exact: true }).click()
  await pause(2200)
}
await page.getByRole('treeitem', { name: /carrier rate lookup/ }).dblclick()
await pause(800)
await page.getByRole('button', { name: 'Instant', exact: true }).click()
await pause(2800)

await page.getByRole('tab', { name: 'Services' }).click()
await pause(2000)

// The same checkout after the fixes.
await page.keyboard.press('Escape')
await page.getByLabel('Open an example').selectOption('fast-checkout')
await page.getByRole('tab', { name: /Findings/ }).click()
await pause(3000)

// Live capture: a session and the settings an exporter needs.
await page.getByRole('button', { name: /Live capture/ }).click()
await pause(800)
await page.getByRole('button', { name: /Start a capture session/ }).click()
await page.getByText('Send traces with these settings').waitFor({ timeout: 90000 })
await pause(3000)
await page.getByRole('button', { name: 'End session' }).click()
await pause(1000)

await context.close()
await browser.close()
console.log(`video written to ${out}`)
