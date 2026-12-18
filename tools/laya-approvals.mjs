import assert from 'node:assert/strict'
import fs from 'node:fs'
import { chromium } from 'playwright'

const host = process.env.LAYA_ORIGIN || 'http://127.0.0.1:18771'
const url = host + '/org/layatech-demo/login'
const browser = await chromium.launch({ channel: 'chrome' })
const folder = '.local/laya-approvals'
fs.mkdirSync(folder, { recursive: true })
const suffix = Date.now().toString().slice(-8)
const errors = []
const identities = {}
const evidence = []
function pass(...entry) {
  evidence.push(entry.join(' '))
  fs.writeFileSync(
    folder +
      (process.env.LAYA_COMMERCIAL_ONLY === '1'
        ? '/commercial-results.json'
        : process.env.LAYA_PUNCH_ONLY === '1'
          ? '/punch-results.json'
          : '/results.json'),
    JSON.stringify(evidence, null, 2),
  )
  console.log('PASS', ...entry)
}
const kinds = [
  ['Purchase requests', 'procurement', 'Approved'],
  ['Leave requests', 'employee', 'Returned'],
  ['Expenses', 'employee', 'Withdrawn'],
  ['Quotations', 'salesmanager', 'Rejected'],
  ['Stock requests', 'inventory', 'Approved'],
  ['Projects', 'projectmanager', 'Approved'],
  ['Tickets', 'servicemanager', 'Approved'],
]
async function role(alias) {
  if (identities[alias]) return identities[alias]
  const context = await browser.newContext({
    viewport: { width: 1440, height: 980 },
    extraHTTPHeaders: { 'x-laya': 'web' },
  })
  const page = await context.newPage()
  page.setDefaultTimeout(14000)
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(url)
  await page.locator('[name=email]').fill(alias)
  await page.locator('[name=password]').fill(process.env.TEST_PASS)
  await page.locator('[name=password]').press('Enter')
  await page.locator('main h1').first().waitFor()
  async function get(path) {
    const response = await page.request.get(host + '/api/v1/' + path)
    assert.equal(response.status(), 200, path)
    return response.json()
  }
  async function open(title) {
    const target = url + '#' + encodeURIComponent(title)
    if (page.url() === target) await page.reload()
    else await page.goto(target)
    await page
      .locator('main h1')
      .filter({
        hasText: title === 'Employee app' ? 'Employee Self-Service' : title,
      })
      .waitFor()
  }
  const data = await get('workspace')
  identities[alias] = { alias, page, data, get, open }
  return identities[alias]
}
const button = (target, name) =>
  target.getByRole('button', { name, exact: true }).first()
const reviewsWith = (page, title) =>
  page.locator('.enterprise details').filter({
    has: page.locator('summary').filter({ hasText: title }),
  })
const recordRow = (page, title) =>
  page
    .locator('.enterprise .line')
    .filter({
      hasText: title,
    })
    .filter({ has: page.getByRole('button', { name: 'Submit', exact: true }) })
async function publish(md, kind, levels, amount, priority) {
  await md.open('Policies')
  const form = md.page.locator('form').filter({
    has: md.page.getByRole('heading', { name: 'New approval route' }),
  })
  await form.locator('[name=kind]').selectOption(kind)
  await form.locator('[name=minimum]').fill(String(amount))
  await form.locator('[name=maximum]').fill(String(amount))
  await form.locator('[name=priority]').fill(String(priority))
  for (const [offset, group] of levels.entries()) {
    if (offset) await button(form, '+ Add level').click()
    for (const reviewer of group) {
      await form
        .getByLabel('Add reviewer to level ' + (offset + 1))
        .selectOption(String(reviewer.data.user.id))
    }
  }
  const response = await Promise.all([
    md.page.waitForResponse(
      (r) =>
        r.url().endsWith('/api/v1/policies') && r.request().method() === 'POST',
    ),
    button(form, 'Publish policy').click(),
  ]).then(([r]) => r)
  assert.equal(response.status(), 200, kind + ' ' + (await response.text()))
  return (await response.json()).id
}
async function create(actor, kind, title, amount) {
  await actor.open(kind)
  await button(actor.page, 'Create').click()
  const dialog = actor.page.locator('dialog[open]')
  await dialog.locator('[name=title]').fill(title)
  assert.equal(
    (await dialog.locator('[name=amount]').count()) > 0,
    amount > 0,
    kind,
  )
  if (amount) await dialog.locator('[name=amount]').fill(String(amount))
  await button(dialog, 'Save record').click()
  await dialog.waitFor({ state: 'hidden' })
  const row = (await actor.get('workspace')).records.find(
    (record) => record.title === title,
  )
  assert.ok(row, title)
  return row
}
async function submit(actor, title) {
  await actor.open('Approvals')
  await actor.page.locator('.search input').fill(title)
  await button(recordRow(actor.page, title), 'Submit').click()
  await reviewsWith(actor.page, title)
    .first()
    .locator('summary')
    .filter({ hasText: 'Pending' })
    .waitFor()
  return (await actor.get('reviews')).rows.find((item) => item.title === title)
}
async function decide(reviewer, title, outcome, expected = outcome) {
  await reviewer.open('Approvals')
  await reviewer.page.locator('.search input').fill(title)
  const review = reviewsWith(reviewer.page, title)
    .filter({ hasText: 'Pending' })
    .first()
  await review.locator('summary').click()
  await review.locator('[name=outcome]').selectOption(outcome)
  await review
    .locator('[name=reason]')
    .fill('Laya Tech acceptance ' + outcome.toLowerCase())
  const [response] = await Promise.all([
    reviewer.page.waitForResponse((r) =>
      /\/reviews\/\d+\/decision$/.test(r.url()),
    ),
    button(review, 'Record decision').click(),
  ])
  assert.equal(response.status(), 200, await response.text())
  assert.equal((await response.json()).status, expected)
  await reviewsWith(reviewer.page, title)
    .first()
    .locator('summary')
    .filter({ hasText: expected })
    .waitFor()
}
const policyIds = []
async function punchExceptions() {
  const employee = await role('employee')
  const manager = await role('admin')
  const configured = await manager.page.request.post(
    host + '/api/v1/mobile/manage',
    {
      data: {
        action: 'Configure',
        employees: [employee.data.user.id],
        shift: 'QA shift',
        required_minutes: 480,
        features: ['Attendance', 'Daily report', 'Expense', 'Leave'],
        geo: { lat: 13.05, lon: 80.24, radius: 150, max_accuracy: 40 },
      },
    },
  )
  assert.equal(configured.status(), 200, await configured.text())
  for (const [kind, action] of [
    ['punch in', 'Approve'],
    ['punch out', 'Reject'],
    ['punch out', 'Approve'],
  ]) {
    const reason =
      'QA attendance exception ' + suffix + ' ' + kind + ' ' + action
    await employee.open('Employee app')
    employee.page.once('dialog', (dialog) => dialog.accept(reason))
    await button(employee.page, 'Request manual ' + kind).click()
    await employee.page
      .locator('#ess-punches .mRow')
      .first()
      .getByText(/Pending/)
      .waitFor()
    await manager.open('Employee App Management')
    const entry = manager.page
      .locator('#ess-punches .mRow')
      .filter({ hasText: reason })
    await button(entry, action).click()
    await entry
      .getByText(new RegExp(action === 'Approve' ? 'Approved' : 'Rejected'))
      .waitFor()
    await employee.page.reload()
    await employee.page
      .locator('#ess-punches .mRow')
      .first()
      .getByText(new RegExp(action === 'Approve' ? 'Approved' : 'Rejected'))
      .waitFor()
    pass('Attendance location exception', kind, action)
  }
}
async function commercial(md) {
  const owners = Object.fromEntries(
    await Promise.all(
      Object.entries({
        Sales: 'salesmanager',
        Purchase: 'procurement',
        Store: 'inventory',
        Support: 'servicemanager',
        Operations: 'projectmanager',
        Accounts: 'financemanager',
      }).map(async ([department, alias]) => [department, await role(alias)]),
    ),
  )
  for (const [kind, amount] of [
    ['Commercial quotation', 100],
    ['Commercial purchase', 80],
  ]) {
    policyIds.push(await publish(md, kind, [[md]], amount, 795))
  }
  const sales = owners.Sales
  const title = 'Commercial browser QA ' + suffix
  const date = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
  await create(sales, 'Customers', 'Commercial QA customer ' + suffix, 0)
  await sales.open('Commercial cases')
  const newCase = sales.page
    .locator('form')
    .filter({ has: sales.page.getByRole('button', { name: 'Open case' }) })
  await newCase.locator('[name=title]').fill(title)
  await newCase.locator('[name=due]').fill(date)
  const [created] = await Promise.all([
    sales.page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/v1/cases') &&
        response.request().method() === 'POST',
    ),
    button(newCase, 'Open case').click(),
  ])
  assert.equal(created.status(), 200, await created.text())
  const { id } = await created.json()
  const { steps } = await sales.get('cases')
  for (const [index, [action, department, fields]] of steps.entries()) {
    const actor = owners[department]
    await actor.open('Commercial cases')
    const card = actor.page
      .locator('.enterprise details')
      .filter({
        has: actor.page.locator('summary').filter({ hasText: title }),
      })
      .first()
    await card.locator(':scope > summary').click()
    const form = card.locator('form.route')
    if ([6, 8].includes(index)) {
      assert.equal(await form.count(), 0)
      await button(card, 'Request approval').click()
      await card.getByText('Pending', { exact: false }).first().waitFor()
      await decide(md, title, 'Approved')
      await actor.page.reload()
      await card.locator(':scope > summary').click()
      await form.waitFor()
    }
    for (const [name, type] of Object.entries(fields)) {
      if (type === 'items' || type === 'offers') {
        const count = type === 'offers' ? 2 : 1
        for (let i = 0; i < count; i++) {
          await form
            .locator('[name=line]')
            .nth(i)
            .fill('Acceptance item ' + i)
          await form
            .locator('[name=value]')
            .nth(i)
            .fill(String(type === 'offers' ? 80 + i * 10 : 2))
          await form.locator('[name=detail]').nth(i).fill('Test specification')
        }
        if (type === 'offers')
          await form.locator('[name=selected]').first().check()
      } else {
        const value =
          type === 'date'
            ? date
            : type === 'money'
              ? '100'
              : type === 'number'
                ? '2'
                : 'QA ' + action
        await form.locator('[name="' + name + '"]').fill(value)
      }
    }
    if (await form.locator('[name=recipient]').count()) {
      const next = owners[steps[index + 1][1]]
      await form
        .locator('[name=recipient]')
        .selectOption(String(next.data.user.id))
    }
    if (await form.locator('[name=due]').count())
      await form.locator('[name=due]').fill(date)
    const [moved] = await Promise.all([
      actor.page.waitForResponse((response) =>
        response.url().endsWith('/cases/' + id + '/advance'),
      ),
      button(
        form,
        index + 1 === steps.length ? 'Close case' : 'Save step',
      ).click(),
    ])
    assert.equal(moved.status(), 200, await moved.text())
    assert.equal((await moved.json()).step, index + 1)
    if ([6, 8].includes(index))
      pass('Commercial', action, 'blocked until approved, then released')
  }
  const complete = (await md.get('cases')).cases.find(
    (entry) => entry.id === id,
  )
  assert.equal(complete.step, steps.length)
  pass('Commercial case', steps.length, 'browser handoffs through closure')
}
try {
  const md = await role('md')
  if (process.env.LAYA_PUNCH_ONLY === '1') {
    await punchExceptions()
  } else if (process.env.LAYA_COMMERCIAL_ONLY === '1') {
    await commercial(md)
  } else {
    const ceo = await role('ceo')
    for (const [kind, alias, outcome] of kinds) {
      const actor = await role(alias)
      const amount = actor.data.money.includes(kind)
        ? 100_000 + Number(suffix.slice(-5))
        : 0
      const title = 'Approval QA ' + kind + ' ' + suffix
      const record = await create(actor, kind, title, amount)
      const multi = kind === 'Purchase requests'
      const policy = await publish(
        md,
        kind,
        multi ? [[ceo], [md]] : [[md]],
        amount,
        700 + Number(suffix.slice(-2)),
      )
      policyIds.push(policy)
      const review = await submit(actor, title)
      assert.equal(review.policy, policy)
      if (multi) {
        const outOfOrder = await md.page.request.post(
          host + '/api/v1/reviews/' + review.id + '/decision',
          {
            data: {
              version: review.version,
              outcome: 'Approved',
              reason: 'Attempt to skip the first reviewer',
            },
          },
        )
        assert.equal(outOfOrder.status(), 403)
        await decide(ceo, title, 'Approved', 'Pending')
      }
      await decide(outcome === 'Withdrawn' ? actor : md, title, outcome)
      if (outcome === 'Returned') {
        assert.equal(
          (await actor.get('reviews')).rows.find(
            (item) => item.id === review.id,
          ).status,
          'Returned',
        )
        // Edit the returned record and resubmit a new revision through the browser.
        await actor.open(kind)
        await actor.page.locator('.search input').fill(title)
        await actor.page.getByText(title, { exact: true }).first().click()
        const revised = title + ' revised'
        await actor.page.locator('dialog[open] [name=title]').fill(revised)
        await button(actor.page.locator('dialog[open]'), 'Save record').click()
        await actor.page.locator('dialog[open]').waitFor({ state: 'hidden' })
        const replacement = await submit(actor, revised)
        assert.equal(replacement.record, record.id)
        assert.equal(replacement.revision, review.revision + 1)
        await decide(md, revised, 'Approved')
      }
      pass(kind, multi ? 'two levels with out-of-order denial' : outcome)
    }

    const employee = await role('employee')
    const admin = await role('admin')
    for (const [kind, outcome] of [
      ['Leave', 'Approve'],
      ['Expense', 'Reject'],
      ['Attendance correction', 'Approve'],
      ['Missing punch', 'Approve'],
      ['Overtime', 'Reject'],
      ['Shift change', 'Approve'],
      ['Remote Work', 'Approve'],
      ['Work From Home', 'Approve'],
      ['Customer Site', 'Approve'],
      ['Field Service', 'Approve'],
      ['Business Travel', 'Approve'],
      ['Out of Office', 'Approve'],
      ['Late arrival', 'Approve'],
      ['Early departure', 'Approve'],
      ['Daily report', 'Approve'],
    ]) {
      await employee.open('Employee app')
      const request = employee.page.locator('form').filter({
        has: employee.page.getByRole('heading', {
          name: 'Employee requests',
        }),
      })
      await request.getByLabel('Request type').selectOption(kind)
      const summary = 'Employee QA ' + kind + ' ' + suffix
      await request.getByLabel('Details').fill(summary)
      if (kind === 'Expense') await request.locator('[name=amount]').fill('200')
      await button(request, 'Submit').click()
      await employee.page
        .locator('#ess-reports .mRow')
        .filter({ hasText: summary })
        .waitFor()
      await admin.open('Employee App Management')
      const line = admin.page
        .locator('#ess-reports .mRow')
        .filter({ hasText: summary })
      await button(line, outcome).click()
      const state = outcome === 'Approve' ? 'Approved' : 'Rejected'
      await line.getByText(new RegExp(state)).waitFor()
      await employee.page.reload()
      await employee.page
        .locator('#ess-reports .mRow')
        .filter({ hasText: summary })
        .getByText(new RegExp(state))
        .waitFor()
      pass('Employee request', kind, state)
    }
  }
  assert.deepEqual(errors, [])
} catch (error) {
  for (const { alias, page } of Object.values(identities)) {
    const alerts = await page.getByRole('alert').allTextContents()
    if (alerts.length) console.error(alias, alerts)
    await page
      .screenshot({ path: folder + '/last-' + alias + '.png' })
      .catch(() => {})
  }
  throw error
} finally {
  if (identities.md) {
    for (const id of policyIds) {
      const response = await identities.md.page.request.post(
        host + '/api/v1/policies/' + id + '/retire',
        { data: {} },
      )
      if (!response.ok())
        console.error('Failed to retire test policy', id, response.status())
    }
  }
  await browser.close()
}
