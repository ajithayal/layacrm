import assert from 'node:assert/strict'
import fs from 'node:fs'
import { chromium } from 'playwright'

const host = 'http://127.0.0.1:18775'
const url = host + '/org/layatech-demo/login'
const out = '.local/people-verification'
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const context = await browser.newContext({
  viewport: { width: 1440, height: 960 },
  extraHTTPHeaders: { 'x-laya': 'web' },
})
const page = await context.newPage()
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
page.setDefaultTimeout(14000)
const bot = (name, root = page) =>
  root.getByRole('button', { name, exact: true }).first()
const header = (name) =>
  page.getByRole('heading', { name, exact: true }).first().waitFor()
const api = (path, options) =>
  page.request.fetch(host + '/api/v1/' + path, options)
const open = (name) => page.goto(url + '#' + encodeURIComponent(name))
const nav = (name) => page.locator('nav button[title="' + name + '"]').click()
const suffix = Date.now().toString().slice(-7)

async function login(alias) {
  await context.clearCookies()
  await page.goto(url)
  await page.locator('[name=email]').fill(alias)
  await page.locator('[name=password]').fill(process.env.TEST_PASS)
  await page.locator('[name=password]').press('Enter')
  await page.locator('main h1, .partnerPortal h2').first().waitFor()
}
async function find(name) {
  await nav('Menu directory')
  await page.getByLabel('Search menus').fill(name)
  await bot(name, page.locator('.menuDirectory')).click()
  await header(name)
}
async function company() {
  return (await api('company')).json()
}
function companyUpdate(config, profile) {
  return api('company', {
    method: 'PUT',
    data: {
      profile,
      business: config.config.business,
      modules: config.config.modules,
      revision: config.history[0].revision,
    },
  })
}

try {
  await login('employee')
  const employee = (await (await api('workspace')).json()).user
  await login('admin')
  const cfg = await company()
  const profile = { ...cfg.config.profile }
  delete profile.brandMode
  assert.equal((await companyUpdate(cfg, profile)).status(), 200)
  await page.reload()
  await page
    .locator('nav .companyBrand img, main header .companyBrand img')
    .first()
    .waitFor()
  const headerBrands = page.locator(
    'nav .companyBrand, main header .companyBrand',
  )
  assert.equal(await headerBrands.count(), 2)
  assert.equal(await headerBrands.locator('.companyBrandName').count(), 0)
  await bot('Branding', page.locator('.company')).click()
  const mode = page.getByLabel('Show in company header')
  assert.equal(await mode.inputValue(), 'logo')
  await mode.selectOption('both')
  await page.getByLabel('Logo position').selectOption('right')
  const preview = page.getByRole('region', { name: 'Live branding preview' })
  assert.equal(
    await preview.evaluate(
      (element) => getComputedStyle(element).flexDirection,
    ),
    'row-reverse',
  )
  await bot('Save settings', page.locator('.company')).click()
  await page.getByText('Settings saved.', { exact: true }).waitFor()
  assert.equal(await headerBrands.locator('.companyBrandName').count(), 2)
  await page.reload()
  await headerBrands.locator('.companyBrandName').first().waitFor()
  assert.equal(await headerBrands.locator('.companyBrandName').count(), 2)
  await bot('Branding', page.locator('.company')).click()
  await mode.selectOption('logo')
  await bot('Save settings', page.locator('.company')).click()
  await page.getByText('Settings saved.', { exact: true }).waitFor()
  await page.locator('nav .companyBrandName').waitFor({ state: 'hidden' })
  await page.screenshot({ path: out + '/default-logo.png' })
  console.log(
    'PASS unset branding defaults to logo only in both admin headers; explicit name persists and can be reset',
  )

  await find('Designation Management')
  const designation = 'Operations specialist ' + suffix
  await page.getByLabel('Designation name').fill(designation)
  await bot('Save designation').click()
  await bot('Edit ' + designation).waitFor()
  await page
    .locator('form')
    .filter({ has: page.getByRole('heading', { name: 'Employee assignment' }) })
    .getByLabel('Employee')
    .selectOption(String(employee.id))
  await page
    .locator('form')
    .filter({ has: page.getByRole('heading', { name: 'Employee assignment' }) })
    .getByLabel('Designation')
    .selectOption({ label: designation })
  await bot('Save assignment').click()
  await page.getByText(designation + ' · 1 assigned', { exact: true }).waitFor()
  await page.reload()
  await page.getByText(designation + ' · 1 assigned', { exact: true }).waitFor()
  await nav('Holiday calendar')
  const publicHoliday = 'QA All-branch ' + suffix
  const hiddenHoliday = 'QA Bengaluru ' + suffix
  async function holiday(name, branch, day) {
    await page.getByLabel('Holiday name').fill(name)
    await page.getByLabel('Date', { exact: true }).fill(day)
    await page.getByLabel('Holiday branch').selectOption(branch)
    await bot('Save holiday').click()
    await bot('Edit ' + name).waitFor()
  }
  await holiday(publicHoliday, '', '2027-01-01')
  await holiday(hiddenHoliday, 'Bengaluru', '2027-01-02')
  await bot('Edit ' + publicHoliday).click()
  await page.getByLabel('Holiday name').fill(publicHoliday + ' revised')
  await bot('Save holiday').click()
  await bot('Edit ' + publicHoliday + ' revised').waitFor()
  await login('employee')
  await nav('Personal settings')
  await page
    .getByText('Designation · ' + designation, { exact: true })
    .waitFor()
  assert.equal((await (await api('workspace')).json()).user.role, employee.role)
  await nav('Holiday calendar')
  await page.getByText(publicHoliday + ' revised', { exact: true }).waitFor()
  assert.equal(await page.getByText(hiddenHoliday, { exact: true }).count(), 0)
  assert.equal(await bot('Save holiday').count(), 0)
  assert.equal((await api('people/designations')).status(), 403)
  assert.equal(
    (
      await api('people/holidays', {
        method: 'PUT',
        data: { revision: 1, holidays: [] },
      })
    ).status(),
    403,
  )
  await page.screenshot({ path: out + '/employee-calendar.png' })
  console.log(
    'PASS designation create and assign without changing role; holiday create/edit, branch visibility and API denials',
  )

  await login('md')
  await find('Project Closure')
  await page.waitForFunction(() => [...document.querySelectorAll('select')].some(select => select.value === 'Project closure'))
  await find('Approval Reports')
  await header('Approval outcomes')
  await login('customer')
  await bot(
    'My Profile',
    page.getByRole('region', { name: 'Portal menus' }),
  ).click()
  await header('My profile')
  await bot(
    'Notifications',
    page.getByRole('region', { name: 'Portal menus' }),
  ).click()
  await header('Scheduled follow-ups')
  assert.equal((await api('people/holidays')).status(), 403)
  await login('vendor')
  await bot(
    'Delivery Schedule',
    page.getByRole('region', { name: 'Portal menus' }),
  ).click()
  await header('Purchase order delivery schedule')
  assert.deepEqual(errors, [])
  console.log(
    'PASS commercial stage links, approval counts, scoped customer profile and vendor schedule',
  )
} catch (error) {
  console.error(page.url(), await page.getByRole('alert').allTextContents())
  await page.screenshot({ path: out + '/failure.png' }).catch(() => {})
  throw error
} finally {
  await browser.close()
}
