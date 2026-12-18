import { chromium } from 'playwright'
import fs from 'node:fs'
const b = await chromium.launch({ channel: 'chrome' }),
  p = await b.newPage(),
  log = [],
  errors = []
p.on('pageerror', (e) => errors.push(e.message))
p.setDefaultTimeout(12000)
try {
  await p.goto('http://127.0.0.1:18765/')
  await p.fill('[name=email]', 'test0@example.org')
  await p.fill('[name=password]', 'test-browser-only')
  await p.press('[name=password]', 'Enter')
  await p.locator('nav').waitFor()
  const pages = await p
    .locator('nav .links button')
    .evaluateAll((els) => els.map((e) => e.title))
  for (let name of pages) {
    await p.evaluate((name) => (location.hash = encodeURIComponent(name)), name)
    await p.waitForTimeout(450)
    for (let [width, height] of [
      [1920, 1080],
      [1440, 900],
      [1366, 768],
      [1024, 768],
      [768, 1024],
      [390, 844],
      [360, 800],
    ]) {
      await p.setViewportSize({ width, height })
      const overflow = await p.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      )
      log.push({ name, width, height, overflow })
      if (overflow)
        await p.screenshot({
          path: '.local/overflow-' + name + '-' + width + '.jpg',
        })
    }
  }
} finally {
  fs.writeFileSync(
    'docs/visual/responsive.json',
    JSON.stringify({ errors, log }, null, 2),
  )
  console.log(
    log.length,
    errors,
    log.filter((x) => x.overflow),
  )
  await b.close()
}
