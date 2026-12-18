import assert from 'node:assert/strict'
import fs from 'node:fs'
import { chromium } from 'playwright'

const origin = 'http://127.0.0.1:18773'
const url = origin + '/org/layatech-demo/login'
const browser = await chromium.launch({ channel: 'chrome' })
const evidence = '.local/menu-verification'
fs.mkdirSync(evidence, { recursive: true })
const context = await browser.newContext({
  viewport: { width: 1440, height: 980 },
  extraHTTPHeaders: { 'x-laya': 'web' },
})
const page = await context.newPage()
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
page.setDefaultTimeout(15000)
const button = (name, within = page) =>
  within.getByRole('button', { name, exact: true }).first()
const visit = (name) => page.locator('nav button[title="' + name + '"]').click()
const heading = (name) =>
  page.getByRole('heading', { name, exact: true }).first().waitFor()
const call = (path, options) =>
  page.request.fetch(origin + '/api/v1/' + path, options)

async function login(alias) {
  await context.clearCookies()
  await page.goto(url)
  await page.locator('[name=email]').fill(alias)
  await page.locator('[name=password]').fill(process.env.TEST_PASS)
  await page.locator('[name=password]').press('Enter')
  await page.locator('main h1, .partnerPortal h2').first().waitFor()
}
async function find(label) {
  await visit('Menu directory')
  await page.getByLabel('Search menus').fill(label)
  const target = button(label, page.locator('.menuDirectory'))
  await target.waitFor()
  return target
}
async function width(name) {
  for (const viewport of [1440, 820, 390]) {
    await page.setViewportSize({ width: viewport, height: 950 })
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      name,
    )
    await page.screenshot({
      path: evidence + '/' + name + '-' + viewport + '.png',
    })
  }
  await page.setViewportSize({ width: 1440, height: 980 })
}

try {
  await login('md')
  await visit('Menu directory')
  await heading('Menu directory')
  await width('directory')
  assert.equal(await button('OpenAI Configuration').count(), 0)
  const lost = await find('Lost Opportunities')
  await lost.click()
  await heading('Lost Opportunities')
  assert.equal(await page.getByLabel('Stage filter').inputValue(), 'Lost')
  await page.reload()
  await heading('Lost Opportunities')
  assert.equal(await page.getByLabel('Stage filter').inputValue(), 'Lost')
  await visit('Opportunities')
  assert.equal(await page.getByLabel('Stage filter').inputValue(), '')
  await (await find('Project Timeline')).click()
  await heading('Project Timeline')
  await page.locator('.schedule').waitFor()
  await (await find('Software License Management')).click()
  await heading('Software License Management')
  assert.equal(await button('Licenses').getAttribute('aria-pressed'), 'true')
  await (await find('QR & Barcode Generation')).click()
  await page.locator('.centerPage').waitFor()
  await visit('Reports')
  await heading('Reports')
  await page.getByLabel('Register').selectOption('Leads')
  assert.equal(await page.locator('.menuReportLinks a').count(), 2)
  await width('reports')
  console.log(
    'PASS directory search, shared deep links, stage/calendar/license views, stickers and scoped reports',
  )

  await visit('Menu management')
  const panel = page.locator('form.menuDirectory')
  await button('Add shortcut', panel).click()
  const first = panel.getByRole('region', { name: 'New shortcut' })
  await first
    .getByLabel('Label', { exact: true })
    .fill('Sales register shortcut')
  const rule = panel.getByRole('region', { name: 'Sales register shortcut' })
  await rule.getByLabel('Group', { exact: true }).fill('Sales quick links')
  await rule.getByLabel('Destination').selectOption('Leads')
  await rule.getByLabel('Department').selectOption('Sales')
  await button('Save shortcuts', panel).click()
  await panel.getByRole('status').getByText('Menu shortcuts saved.').waitFor()
  const before = await (await call('menu/shortcuts')).json()
  assert.equal(before.shortcuts[0].target, 'Leads')
  const stale = await call('menu/shortcuts', {
    method: 'PUT',
    data: { revision: before.revision - 1, shortcuts: [] },
  })
  assert.equal(stale.status(), 409)
  await rule.getByLabel('Label', { exact: true }).fill('Sales leads')
  await button('Add shortcut', panel).click()
  const second = panel.getByRole('region', { name: 'New shortcut' })
  await second
    .getByLabel('Label', { exact: true })
    .fill('Sales purchases restricted')
  const restricted = panel.getByRole('region', {
    name: 'Sales purchases restricted',
  })
  await restricted
    .getByLabel('Group', { exact: true })
    .fill('Sales quick links')
  await restricted
    .getByLabel('Destination')
    .selectOption('Purchase orders')
  await restricted
    .getByLabel('Department')
    .selectOption('Sales')
  await button('Move up', restricted).click()
  await button('Save shortcuts', panel).click()
  await panel.getByRole('status').getByText('Menu shortcuts saved.').waitFor()
  assert.equal(
    (await (await call('menu/shortcuts')).json()).shortcuts[0].target,
    'Purchase orders',
  )
  await login('sales')
  await button('Sales leads', page.locator('nav')).click()
  await heading('Leads')
  assert.equal(
    await button('Sales purchases restricted', page.locator('nav')).count(),
    0,
  )
  assert.equal((await call('menu/shortcuts')).status(), 403)
  await page.goto(url + '#menu/a02-03')
  await heading('Sales Executive dashboard')
  await login('employee')
  assert.equal(await button('Sales leads', page.locator('nav')).count(), 0)
  await login('admin')
  await (await find('Company Branding')).click()
  await heading('Company Branding')
  await page
    .locator('.company')
    .getByRole('heading', { name: 'Branding', exact: true })
    .waitFor()
  console.log(
    'PASS tenant menu create/rename/order, audience, stale update, unauthorized link and company tab',
  )

  await login('customer')
  await button(
    'Support Tickets',
    page.getByRole('region', { name: 'Portal menus' }),
  ).click()
  await heading('Tickets')
  assert.equal((await call('menu/shortcuts')).status(), 403)
  await login('vendor')
  await button(
    'Submit Quotations',
    page.getByRole('region', { name: 'Portal menus' }),
  ).click()
  assert.equal(
    await page
      .locator('[name=subject]')
      .evaluate((node) => node === document.activeElement),
    true,
  )
  await context.clearCookies()
  await page.goto(origin)
  await page
    .getByRole('button', { name: /Platform administrator login/ })
    .first()
    .click()
  await page.locator('[name=email]').fill('superadmin@example.invalid')
  await page.locator('[name=password]').fill(process.env.TEST_PASS)
  await page.locator('[name=password]').press('Enter')
  await button('Menu directory', page.locator('.pRoot aside')).click()
  await page.getByLabel('Search menus').fill('Email & SMTP')
  await button('Email & SMTP', page.locator('.menuDirectory')).click()
  await heading('Email Manager')
  assert.deepEqual(errors, [])
  console.log('PASS partner portal menus and platform Email & SMTP route')
} catch (error) {
  console.error(page.url(), await page.getByRole('alert').allTextContents())
  await page.screenshot({ path: evidence + '/failure.png' }).catch(() => {})
  throw error
} finally {
  await browser.close()
}
