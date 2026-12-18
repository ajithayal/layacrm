import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome' })
const p = await browser.newPage({ viewport: { width: 1440, height: 940 } })
const base = 'http://127.0.0.1:18766'
const errors = []
p.on('pageerror', (e) => errors.push(e.name))
p.on('response', (r) => {
  if (r.status() >= 400 && r.status() !== 401)
    errors.push([r.status(), new URL(r.url()).pathname])
})
p.setDefaultTimeout(60000)
async function login(email) {
  await p.goto(base + '/org/cedar/login')
  await p.fill('[name=email]', email + '@example.org')
  await p.fill('[name=password]', process.env.TEST_PASS)
  await p.press('[name=password]', 'Enter')
  await p.locator('nav .links').waitFor()
}
const box = p.locator('.workOps')
async function visit(kind, id) {
  await p.locator('nav button[title="' + kind + '"]').click()
  await box.locator('.opsToggle').click()
  await box.locator('select').first().selectOption(String(id))
  await box.locator('.opsSummary').first().waitFor()
}
async function submit(fields, action) {
  const form = box.locator('form')
  if (action) await form.locator('select').first().selectOption(action)
  for (const [k, v] of Object.entries(fields)) {
    const input = form.locator('[name=' + k + ']')
    if (k === 'employee') await input.selectOption(String(v))
    else await input.fill(String(v))
  }
  const request = p.waitForResponse(
    (r) => r.url().includes('/operations/') && r.request().method() === 'POST',
  )
  await form.locator('.primary').click()
  const response = await request
  assert.equal(response.status(), 200)
  await box
    .locator('.opsEntry')
    .filter({ hasText: fields.ref })
    .first()
    .waitFor()
}
async function shot(name) {
  for (const width of [390, 1440]) {
    await p.setViewportSize({ width, height: 900 })
    await p.evaluate(() => document.fonts.ready)
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    )
    await box.scrollIntoViewIfNeeded()
    await p.screenshot({
      path: 'docs/visual/operations-' + name + '-' + width + '.jpg',
      animations: 'disabled',
    })
  }
}
try {
  await login('organization-owner')
  await p.locator('nav button[title="IT assets"]').click()
  const module = p.locator('.assetModule')
  const dialog = p.locator('.assetDialog')
  const fillAsset = async (k, v) =>
    dialog.locator('[name="a.' + k + '"]').fill(String(v))
  const saveAsset = async () => {
    assert.deepEqual(
      await dialog
        .locator('input:invalid, select:invalid')
        .evaluateAll((nodes) => nodes.map((n) => n.name)),
      [],
    )
    console.log('Saving', await dialog.locator('[name="a.mode"]').inputValue())
    await dialog.getByRole('button', { name: 'Save record' }).click()
    await dialog.waitFor({ state: 'hidden', timeout: 12000 })
    await module.locator('.assetMetrics strong').first().waitFor()
    console.log(
      'Counts',
      await module.locator('.assetMetrics strong').allTextContents(),
    )
  }
  const tab = (name) =>
    module.getByRole('button', { name, exact: true }).click()
  for (const mode of ['Balance', 'License']) {
    await p.getByRole('button', { name: 'Add balance / license' }).click()
    await dialog.locator('[name="a.mode"]').selectOption(mode)
    await fillAsset('group', 'Branch')
    await fillAsset('type', mode === 'Balance' ? 'Notebook' : 'Business suite')
    await fillAsset('live', 5)
    await fillAsset('stock', 2)
    if (mode === 'Balance') await fillAsset('faulty', 1)
    await saveAsset()
  }
  await tab('Branch')
  assert.deepEqual(
    await module.locator('.assetMetrics strong').allTextContents(),
    ['7', '5', '2', '1', '7'],
  )
  await tab('Balances')
  await tab('Tag unit')
  const panel = p.locator('.apProfile')
  const action = (name) =>
    panel.getByRole('button', { name, exact: true }).first().click()
  await panel.locator('[name=bucket]').selectOption('faulty')
  const tag = await panel.locator('[name=tag]').inputValue()
  await panel.locator('[name=title]').fill('Notebook')
  await panel.locator('[name=serial]').fill('DEMO-XYZ')
  await panel.locator('[name=issue]').fill('Battery')
  await panel.locator('[name=custodian]').fill('Test User')
  await action('Save asset')
  await panel.locator('.viewHero').waitFor()
  await p.reload()
  await action('Edit asset')
  assert.equal(await panel.locator('[name=serial]').inputValue(), 'DEMO-XYZ')
  assert.equal(await panel.locator('[name=tag]').inputValue(), tag)
  await panel.locator('[name=stage]').selectOption('Assigned')
  await action('Save asset')
  await panel.locator('.viewHero').waitFor()
  await action('IT assets')
  await tab('Branch')
  await p.waitForFunction(
    () => document.querySelectorAll('.assetMetrics strong')[1]?.textContent === '6',
  )
  assert.deepEqual(
    await module.locator('.assetMetrics strong').allTextContents(),
    ['7', '6', '1', '0', '7'],
  )
  await tab('Licenses')
  await module.getByRole('button', { name: 'Business suite' }).waitFor()
  await tab('All groups')
  for (const width of [1440, 390, 360]) {
    await p.setViewportSize({ width, height: 900 })
    for (const name of [
      'Summary',
      'Devices',
      'Balances',
      'Licenses',
      'All records',
    ]) {
      await tab(name)
      await p.evaluate(() => document.fonts.ready)
      assert.ok(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        name + ' ' + width,
      )
      if (name === 'Summary' && width !== 360)
        await p.screenshot({
          path: 'docs/visual/assets-' + width + '.jpg',
          animations: 'disabled',
        })
    }
  }
  await p.setViewportSize({ width: 1440, height: 940 })
  console.log(
    'PASS assets: add balance, licenses, tag unit, edit, aggregate totals and responsive views',
  )
  const w = await (await p.request.get(base + '/api/v1/workspace')).json()
  const staff = w.staff.find((e) => e.email === 'employee@example.org')
  const ids = {}
  for (const [kind, stage] of Object.entries({
    Inventory: 'Available',
    Invoices: 'Draft',
    Payroll: 'Draft',
    Tickets: 'Open',
    Projects: 'In progress',
    'AMC contracts': 'Active',
    'FMS contracts': 'Active',
  })) {
    const r = await p.request.post(base + '/api/v1/records', {
      headers: { 'X-Laya': 'web' },
      data: {
        kind,
        stage,
        title: 'Acceptance ' + kind,
        owner: w.user.id,
        amount: 1200,
      },
    })
    assert.equal(r.status(), 200)
    ids[kind] = (await r.json()).id
  }
  await p.reload()
  await visit('Inventory', ids.Inventory)
  await submit({ site: 'HQ', units: 5, amount: 100, ref: 'Goods receipt' })
  await submit(
    { site: 'HQ', units: 2, destination: 'Pune', ref: 'Move stock' },
    'Transfer',
  )
  await shot('inventory')
  await visit('Invoices', ids.Invoices)
  await submit({ ref: 'Post sales' })
  await submit({ amount: 1200, ref: 'Payment received' })
  await shot('finance')
  await visit('Payroll', ids.Payroll)
  const d = new Date()
  d.setDate(0)
  await submit({
    employee: staff.id,
    month: d.toISOString().slice(0, 7),
    amount: 100,
    regular: 160,
    overtime: 150,
    allowance: 1000,
    deduction: 200,
    ref: 'November payroll',
  })
  await shot('payroll')
  await visit('Tickets', ids.Tickets)
  await submit({ ref: 'Engineer assigned' })
  await submit({ ref: 'Connection restored' })
  await submit({ ref: 'Customer accepted' })
  await submit({ ref: 'Further support' }, 'Reopen')
  await visit('Projects', ids.Projects)
  await submit({ ref: 'Acceptance signed' })
  for (const k of ['AMC contracts', 'FMS contracts']) {
    await visit(k, ids[k])
    await submit({ ref: 'Renewal signed', ends: '2030-12-31' })
  }
  await p.context().clearCookies()
  await login('employee')
  await p.locator('nav button[title="Employee app"]').click()
  await p.getByText('My payslips').waitFor()
  await p.locator('summary').filter({ hasText: 'Net' }).click()
  await p.getByText(/Regular .*hr/).waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'PASS Chrome operations, ticket cycle, handover, contract renewals and employee payslip',
  )
} catch (e) {
  console.error(
    errors,
    e.stack.slice(0, 500),
    await p.locator('[role=alert]').allTextContents(),
  )
  await p.screenshot({ path: '.local/ops-error.jpg' })
  process.exitCode = 1
} finally {
  await browser.close()
}
