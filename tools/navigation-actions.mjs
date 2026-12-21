// Disposable QA stack only. Never sends a physical print job.
import { chromium } from 'playwright'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const origin = 'http://127.0.0.1:18811'
const url = origin + '/org/layatech-demo/login'
const password = process.env.LAYA_DEMO_PASSWORD
assert(password)
const dir = '.local/nav-evidence'
fs.mkdirSync(dir, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const p = await browser.newPage({
  extraHTTPHeaders: { 'x-laya': 'web' },
  viewport: { width: 1440, height: 1000 },
})
await p.context().addInitScript(() => {
  window.print = () => {
    window.top.__printChecks = (window.top.__printChecks || 0) + 1
  }
})
const exceptions = []
p.on('pageerror', (err) => exceptions.push(err.message))
p.setDefaultTimeout(10500)
const shot = async (k) => p.screenshot({ path: dir + '/action-' + k + '.png' })
const btn = (name) => p.getByRole('button', { name, exact: true })
const field = (k) => p.locator('.apProfile [name="' + k + '"]')
const get = async (path, page = p) =>
  (await page.request.get(origin + '/api/v1/' + path)).json()
const go = async (h) => {
  await p.goto(url + '#it/' + h)
  await p.waitForFunction((key) => location.hash === '#it/' + key, h)
}
const login = async (page, alias) => {
  await page.goto(url)
  await page.locator('[name=email]').fill(alias)
  await page.locator('[name=password]').fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.locator('.mainLinks').waitFor()
}
const now = Date.now().toString().slice(-9)
try {
  await login(p, 'assetmanager')
  const data = await get('workspace')
  assert(data.assetWorkspace.issue && data.user.role === 'Asset Manager')
  const target = data.records.find((r) => r.asset?.tag === 'QA-STOCK')
  const peer = data.records.find((r) => r.asset?.tag === 'QA-ITSM-01')
  assert(target && peer)
  const post = async (r, body, expected = 200, page = p) => {
    const res = await page.request.post(
      origin + '/api/v1/assets/' + r.id + '/work',
      { data: body },
    )
    assert.equal(
      res.status(),
      expected,
      body.kind + ' ' + res.status() + ' ' + (await res.text()).slice(0, 85),
    )
  }
  if (!process.env.UI_ONLY) {
    const employee = await browser.newPage({
      extraHTTPHeaders: { 'x-laya': 'web' },
    })
    await login(employee, 'employee')
    const work = {
      kind: 'audit',
      description: 'QA inspection',
      state: 'Verified',
      version: 0,
    }
    await post(target, work, 403, employee)
    await employee.goto(url + '#it/inventory/all-assets')
    await employee.waitForFunction(
      () => !location.hash.includes('it/inventory'),
    )
    assert.equal(await employee.locator('.assetSheet').count(), 0)
    const personal = await get('workspace', employee)
    assert(!personal.assetWorkspace)
    const mine = await get('mobile/assets', employee)
    assert(mine.some((r) => r.id === peer.id))
    assert(!mine.some((r) => r.id === target.id))
    assert(
      mine.every((r) => !r.notes && !r.profile && !r.asset_profile && !r.work),
    )
    await employee.goto(url + '#menu/ess-assets-my-assigned-assets')
    await employee
      .locator('.employeeDesk table')
      .getByText('QA-ITSM-01', { exact: true })
      .waitFor()
    assert.equal(
      await employee.locator('.employeeDesk').getByText('QA-STOCK').count(),
      0,
    )
    console.log('PASS scoped personal assets')
    await employee.close()
    console.log('PASS employee forbidden asset operation and direct route')
    const rows = target.work || []
    for (const [kind, states] of Object.entries(data.assetWorkspace.work)) {
      const version = rows.find((w) => w.kind === kind)?.version || 0
      const payload = {
        kind,
        state: states[0],
        version,
        description: 'Demo evidence ' + now,
      }
      if (['dependency', 'link'].includes(kind)) payload.peer = peer.id
      if (kind === 'floor') Object.assign(payload, { x: 25, y: 40 })
      if (kind === 'ip') payload.address = '192.0.2.10/24'
      if (kind === 'backup') payload.snapshot = 'sanitized QA revision ' + now
      if (kind === 'rack') payload.unit = 7
      if (
        kind === 'reservation' &&
        rows.find((w) => w.kind === kind)?.state === 'Reserved'
      )
        payload.state = 'Released'
      await post(target, payload)
      await post(target, payload, 409)
      if (kind === 'reservation' && payload.state === 'Reserved')
        await post(target, {
          ...payload,
          state: 'Released',
          version: version + 1,
        })
      console.log('PASS persisted', kind, 'and rejected stale revision')
    }
    const result = (await get('workspace')).records.find(
      (r) => r.id === target.id,
    )
    for (const kind of Object.keys(data.assetWorkspace.work))
      assert(
        result.work.some((w) => w.kind === kind && w.description.endsWith(now)),
      )
    const saved = result.work.find((w) => w.kind === 'backup')
    assert(!saved.snapshot && !saved.sealed)
    assert.equal(
      (await get('assets/' + target.id + '/backups/' + saved.id)).snapshot,
      'sanitized QA revision ' + now,
    )
    console.log('PASS workspace readback, backup round trip')
    await p.reload()
    await p.locator('.mainLinks').waitFor()
    await go('floor/device-placement')
    await p.locator('.workMap').getByText('QA-STOCK', { exact: true }).waitFor()
    await shot('floor')
    await go('rack/rack-layout')
    await p.getByText('U7', { exact: true }).first().waitFor()
    await shot('rack')
    await go('ipam/subnet-calculator')
    await p.getByPlaceholder('192.0.2.10/24').fill('192.0.2.10/24')
    await p.getByText(/Network 192\.0\.2\.0\/24/).waitFor()
    console.log('PASS floor, rack and subnet views')
    await go('audits/physical-verification')
    const form = p.locator('.workForm')
    await form.locator('select').first().selectOption(String(target.id))
    await form.locator('textarea').fill('Verified in browser ' + now)
    await btn('Save revision').click()
    await p.getByText('Verified in browser ' + now).waitFor()
    await p.reload()
    await p.getByText('Verified in browser ' + now).waitFor()
    await shot('audit')
    await go('audits/audit-history')
    await p
      .getByText(/^audit . Planned$/)
      .first()
      .waitFor()
    console.log(
      'PASS browser verification persisted across reload, scoped timeline',
    )
  }
  await go('inventory/all-assets')
  await p.locator('.assetSheet').waitFor()
  await btn('Add New Asset').click()
  await field('title').fill('Navigation QA ' + now)
  await field('group').fill('QA')
  await field('type').selectOption('Laptop')
  await field('serial').fill('TEST-' + now)
  await p.getByText('QR verified', { exact: true }).first().waitFor()
  await btn('Save asset').click()
  await p.waitForFunction(() =>
    [...document.querySelectorAll('button')].some(
      (b) => b.innerText.trim() === 'Edit asset' && !b.disabled,
    ),
  )
  await shot('registered')
  await btn('Edit asset').click()
  await field('title').fill('Revised ' + now)
  await btn('Save asset').click()
  await p.waitForFunction(() =>
    [...document.querySelectorAll('button')].some(
      (b) => b.innerText.trim() === 'Edit asset' && !b.disabled,
    ),
  )
  const saved = (await get('workspace')).records.find(
    (r) => r.title === 'Revised ' + now,
  )
  assert(saved.assetKey)
  console.log('PASS create, edit, QR and persistence')
  await go('inventory/all-assets')
  await p.locator('.assetSheet').waitFor()
  const tag = saved.asset.tag
  await p.getByRole('checkbox', { name: 'Select ' + tag, exact: true }).check()
  await btn('Print selected (1)').click()
  await btn('Verify QR scans').click()
  await p.getByText('1 QR codes verified against their asset links.').waitFor()
  const pdf = p.waitForEvent('download')
  await btn('Download PDF').click()
  assert((await pdf).suggestedFilename().endsWith('.pdf'))
  await btn('Print selected').click()
  await p
    .getByText(/Print dialog opened/)
    .first()
    .waitFor()
  assert.equal(await p.evaluate(() => window.__printChecks), 1)
  await shot('print')
  await go('qr/print-history')
  await p.getByText('Dialog opened', { exact: false }).first().waitFor()
  console.log('PASS browser print callback and print history')
  console.log('PASS one selected QR verified, PDF download')
  await go('inventory/all-assets')
  await btn('Import CSV').click()
  await p.locator('input[type=file]').setInputFiles({
    name: 'inventory.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'title,group,type,tag,serial\nTest monitor,QA,Monitor,TAG-' +
        now +
        ',CSV-' +
        now +
        '\n',
    ),
  })
  await btn('Preview CSV').click()
  await btn('Confirm import').click()
  await p.getByText('Imported 1 records.').waitFor()
  await btn('Close').click()
  assert(
    (await get('workspace')).records.find((r) => r.asset?.tag === 'TAG-' + now)
      ?.imported,
  )
  await p.getByLabel('Filter asset type').selectOption('Monitor')
  await p
    .getByText('TAG-' + now)
    .first()
    .waitFor()
  for (const label of ['Export CSV', 'Excel']) {
    const file = p.waitForEvent('download')
    await p.getByRole('link', { name: label, exact: true }).click()
    assert(fs.statSync(await (await file).path()).size > 0)
  }
  await btn('Refresh workspace').click()
  await p
    .getByText('TAG-' + now)
    .first()
    .waitFor()
  console.log('PASS CSV preview and import, filter, CSV/Excel export, refresh')
  assert.deepEqual(exceptions, [])
} catch (e) {
  console.log(
    e.message.slice(0, 350),
    await p.locator('[role=alert],.apNotice,.fieldError').allTextContents(),
  )
  await shot('failure')
  process.exitCode = 1
} finally {
  await browser.close()
}
