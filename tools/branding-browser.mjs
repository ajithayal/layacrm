import assert from 'node:assert/strict'
import fs from 'node:fs'
import { chromium } from 'playwright'

const host = 'http://127.0.0.1:18774'
const url = host + '/org/layatech-demo/login'
const screenshots = '.local/branding-verification'
fs.mkdirSync(screenshots, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, extraHTTPHeaders: { 'x-laya': 'web' } })
const page = await context.newPage()
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
page.setDefaultTimeout(14000)
const button = (name, root = page) => root.getByRole('button', { name, exact: true }).first()
const nav = (title) => page.locator('nav button[title="' + title + '"]').click()
const api = (path, options) => page.request.fetch(host + '/api/v1/' + path, options)
async function login(alias) {
  await context.clearCookies()
  await page.goto(url)
  await page.locator('[name=email]').fill(alias)
  await page.locator('[name=password]').fill(process.env.TEST_PASS)
  await page.locator('form [name=password]').press('Enter')
  await page.locator('main h1, .partnerPortal h2').first().waitFor()
}
async function menu(name) {
  await nav('Menu directory')
  await page.getByLabel('Search menus').fill(name)
  await button(name, page.locator('.menuDirectory')).click()
  await page.getByRole('heading', { name, exact: true }).first().waitFor()
}

try {
  await login('admin')
  await button('Branding', page.locator('.company .tabs')).click()
  const preview = page.getByRole('region', { name: 'Live branding preview' })
  const mode = page.getByLabel('Show in company header')
  const position = page.getByLabel('Logo position')
  await preview.locator('img').waitFor()
  assert.equal(await preview.innerText(), '')
  assert.equal(await position.isDisabled(), true)
  assert.equal(await page.getByLabel('Brand display name').inputValue(), 'Laya Tech Pvt. Ltd.')
  await mode.selectOption('both')
  for (const [value, direction] of [
    ['left', 'row'], ['right', 'row-reverse'], ['top', 'column'], ['bottom', 'column-reverse'],
  ]) {
    await position.selectOption(value)
    assert.equal(await preview.evaluate((element) => getComputedStyle(element).flexDirection), direction)
    assert.equal(await preview.locator('.companyBrandName').textContent(), 'Laya Tech Pvt. Ltd.')
    await preview.screenshot({ path: screenshots + '/' + value + '.png' })
  }
  await mode.selectOption('name')
  assert.equal(await preview.locator('img').count(), 0)
  await mode.selectOption('logo')
  await button('Save settings', page.locator('.company')).click()
  await page.getByText('Settings saved.', { exact: true }).waitFor()
  await page.reload()
  await button('Branding', page.locator('.company .tabs')).click()
  assert.equal(await mode.inputValue(), 'logo')
  assert.equal(await preview.getAttribute('data-logo-position'), 'bottom')
  await preview.screenshot({ path: screenshots + '/logo-only.png' })
  const brand = await (await api('branding/layatech-demo')).json()
  assert.equal(brand.brandMode, 'logo')
  assert.equal(brand.display, 'Laya Tech Pvt. Ltd.')
  const config = await (await api('company')).json()
  const invalid = await api('company', { method: 'PUT', data: {
    revision: config.history[0].revision,
    profile: { ...config.config.profile, logoPosition: 'diagonal' },
    business: config.config.business,
    modules: config.config.modules,
  } })
  assert.equal(invalid.status(), 422)
  console.log('PASS logo only, name only, four live positions, save, reload, branding API and invalid position rejection')

  await login('procurement')
  const procurement = (await (await api('workspace')).json()).user.id
  assert.equal((await api('reviews/simulate', { method: 'POST', data: { kind: 'Purchase requests', requester: procurement, amount: 1000 } })).status(), 403)
  await login('md')
  assert.equal(await page.locator('nav .companyBrandName').count(), 0)
  assert.equal(await page.getByText('Laya Tech Pvt. Ltd. · Demo', { exact: true }).count(), 0)
  const before = (await (await api('reviews')).json()).rows.length
  await menu('Approval Simulation')
  await page.locator('select[name=requester]').selectOption(String(procurement))
  await page.locator('select[name=kind]').selectOption('Purchase requests')
  await page.locator('input[name=amount]').fill('1000')
  await button('Simulate route').click()
  await page.getByRole('heading', { name: 'Route matched.' }).waitFor()
  assert.equal((await (await api('reviews')).json()).rows.length, before)
  await page.locator('input[name=amount]').fill('2000000000')
  await button('Simulate route').click()
  await page.getByRole('heading', { name: 'No unique matching approval policy.' }).waitFor()
  console.log('PASS actual policy routing, no-match response, read-only simulation and role denial')

  await menu('Branch Overview')
  await page.getByRole('heading', { name: 'Branch activity' }).waitFor()
  await page.getByLabel('Group by').selectOption('department')
  await page.getByRole('heading', { name: 'Department activity' }).waitFor()
  await menu('Awarded Tenders')
  assert.equal(await page.getByLabel('Stage filter').inputValue(), 'Won')
  await menu('Material Issue')
  assert.equal(await button('Stock movements').getAttribute('aria-expanded'), 'true')
  await page.screenshot({ path: screenshots + '/material-issue.png' })
  await login('employee')
  await menu('Personal Settings')
  await page.getByRole('heading', { name: 'My account' }).waitFor()
  await menu('Notifications')
  await page.getByRole('heading', { name: 'Scheduled follow-ups' }).waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  await page.setViewportSize({ width: 1440, height: 960 })
  await login('customer')
  assert.equal(await page.locator('.partnerPortal .companyBrandName').count(), 0)
  assert.equal(await page.locator('.partnerPortal .companyBrand img').count(), 1)
  await context.clearCookies()
  await page.goto(originUrl())
  await page.getByRole('button', { name: /Platform administrator login/ }).first().click()
  await page.locator('[name=email]').fill('superadmin@example.invalid')
  await page.locator('[name=password]').fill(process.env.TEST_PASS)
  await page.locator('[name=password]').press('Enter')
  await button('System health', page.locator('.pRoot aside')).click()
  await page.getByRole('heading', { name: 'System health', exact: true, level: 1 }).waitFor()
  await page.getByText('Connected', { exact: true }).first().waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS role-scoped new menus, platform system health and customer logo-only branding')
} catch (error) {
  console.error(page.url(), await page.getByRole('alert').allTextContents())
  await page.screenshot({ path: screenshots + '/failure.png' }).catch(() => {})
  throw error
} finally {
  await browser.close()
}

function originUrl() { return host + '/' }
