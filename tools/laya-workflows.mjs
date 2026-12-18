import assert from 'node:assert/strict'
import fs from 'node:fs'
import { chromium } from 'playwright'

const origin = 'http://127.0.0.1:18771'
const loginUrl = origin + '/org/layatech-demo/login'
const folder = '.local/laya-workflows'
fs.mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const context = await browser.newContext({
  viewport: { width: 1440, height: 980 },
  extraHTTPHeaders: { 'x-laya': 'web' },
})
const page = await context.newPage()
const suffix = Date.now().toString().slice(-8)
const errorMessages = []
page.on('pageerror', (error) => errorMessages.push(error.message))
page.setDefaultTimeout(12000)
const button = (name, root = page) =>
  root.getByRole('button', { name, exact: true }).first()
const dialog = page.locator('dialog[open]')
const request = (path, body, method) =>
  page.request.fetch(origin + '/api/v1/' + path, {
    method: method || (body ? 'POST' : 'GET'),
    data: body,
  })
async function workspace() {
  const response = await request('workspace')
  assert.equal(response.status(), 200)
  return response.json()
}
async function login(alias) {
  await context.clearCookies()
  await page.goto(loginUrl)
  await page.locator('[name=email]').fill(alias)
  await page.locator('[name=password]').fill(process.env.TEST_PASS)
  await page.locator('[name=password]').press('Enter')
  await page.locator('main h1, .partnerPortal h2').first().waitFor()
}
async function open(kind) {
  await page.goto(loginUrl + '#' + encodeURIComponent(kind))
  await page.locator('main h1').filter({ hasText: kind }).waitFor()
}
async function search(title) {
  await page.locator('.search input').fill(title)
}
async function findRecord(title) {
  return (await workspace()).records.find((row) => row.title === title)
}
async function record(kind, title, fill = {}) {
  await open(kind)
  await button('Create').click()
  await dialog.locator('[name=title]').fill(title)
  for (const [key, value] of Object.entries(fill))
    await dialog.locator('[name=' + key + ']').fill(value)
  await button('Save record', dialog).click()
  await dialog.waitFor({ state: 'hidden' })
  await search(title)
  await page.getByText(title, { exact: true }).first().waitFor()
}
async function csv(data) {
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'workflow-test.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(data),
  })
  await button('Preview CSV', dialog).click()
}
async function download(name, ext) {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name, exact: true }).click(),
  ])
  assert.ok(file.suggestedFilename().endsWith(ext))
  const path = folder + '/' + file.suggestedFilename()
  await file.saveAs(path)
  return fs.readFileSync(path)
}

try {
  await login('md')
  const original = 'Acceptance task ' + suffix
  const edited = original + ' edited'
  await record('Tasks', original)
  const saved = await findRecord(original)
  assert.ok(saved)
  await page.getByText(original, { exact: true }).first().click()
  await dialog.locator('[name=title]').fill(edited)
  await button('Save record', dialog).click()
  await dialog.waitFor({ state: 'hidden' })
  const changed = await findRecord(edited)
  assert.equal(changed.id, saved.id)
  assert.equal(changed.version, saved.version + 1)
  await search(edited)
  await page.getByText(edited, { exact: true }).first().click()
  await button('Archive record', dialog).click()
  await button('Confirm archive', dialog).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await findRecord(edited), undefined)
  await open('Archive')
  await button(
    'Restore',
    page.locator('.line').filter({ hasText: edited }),
  ).click()
  await page
    .locator('.line')
    .filter({ hasText: edited })
    .waitFor({ state: 'hidden' })
  assert.equal((await findRecord(edited)).id, saved.id)
  console.log('PASS browser create, read, edit, archive, restore')

  await open('Tasks')
  await button('Import CSV').click()
  const title = 'Imported acceptance task ' + suffix
  const second = title + ' second'
  await csv(
    'title,stage,notes\n' +
      title +
      ',Open,"Draft, with comma"\n' +
      second +
      ',Invalid,\n',
  )
  await dialog.getByRole('alert').filter({ hasText: 'CSV row 3' }).waitFor()
  assert.equal(await findRecord(title), undefined)
  await csv(
    'title,stage,notes\n' +
      title +
      ',Open,"Draft, with comma"\n' +
      second +
      ',Open,\n',
  )
  await dialog
    .getByRole('heading', { name: '2 records ready to import' })
    .waitFor()
  assert.equal(await findRecord(title), undefined)
  await button('Confirm import', dialog).click()
  await dialog
    .getByRole('status')
    .filter({ hasText: 'Imported 2 records' })
    .waitFor()
  assert.equal((await findRecord(title)).notes, 'Draft, with comma')
  await button('Close', dialog).click()
  assert.match(
    (await download('Export CSV', '.csv')).toString(),
    new RegExp(title),
  )
  assert.equal(
    (await download('Excel', '.xlsx')).subarray(0, 2).toString(),
    'PK',
  )
  console.log(
    'PASS CSV preview rollback, atomic confirmed import, CSV and XLSX downloads',
  )

  await open('IT assets')
  await button('Import CSV').click()
  const assetTitle = 'Acceptance laptop ' + suffix
  const tag = 'TEST-' + suffix
  const assetCsv =
    'title,stage,group,type,tag,serial\n' +
    assetTitle +
    ',In stock,Demo,Laptop,' +
    tag +
    ',SN-' +
    suffix +
    '\n'
  await csv(assetCsv)
  await dialog
    .getByRole('heading', { name: '1 records ready to import' })
    .waitFor()
  await button('Confirm import', dialog).click()
  await dialog
    .getByRole('status')
    .filter({ hasText: 'Imported 1 records' })
    .waitFor()
  const newAsset = await findRecord(assetTitle)
  assert.equal(newAsset.asset.tag, tag)
  assert.ok(newAsset.assetKey)
  await csv(assetCsv)
  await dialog
    .getByRole('alert')
    .filter({ hasText: /already registered|Duplicate/ })
    .waitFor()
  await button('Close', dialog).click()
  console.log(
    'PASS asset import, generated QR key and tenant duplicate protection',
  )

  await login('procurement')
  const approval = 'Acceptance requisition ' + suffix
  await record('Purchase requests', approval, { amount: '5000' })
  const requisition = await findRecord(approval)
  await open('Approvals')
  const submitRow = page.locator('section .line').filter({ hasText: approval })
  await button('Submit', submitRow).click()
  await page
    .locator('details summary')
    .filter({ hasText: approval + ' · Pending' })
    .waitFor()
  await login('md')
  await button('Follow-ups').click()
  await page
    .getByRole('region', { name: 'Approval notifications' })
    .getByRole('button', { name: approval + ' · Awaiting your decision' })
    .click()
  const detail = page.locator('details').filter({
    has: page.locator('summary').filter({ hasText: approval + ' · Pending' }),
  })
  await detail.locator('summary').click()
  await detail.locator('[name=outcome]').selectOption('Approved')
  await detail
    .locator('[name=reason]')
    .fill('Verified within the acceptance test budget.')
  await button('Record decision', detail).click()
  await page
    .locator('details summary')
    .filter({ hasText: approval + ' · Approved' })
    .waitFor()
  const inbox = await request('reviews').then((response) => response.json())
  assert.equal(
    inbox.rows.find((item) => item.record === requisition.id).status,
    'Approved',
  )
  await login('procurement')
  await button('Follow-ups').click()
  await page
    .getByRole('region', { name: 'Approval notifications' })
    .getByRole('button', { name: approval + ' · Approved' })
    .waitFor()
  await page.screenshot({ path: folder + '/approval-notification.png' })
  console.log(
    'PASS submit, reviewer notification, approve, requester notification and audit decision',
  )

  await login('auditor')
  await open('Tasks')
  assert.equal(await button('Import CSV').count(), 0)
  assert.equal(
    await (
      await request('import/Tasks', { csv: 'title\nForbidden', confirm: true })
    ).status(),
    403,
  )
  assert.equal(await (await request('export/Tasks')).status(), 403)
  assert.equal(
    await (
      await request('records/' + saved.id + '/archive', {
        version: changed.version,
      })
    ).status(),
    403,
  )
  await page.getByText(edited, { exact: true }).first().click()
  assert.equal(await dialog.locator('[name=title]').isDisabled(), true)
  for (const { alias, action } of [
    { alias: 'customer', action: 'Open ticket' },
    { alias: 'vendor', action: 'Submit quotation' },
  ]) {
    await login(alias)
    const subject = 'Acceptance ' + alias + ' submission ' + suffix
    await page.locator('[name=subject]').fill(subject)
    await button(action).click()
    await page.getByText(subject, { exact: false }).first().waitFor()
    const created = await findRecord(subject)
    assert.ok(created, alias)
    assert.equal(
      (
        await request('records/' + created.id + '/archive', {
          version: created.version,
        })
      ).status(),
      403,
    )
    assert.equal(
      (await request('export/' + encodeURIComponent(created.kind))).status(),
      403,
    )
    console.log(
      'PASS',
      alias,
      'portal submission, shared record and restricted API actions',
    )
  }

  await login('assetmanager')
  await page.goto(loginUrl + '#asset/' + newAsset.assetKey)
  await page.locator('.viewHero').waitFor()
  await button('Edit asset').click()
  await page.locator('.apProfile [name=title]').fill(assetTitle + ' verified')
  await button('Save asset').click()
  await page
    .locator('.viewHero')
    .filter({ hasText: assetTitle + ' verified' })
    .waitFor()
  assert.equal(
    (
      await request('records/' + newAsset.id + '/archive', {
        version: newAsset.version + 1,
      })
    ).status(),
    403,
  )
  assert.equal((await request('export/IT%20assets')).status(), 200)
  console.log('PASS asset manager detail, edit, export and denied archive')

  await login('admin')
  await open('Company settings')
  assert.equal(
    (
      await request('import/Tasks', { csv: 'title\nForbidden', confirm: true })
    ).status(),
    403,
  )
  assert.equal((await request('export/Tasks')).status(), 403)
  await open('Employee App Management')
  await page.getByRole('heading', { name: 'Mobile access' }).waitFor()
  console.log(
    'PASS organization administration and restricted business register actions',
  )

  const staffAliases = [
    'ceo',
    'cto',
    'gm',
    'hrmanager',
    'hr',
    'salesmanager',
    'sales',
    'presales',
    'bdm',
    'technicalmanager',
    'projectmanager',
    'servicemanager',
    'support',
    'sysadmin',
    'networkengineer',
    'cloudengineer',
    'developer',
    'financemanager',
    'accountant',
    'inventory',
    'warehouse',
    'employee',
  ]
  for (const alias of staffAliases) {
    await login(alias)
    const identity = await workspace()
    const options = Object.entries(identity.permissions).filter(
      ([kind, actions]) =>
        kind !== 'IT assets' &&
        kind in identity.stages &&
        actions.includes('Create') &&
        actions.includes('Edit'),
    )
    const preferred = options.find(([kind]) => kind === 'Tasks')
    const [kind, permissions] = preferred || options[0]
    const title = 'Acceptance ' + alias + ' ' + suffix
    await record(kind, title)
    await page.getByText(title, { exact: true }).first().click()
    await dialog.locator('[name=title]').fill(title + ' edited')
    await button('Save record', dialog).click()
    await dialog.waitFor({ state: 'hidden' })
    const item = await findRecord(title + ' edited')
    assert.ok(item && item.owner === identity.user.id, alias)
    await search(item.title)
    await page.getByText(item.title, { exact: true }).first().click()
    if (item.actions.includes('Delete')) {
      await button('Archive record', dialog).click()
      await button('Confirm archive', dialog).click()
      await dialog.waitFor({ state: 'hidden' })
      assert.equal(await findRecord(item.title), undefined)
    } else {
      assert.equal(await button('Archive record', dialog).count(), 0)
      await button('Close', dialog).click()
      assert.equal(
        (
          await request('records/' + item.id + '/archive', {
            version: item.version,
          })
        ).status(),
        403,
      )
    }
    if (permissions.includes('Export')) {
      await download('Export CSV', '.csv')
    } else {
      assert.equal(
        await page
          .getByRole('link', { name: 'Export CSV', exact: true })
          .count(),
        0,
      )
      assert.equal(
        (await request('export/' + encodeURIComponent(kind))).status(),
        403,
      )
    }
    console.log('PASS', alias, kind, 'create/edit and scoped delete/export')
  }
  assert.deepEqual(errorMessages, [])
  console.log(
    'PASS auditor read-only UI and denied import, export and archive APIs',
  )
} catch (error) {
  console.error(page.url(), await page.getByRole('alert').allTextContents())
  await page.screenshot({ path: folder + '/failure.png' }).catch(() => {})
  throw error
} finally {
  await browser.close()
}
