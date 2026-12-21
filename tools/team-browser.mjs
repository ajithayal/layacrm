import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const nav = process.env.QA_NAV_TEAM === '1'
const origin = nav ? 'http://127.0.0.1:18812' : 'http://127.0.0.1:18796'
const b = await chromium.launch({
  channel: 'chrome',
  headless: !process.env.SHOW_TEAM,
})
const button = (p, name) => p.getByRole('button', { name, exact: true }).first()
const ws = async (p) =>
  (await p.request.get(origin + '/api/v1/workspace')).json()
const errors = []
async function login(name) {
  const p = await b.newPage({ viewport: { width: 1440, height: 960 } })
  p.setDefaultTimeout(8000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('response', (r) => {
    if (r.status() >= 400 && r.status() !== 401)
      console.log(r.status(), r.url())
  })
  await p.goto(origin + '/org/layatech-demo/login')
  await p.locator('[name=email]').fill(name)
  await p
    .locator('[name=password]')
    .fill(nav ? process.env.LAYA_DEMO_PASSWORD : fs.readFileSync('.local/team.secret', 'utf8').trim())
  await button(p, 'Sign in').click()
  await p.locator('nav .links').waitFor()
  const user = (await ws(p)).user
  await p
    .locator('nav .links')
    .getByText(name === 'employee' ? 'Todo' : 'Projects & service', {
      exact: true,
    })
    .click()
  await p
    .locator('.moduleLinks')
    .getByText('Team activity', { exact: true })
    .click()
  await p.locator('.teamMetrics').waitFor()
  console.log(name, user.role)
  return p
}
try {
  const lead = await login('servicemanager'),
    member = await login('support')
  const who = (await ws(member)).user
  const title = 'Confirm site visit ' + Date.now().toString().slice(-5)
  const report = async (p) =>
    (await p.request.get(origin + '/api/v1/team-activity')).json()
  console.log((await report(lead)).members)
  await button(lead, 'Assign task to ' + who.name).click()
  assert.equal(
    await lead.locator('dialog[open] [name=owner]').inputValue(),
    String(who.id),
  )
  await lead.locator('dialog[open] [name=title]').fill(title)
  await lead.locator('dialog[open] [name=due]').fill('2026-12-30')
  await button(lead, 'Save record').click()
  await button(lead, title).waitFor()
  await button(member, 'Refresh').click()
  await button(member, title).click()
  await member.locator('dialog[open] [name=stage]').selectOption('In progress')
  await button(member, 'Save record').click()
  await member
    .locator('.teamLine')
    .filter({ hasText: title })
    .getByText('In progress')
    .waitFor()
  await button(member, 'Log call').click()
  await member.locator('[name=contact]').fill('QA Office ' + title)
  await member.locator('[name=task]').selectOption({ label: title })
  await member.locator('[name=minutes]').fill('12')
  await member.locator('[name=follow_up]').fill('2099-01-01')
  await member.locator('[name=notes]').fill('Site visit confirmed')
  await button(member, 'Save call').click()
  await member.getByText('Call logged.').waitFor()
  await lead.reload()
  await lead.getByText('QA Office ' + title).waitFor()
  await lead
    .locator('.teamLine')
    .filter({ hasText: title })
    .getByText('In progress')
    .waitFor()
  await lead.getByLabel('Call period').selectOption('all')
  await lead.getByLabel('Follow-up filter').selectOption('Upcoming')
  await lead.getByText('QA Office ' + title).waitFor()
  await lead.getByLabel('Follow-up filter').selectOption('Reached')
  assert.equal(await lead.getByText('QA Office ' + title).count(), 0)
  await lead.getByLabel('Follow-up filter').selectOption('Period')
  assert.equal((await report(member)).members.length, 1)
  const other = await login('employee')
  assert.equal(
    (await report(other)).calls.some((c) => c.contact.includes(title)),
    false,
  )
  const post = async (p, path, data) =>
    (
      await p.request.post(origin + '/api/v1/' + path, {
        data,
        headers: { 'x-laya': 'web' },
      })
    ).status()
  const sample = {
    contact: 'QA',
    minutes: 2,
    direction: 'Outbound',
    outcome: 'Connected',
  }
  assert.equal(
    await post(member, 'team-activity/calls', { ...sample, owner: 1 }),
    422,
  )
  assert.equal(
    await post(other, 'team-activity/calls', {
      ...sample,
      task: (await ws(member)).records.find((t) => t.title === title).id,
    }),
    403,
  )
  assert.equal(
    await post(lead, 'records', {
      title: 'invalid assignment',
      owner: 1,
      kind: 'Tasks',
      stage: 'Open',
    }),
    403,
  )
  for (const [name, p] of [
    ['leader', lead],
    ['member', member],
  ]) {
    for (const width of [390, 820, 1440]) {
      await p.setViewportSize({ width, height: 960 })
      await p.waitForTimeout(350)
      console.log(
        name,
        width,
        await p.evaluate(() => document.documentElement.scrollWidth),
      )
      await p.screenshot({
        path: (nav ? '.local/nav-evidence/team/' : '.local/') + name + width + '.png',
        fullPage: true,
      })
      assert.ok(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      )
    }
  }
  assert.deepEqual(errors, [])
  console.log(
    'PASS allocation, update, call history, access boundaries and responsive layout',
  )
  if (process.env.SHOW_TEAM) await lead.bringToFront()
} finally {
  if (!process.env.SHOW_TEAM) await b.close()
}
