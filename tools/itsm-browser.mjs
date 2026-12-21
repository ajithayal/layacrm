import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const base = process.env.LAYA_ORIGIN || 'http://127.0.0.1:18803'
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/)
const browser = await chromium.launch({ channel: 'chrome' })
const errors = []
async function login(alias, width = 1366) {
  const page = await browser.newPage({
    viewport: { width, height: 850 },
    extraHTTPHeaders: { 'x-laya': 'web' },
  })
  page.setDefaultTimeout(15000)
  page.on('pageerror', (e) => errors.push(alias + e.message))
  console.log(alias)
  page.on('pageerror', (e) => console.log(e.message))
  page.on('response', (r) => {
    if (r.status() >= 400 && r.status() !== 401)
      console.log(r.status(), r.url())
  })
  await page.goto(base + '/org/layatech-demo/login')
  if (alias === 'platform')
    await page
      .getByText('Platform administrator login', { exact: true })
      .first()
      .click()
  await page
    .locator('[name=email]')
    .fill(alias === 'platform' ? 'superadmin@example.invalid' : alias)
  await page.locator('[name=password]').fill(process.env.TEST_PASS)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page
    .locator('main h1, .partnerPortal h2')
    .first()
    .waitFor()
    .catch(async (e) => {
      console.log((await page.locator('body').innerText()).slice(-200))
      throw e
    })
  return page
}
async function route(p, key) {
  await p.goto(base + '/org/layatech-demo/login#' + key)
  await p.locator('.ticketBoard').waitFor()
}
async function run() {
  if (!process.env.NAV_ONLY) {
    const employee = await login('employee', 390),
      admin = await login('admin')
    const api = async (p, path, data, status = 200) => {
      const res = await p.request.fetch(
        base + '/api/v1/mobile/' + path,
        data ? { method: 'POST', data } : {},
      )
      assert.equal(res.status(), status, path + ' ' + res.status())
      return res.json()
    }
    await route(employee, 'menu/ess-support-support-dashboard')
    const title = 'Screen test ' + Date.now()
    await employee.getByText('Add Ticket', { exact: true }).click()
    await employee.locator('.ticketForm [name=subject]').fill(title)
    await employee.locator('.ticketForm [name=summary]').fill('Monitor display')
    await employee.locator('.ticketForm [name=priority]').selectOption('High')
    await employee.locator('.ticketForm button').click()
    await employee.getByText(title, { exact: false }).first().waitFor()
    const id = (await api(employee, 'history')).find(
      (x) => x.details.subject === title,
    ).id
    const event = {
      id,
      version: 0,
      action: 'Private note',
      message: 'Only in review ' + id,
    }
    await api(employee, 'support', event, 403)
    await api(employee, 'manage/support', event, 403)
    await api(
      employee,
      'service',
      { kind: 'IT Support', summary: 'invalid device', asset: 999999 },
      422,
    )

    await route(admin, 'Support%20queue')
    const card = admin
      .locator('.ticketBoard article')
      .filter({ hasText: title })
      .filter({ hasNotText: 'Asset ' + title })
    await card.getByText('Approve', { exact: true }).click()
    await card
      .locator('em')
      .filter({ hasText: /^Approved$/ })
      .waitFor()
    await card.locator('summary').click()
    await card.locator('select').selectOption('Private note')
    await card.locator('textarea').fill(event.message)
    await card.locator('form button').click()
    await card.getByText(event.message).waitFor()
    for (const path of ['history', '']) {
      const response = await employee.request.get(
        base + '/api/v1/mobile' + (path ? '/' + path : ''),
      )
      assert(response.ok())
      assert(!(await response.text()).includes(event.message))
    }
    const tech = await login('support')
    const asset = (await api(employee, 'assets')).find(
      (a) => a.tag === 'QA-ITSM-01',
    )
    assert(asset, 'missing isolated device')
    assert(!(await api(tech, 'assets')).some((x) => x.id === asset.id))
    await api(
      tech,
      'service',
      { kind: 'IT Support', asset: asset.id, summary: 'not mine' },
      422,
    )
    await employee.goto(
      base + '/org/layatech-demo/login#menu/ess-assets-asset-details',
    )
    const device = employee.locator('article').filter({ hasText: 'QA-ITSM-01' })
    await device.getByText('Raise support ticket').click()
    await device.locator('[name=subject]').fill('Asset ' + title)
    await device.locator('[name=summary]').fill('Cable loose')
    await device.locator('form button').click()
    await employee.getByText(/Submitted for review/).waitFor()
    await route(employee, 'menu/ess-assets-support-tickets')
    await employee
      .getByText('Asset ' + title, { exact: false })
      .first()
      .waitFor()
    await route(employee, 'menu/ess-support-support-dashboard')
    console.log(
      'PASS custody, denied register owner, linked ticket and history',
    )
    const me = await (await tech.request.get(base + '/api/v1/workspace')).json()
    const q = await api(admin, 'manage/support')
    console.log(
      'tech eligible',
      q.staff.some((x) => x.id === me.user.id),
      'branch',
      me.user.branch,
      q.reports.find((r) => r.id === id).branch,
    )
    await api(tech, 'manage/support', { ...event, action: 'Start' }, 403)
    await card.locator('[name=action]').selectOption('Assign')
    await card.locator('[name=technician]').selectOption(String(me.user.id))
    await card.locator('textarea').fill('Please inspect')
    await card.locator('form button').click()
    await card.getByText('Assigned', { exact: true }).waitFor()
    await route(tech, 'Support%20queue')
    await tech
      .locator('article')
      .filter({ hasText: title })
      .filter({ hasNotText: 'Asset ' + title })
      .waitFor()
    await api(tech, 'manage/support', {
      ...event,
      version: 1,
      action: 'Start',
      message: 'Working on this',
    })
    await api(admin, 'manage/support', { ...event, action: 'Resolve' }, 409)
    await api(tech, 'manage/support', {
      ...event,
      version: 2,
      action: 'Resolve',
      message: 'Cable replaced',
    })
    await employee.reload()
    await employee
      .locator('.ticketBoard article')
      .filter({ hasText: title })
      .filter({ hasNotText: 'Asset ' + title })
      .locator('summary')
      .click()
    await employee
      .locator('.ticketBoard article')
      .filter({ hasText: title })
      .filter({ hasNotText: 'Asset ' + title })
      .getByText('Cable replaced')
      .waitFor()
    await api(employee, 'support', {
      ...event,
      version: 3,
      action: 'Close',
      message: 'Confirmed',
    })
    await api(employee, 'support', {
      ...event,
      version: 4,
      action: 'Reopen',
      message: 'Please review',
    })
    await employee.reload()
    await employee
      .locator('.ticketFilters select[aria-label=Priority]')
      .selectOption('High')
    await employee
      .locator('.ticketBoard article')
      .filter({ hasText: title })
      .filter({ hasNotText: 'Asset ' + title })
      .waitFor()
    for (const width of [360, 390, 768, 1366, 1920]) {
      await employee.setViewportSize({ width, height: 850 })
      await employee.screenshot({ path: '.local/itsm-' + width + '.png' })
      assert(
        await employee.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        'overflow ' + width,
      )
    }
    console.log(
      'PASS employee ticket, asset validation, review, note privacy, transitions, version conflict, five widths',
    )
    await tech.close()
    if (process.env.QA_ITSM === '1') {
      const md = await login('md')
      const candidates = await api(employee, 'assets/approvers')
      const mdId = (
        await (await md.request.get(base + '/api/v1/workspace')).json()
      ).user.id
      assert(candidates.some((x) => x.id === mdId))
      await api(
        employee,
        'service',
        { kind: 'Request New Asset', summary: 'Not allowed', approver: 999999 },
        422,
      )
      await employee.goto(
        base + '/org/layatech-demo/login#menu/ess-assets-request-new-asset',
      )
      await employee.locator('select[name=approver]').selectOption(String(mdId))
      await employee
        .locator('textarea[name=summary]')
        .fill('Managed device ' + title)
      await employee.getByText('Submit for review', { exact: true }).click()
      await employee.getByText(/Submitted for review/).waitFor()
      const managed = (await api(employee, 'history')).find(
        (x) => x.summary === 'Managed device ' + title,
      )
      await api(
        admin,
        'manage/review',
        { id: managed.id, kind: 'reports', result: 'Approved' },
        403,
      )
      await md.goto(base + '/org/layatech-demo/login#it/approvals/pending')
      const review = md
        .locator('form.ticketForm')
        .filter({ hasText: 'Managed device ' + title })
      await review.locator('select').selectOption('Rejected')
      await review.locator('textarea').fill('Device already issued')
      await review.locator('button').click()
      await review.waitFor({ state: 'detached' })
      assert.equal(
        (await api(employee, 'history')).find((x) => x.id === managed.id)
          .status,
        'Rejected',
      )
      await md.goto(base + '/org/layatech-demo/login#it/approvals/rejected')
      await md.getByText('Managed device ' + title, { exact: true }).waitFor()
      console.log(
        'PASS independent manager routing, rejection history and admin bypass denial',
      )
      const refs = []
      for (let i = 0; i < 2; i++) {
        const result = await api(employee, 'service', {
          kind: 'Request New Asset',
          summary: 'Monitor ' + i,
        })
        refs.push(result.reference)
        await api(admin, 'manage/review', {
          id: result.reference,
          kind: 'reports',
          result: 'Approved',
        })
      }
      await md.goto(base + '/org/layatech-demo/login#it/issue/issue')
      await md.locator('article').filter({ hasText: 'Monitor 0' }).waitFor()
      const workspace = await (
        await md.request.get(base + '/api/v1/workspace')
      ).json()
      const stock = workspace.records.find((r) => r.asset?.tag === 'QA-STOCK')
      const issue = (page, id) =>
        page.request.post(base + '/api/v1/assets/handover/' + id, {
          data: {
            device: stock.id,
            version: stock.version,
            condition: 'Working',
          },
        })
      assert.equal((await issue(employee, refs[0])).status(), 403)
      const outcomes = await Promise.all(refs.map((id) => issue(md, id)))
      console.log(
        'Concurrent issue',
        outcomes.map((x) => x.status()),
      )
      for (const outcome of outcomes)
        if (!outcome.ok()) console.log((await outcome.text()).slice(0, 160))
      assert.deepEqual(outcomes.map((x) => x.status()).sort(), [200, 409])
      const winner = refs[outcomes.findIndex((x) => x.ok())]
      await api(admin, 'receipt/' + winner, {}, 403)
      await employee.goto(
        base + '/org/layatech-demo/login#menu/ess-assets-asset-acknowledgement',
      )
      const received = employee
        .locator('article')
        .filter({ hasText: 'QA-STOCK' })
      await received.locator('input[type=checkbox]').check()
      await received.getByText('Confirm receipt').click()
      await received.getByText(/Acknowledged/).waitFor()
      await api(employee, 'receipt/' + winner, {}, 409)
      console.log(
        'PASS concurrent issue, personal receipt, duplicate and wrong recipient blocked',
      )
      await md.close()
    }
    await admin.close()
    await employee.close()
  }

  for (const alias of (
    process.env.ROLES ||
    'employee admin support customer vendor md ceo hrmanager hr salesmanager sales presales projectmanager servicemanager financemanager accountant procurement inventory warehouse auditor platform'
  ).split(' ')) {
    const p = await login(alias, alias === 'employee' ? 390 : 1366)
    if (alias === 'employee')
      await p.goto(
        base + '/org/layatech-demo/login#menu/ess-support-support-dashboard',
      )
    if (alias === 'support') await route(p, 'Tickets')
    if (alias === 'customer') {
      await p.locator('.mMetrics button').filter({ hasText: 'Tickets' }).click()
      await p.locator('.ticketBoard').waitFor()
    }
    const nav = p.locator('div.moduleLinks')
    if (!(await nav.count())) {
      await p.locator('.mainLinks [aria-current=page]').waitFor()
      console.log(alias, 'vertical main menu, no redundant tabs')
      await p.close()
      continue
    }
    await nav.first().waitFor()
    const buttons = nav.first().locator('button:enabled')
    await buttons.first().focus()
    await p.keyboard.press('End')
    assert(await buttons.last().evaluate((e) => document.activeElement === e))
    await p.keyboard.press('Home')
    assert(await buttons.first().evaluate((e) => document.activeElement === e))
    console.log(
      alias,
      await buttons.count(),
      await p.locator('h1,h2').first().innerText(),
      await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    )
    await p.close()
  }
}
try {
  await run()
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
