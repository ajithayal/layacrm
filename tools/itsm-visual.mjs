import { chromium } from 'playwright'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const phase = process.argv[2]
assert(['before', 'after'].includes(phase))
const folder = '.local/ui-' + phase
fs.mkdirSync(folder, { recursive: true })
const base = process.env.LAYA_ORIGIN || 'http://127.0.0.1:18803'
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
const url = base + '/org/layatech-demo/login'
const b = await chromium.launch({ channel: 'chrome' })
const errors = []
try {
  for (const [role, targets] of Object.entries({
    employee: [
      ['assets', 'menu/ess-assets-overview', '.employeeDesk article'],
      ['support', 'menu/ess-support-support-dashboard', '.ticketBoard article'],
    ],
    md: [['inventory', 'IT%20assets', '.assetModule']],
    admin: [['queue', 'Support%20queue', '.ticketBoard article']],
    support: [['technician', 'Support%20queue', '.ticketBoard article']],
  })) {
    const p = await b.newPage({ viewport: { width: 1440, height: 900 } })
    p.setDefaultTimeout(7000)
    p.on('pageerror', (e) => errors.push(e.message))
    await p.goto(url)
    await p.locator('[name=email]').fill(role)
    await p.locator('[name=password]').fill(process.env.TEST_PASS)
    await p.getByRole('button', { name: 'Sign in', exact: true }).click()
    await p.locator('main h1').first().waitFor()
    for (const [name, hash, selector] of targets) {
      await p.goto(url + '#' + hash)
      await p.locator(selector).first().waitFor()
      if (name === 'technician')
        await p.locator('.conversation summary').first().click()
      for (const width of [1440, 1024, 768, 390, 360]) {
        await p.setViewportSize({ width, height: 900 })
        await p.evaluate(() => document.fonts.ready)
        await p.screenshot({
          path: folder + '/' + name + '-' + width + '.png',
          fullPage: true,
          animations: 'disabled',
        })
        const excess = await p.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        )
        if (excess > 0) errors.push(name + ' ' + width + ' overflow ' + excess)
      }
      console.log(name, 'captured')
    }
    await p.close()
  }
  console.log(errors)
  if (phase === 'after') assert.deepEqual(errors, [])
} finally {
  await b.close()
}
