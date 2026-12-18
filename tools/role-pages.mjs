import { chromium } from 'playwright'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome' })
const base = 'http://127.0.0.1:18769'
const people = JSON.parse(process.env.TEST_ACCOUNTS)
const report = []
try {
  for (const [role, email] of Object.entries(people)) {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    })
    const p = await ctx.newPage()
    const errors = []
    p.setDefaultTimeout(20000)
    p.on('pageerror', (e) => errors.push(e.name))
    p.on('response', (r) => {
      if (r.status() >= 400 && r.status() !== 401)
        errors.push(r.status() + ' ' + new URL(r.url()).pathname)
    })
    const platform = role === 'Platform Super Admin'
    const outside = ['Customer', 'Vendor'].includes(role)
    try {
      await p.goto(base + (platform ? '/' : '/org/cedar/login'))
      if (platform)
        await p
          .getByRole('button', { name: 'Platform administrator login' })
          .click()
      await p.fill('[name=email]', email)
      await p.fill('[name=password]', process.env.TEST_PASS)
      await p.press('[name=password]', 'Enter')
      await p
        .locator(platform ? '.pKPIs' : outside ? '.mHead' : 'nav .links')
        .waitFor()
      await p.evaluate(() => document.fonts.ready)
      const pages = await p
        .locator('nav .links button[title]')
        .evaluateAll((ns) => ns.map((n) => n.title))
      if (role === 'Organization Owner') {
        for (const name of pages) {
          await p.locator('nav .links button[title="' + name + '"]').click()
          await p
            .locator('nav .links button.active[title="' + name + '"]')
            .waitFor()
          await p.waitForTimeout(140)
          if (await p.locator('.error:visible,[role=alert]:visible').count())
            errors.push('alert on ' + name)
          if (
            await p.evaluate(
              () => document.documentElement.scrollWidth > innerWidth + 1,
            )
          )
            errors.push('wide ' + name)
        }
        await p.locator('nav .links button[title=Dashboard]').click()
      }
      if (outside) {
        await p.fill('[name=subject]', 'Demo request')
        await p.locator('form button.primary').click()
        await p.getByText(/Demo request/).waitFor()
      }
      const widths = []
      for (const width of [1440, 390]) {
        await p.setViewportSize({ width, height: 900 })
        await p.waitForTimeout(130)
        const extra = await p.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        )
        if (extra > 1) errors.push('overflow ' + width + ' by ' + extra)
        if (await p.locator('[role=alert]:visible,.error:visible').count())
          errors.push('visible alert')
        widths.push(width)
        if (
          [
            'Customer',
            'Vendor',
            'Sales Manager',
            'Organization Owner',
            'Platform Super Admin',
            'Payroll Administrator',
          ].includes(role)
        )
          await p.screenshot({
            path:
              'docs/visual/demo-' +
              role.toLowerCase().replaceAll(' ', '-') +
              '-' +
              width +
              '.jpg',
            animations: 'disabled',
          })
      }
      report.push({ role, pages, widths, errors })
    } catch (e) {
      errors.push(e.name + ' ' + e.message.slice(0, 85))
      report.push({ role, errors })
    }
    console.log(role, JSON.stringify(errors))
    await ctx.close()
    fs.writeFileSync('docs/role-pages.json', JSON.stringify(report, null, 2))
  }
  assert.equal(report.length, 28)
  assert.ok(report.every((r) => !r.errors.length))
} finally {
  await browser.close()
}
