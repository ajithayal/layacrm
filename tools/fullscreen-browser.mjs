import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { aliases } from './role-aliases.mjs'
const origin = process.env.LAYA_ORIGIN
assert.ok(process.env.QA_PG_PORT && origin.startsWith('http://127.0.0.1:'))
const b = await chromium.launch({ channel: 'chrome' })
const errors = []
async function toggle(page) {
  const enter = page.getByRole('button', {
    name: 'Enter full screen',
    exact: true,
  })
  const exit = page.getByRole('button', {
    name: 'Exit full screen',
    exact: true,
  })
  await enter.click()
  await exit.waitFor()
  assert.ok(
    await page.evaluate(
      () => document.fullscreenElement === document.documentElement,
    ),
  )
  await exit.click()
  await enter.waitFor()
  assert.ok(await page.evaluate(() => !document.fullscreenElement))
  await enter.click()
  await exit.waitFor()
  await page.keyboard.press('Escape')
  await enter.waitFor()
  assert.ok(await page.evaluate(() => !document.fullscreenElement))
}
try {
  for (const alias of [...aliases, 'platform']) {
    const page = await b.newPage()
    page.setDefaultTimeout(12000)
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(origin + '/org/layatech-demo/login')
    if (alias === 'admin') await toggle(page)
    if (alias === 'platform')
      await page
        .getByRole('button', { name: 'Platform administrator login' })
        .click()
    await page
      .locator('[name=email]')
      .fill(alias === 'platform' ? 'superadmin@example.invalid' : alias)
    await page.locator('[name=password]').fill(process.env.TEST_PASS)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await page.locator('main h1,.partnerPortal h2,.pTop').first().waitFor()
    await toggle(page)
    console.log('PASS', alias)
    await page.close()
  }
  assert.deepEqual(errors, [])
} finally {
  await b.close()
}
