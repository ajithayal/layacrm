import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const origin = process.env.LAYA_ORIGIN || 'http://127.0.0.1:18777'
const url = origin + '/org/layatech-demo/login'
const browser = await chromium.launch({ channel: 'chrome' })
const suffix = Date.now().toString().slice(-7)
const alerts = []
const pages = []
const button = (page, name) =>
  page.getByRole('button', { name, exact: true }).first()
const req = (page, path, options) =>
  page.request.fetch(origin + '/api/v1/' + path, options)
async function login(alias, pageRoute = '') {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 950 },
    extraHTTPHeaders: { 'x-laya': 'web' },
  })
  const page = await context.newPage()
  pages.push(page)
  page.on('pageerror', (error) => alerts.push(error.message))
  await page.goto(url)
  await page.locator('[name=email]').fill(alias)
  await page.locator('[name=password]').fill(process.env.TEST_PASS)
  await page.locator('[name=password]').press('Enter')
  await page.locator('main h1').first().waitFor()
  if (pageRoute) await page.goto(url + '#' + encodeURIComponent(pageRoute))
  return page
}
async function allocationState(page) {
  const result = await req(page, 'mobile/manage/leave')
  assert.equal(result.status(), 200)
  return result.json()
}

try {
  const employee = await login('employee')
  const me = (await (await req(employee, 'workspace')).json()).user
  const admin = await login('admin', 'Holiday calendar')
  const holiday = 'QA holiday ' + suffix
  await admin.getByLabel('Holiday name').fill(holiday)
  await admin.getByLabel('Date', { exact: true }).fill('2027-01-05')
  await button(admin, 'Save holiday').click()
  await button(admin, 'Edit ' + holiday).waitFor()
  await admin.goto(url + '#Employee%20App%20Management')
  const panel = admin.locator('#ess-allocations')
  const title = 'QA casual leave ' + suffix
  await panel.locator('[name=employee]').selectOption(String(me.id))
  await panel.getByLabel('Leave type name').fill(title)
  await panel.getByLabel('Allocation start').fill('2027-01-01')
  await panel.getByLabel('Allocation end').fill('2027-12-31')
  await panel.getByLabel('Allocated days').fill('2')
  await button(panel, 'Save leave allocation').click()
  await panel.getByText('Leave allocation saved.').waitFor()
  await employee.reload()
  const form = employee.locator('#ess-leave form')
  const all = await req(employee, 'mobile/leave').then((response) =>
    response.json(),
  )
  const allocation = all.allocations.find((item) => item.name === title)
  assert.ok(all.allocations.every((item) => item.employee === me.id))
  await form.locator('[name=allocation]').selectOption(allocation.id)
  await form.getByLabel('First leave date').fill('2027-01-04')
  await form.getByLabel('Last leave date').fill('2027-01-06')
  await form.getByLabel('Half-day date (optional)').fill('2027-01-06')
  await form
    .getByLabel('Leave reason')
    .fill('QA holiday and half-day check ' + suffix)
  await button(form, 'Submit leave application').click()
  await employee.getByText('Leave application submitted.').waitFor()
  const result = await req(employee, 'mobile/leave').then((response) =>
    response.json(),
  )
  const state = result.allocations.find((item) => item.id === allocation.id)
  assert.equal(state.pending, 3) // Two working dates with a half day on the last date.
  assert.equal(state.available, 1)
  const submit = (first, last) =>
    req(employee, 'mobile/leave', {
      method: 'POST',
      data: {
        allocation: allocation.id,
        first,
        last,
        reason: 'QA leave limit',
      },
    })
  assert.equal((await submit('2027-01-06', '2027-01-06')).status(), 409)
  assert.equal((await submit('2027-01-07', '2027-01-07')).status(), 422)
  assert.equal((await req(employee, 'mobile/manage/leave')).status(), 403)
  const managed = await allocationState(admin)
  const unsafe = await req(admin, 'mobile/manage/leave', {
    method: 'PUT',
    data: {
      revision: managed.revision,
      allocations: managed.allocations.map((item) =>
        item.id === allocation.id ? { ...item, half_days: 0 } : item,
      ),
    },
  })
  assert.equal(unsafe.status(), 409)
  await admin.reload()
  const request = admin
    .locator('#ess-reports .mRow')
    .filter({ hasText: 'QA holiday and half-day check ' + suffix })
  await request.getByRole('button', { name: 'Approve', exact: true }).click()
  await request.getByText(/Approved/).waitFor()
  await employee.reload()
  await employee
    .locator('#ess-leave .line')
    .filter({ hasText: title })
    .getByText(/Approved/)
    .waitFor()
  const approved = await req(employee, 'mobile/leave').then((response) =>
    response.json(),
  )
  assert.equal(
    approved.allocations.find((item) => item.id === allocation.id).used,
    3,
  )
  assert.deepEqual(alerts, [])
  console.log(
    'PASS HR allocation, employee balance, branch holiday exclusion, half day, overlap, insufficient balance, approval and role isolation',
  )
} catch (error) {
  for (const page of pages)
    console.error(page.url(), await page.getByRole('alert').allTextContents())
  throw error
} finally {
  await browser.close()
}
