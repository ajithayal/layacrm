import { chromium } from 'playwright'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const b = await chromium.launch({ channel: 'chrome' }),
  p = await b.newPage({ viewport: { width: 1440, height: 900 } }),
  log = []
p.setDefaultTimeout(9000)
const click = (name) => p.getByRole('button', { name, exact: true }).click()
const nav = (name) => p.locator('nav [title="' + name + '"]').click()
const shot = async (name) =>
  p.screenshot({
    path: 'docs/visual/after-' + name + '.jpg',
    animations: 'disabled',
  })
const login = async (i) => {
  await p.fill('[name=email]', 'test' + i + '@example.org')
  await p.fill('[name=password]', 'test-browser-only')
  await p.press('[name=password]', 'Enter')
  await p.locator('nav').waitFor()
}
try {
  await p.goto('http://127.0.0.1:18765/')
  await login(0)
  await p.locator('.analytics').waitFor()
  log.push(
    await p.evaluate(() =>
      Object.fromEntries(
        [
          'nav',
          'header',
          '.analytics .card',
          '.stats',
          '.links button',
          '.search',
          '.heading h1',
        ].map((s) => {
          let el = document.querySelector(s),
            r = el.getBoundingClientRect(),
            c = getComputedStyle(el)
          return [s, [r.x, r.y, r.width, r.height, c.fontSize, c.padding]]
        }),
      ),
    ),
  )
  await click('Dark mode')
  await shot('dark')
  await click('Layout settings')
  for (let mode of ['Mini', 'Hover', 'Hidden', 'Full width', 'Default']) {
    await p.selectOption('.popPanel select', mode)
    await p.waitForTimeout(400)
    if (mode === 'Mini')
      assert.equal((await p.locator('nav').boundingBox()).width, 70)
    if (mode === 'Hidden')
      assert.equal(await p.locator('nav').isVisible(), false)
  }
  await p.check('.popPanel input')
  await click('Done')
  await shot('rtl')
  await p.reload()
  await p.locator('nav').waitFor()
  assert.equal(await p.locator('.app').getAttribute('dir'), 'rtl')
  await click('Light mode')
  await click('Layout settings')
  await p.uncheck('.popPanel input')
  await click('Done')
  log.push('Layout modes, dark and RTL persistence')
  await p.locator('.widgetPicker summary').click()
  await p.locator('.widgetPicker input:checked').first().uncheck()
  assert.equal(await p.locator('.stats .card').count(), 3)
  await click('Restore defaults')
  await p.locator('.widgetPicker summary').click()
  await click('Quick create')
  await p.locator('.popPanel').getByText('Tasks', { exact: true }).click()
  await p.locator('dialog [name=title]').waitFor()
  await click('Close')
  await p.keyboard.press('Control+k')
  await p.fill('.workspaceSearch input', 'Opportunity 1')
  await shot('workspace-search')
  await p.locator('.workspaceSearch .line').first().click()
  assert.equal(await p.inputValue('dialog [name=title]'), 'Opportunity 1')
  await click('Close')
  log.push('KPI customization, quick create and workspace search')
  await nav('Tasks')
  const download = p.waitForEvent('download')
  await p.locator('.exportLink').click()
  assert.match((await download).suggestedFilename(), /\.csv$/i)
  log.push('Authorized task CSV download')
  await click('Next')
  assert.equal(await p.locator('tbody tr').count(), 2)
  await click('Previous')
  await p.selectOption('[aria-label="Stage filter"]', 'Done')
  assert.equal(await p.locator('tbody tr').count(), 3)
  await click('Reset')
  await click('Board')
  await shot('board')
  await click('Calendar')
  await p.locator('.month button[aria-pressed=true]').waitFor()
  await click('Next month')
  await click('Previous month')
  await p.locator('.month button:has(b)').first().click()
  await p.locator('.schedule .line').first().waitFor()
  await shot('calendar')
  await click('List')
  await p.locator('th button').first().click()
  await p.check('[aria-label="Select page"]')
  await click('Clear selection')
  await p.fill('.search input', 'milestones')
  assert.equal(await p.locator('tbody tr').count(), 3)
  await p.fill('.search input', '')
  log.push('Grid pages, stage, view modes, sorting, selection and search')
  await click('Create')
  await p.fill('dialog [name=title]', 'Isolated QA item')
  await click('Save record')
  await p.getByText('Isolated QA item', { exact: true }).first().click()
  await p.fill('dialog [name=title]', 'Edited QA item')
  await click('Save record')
  await p.getByText('Edited QA item', { exact: true }).first().waitFor()
  log.push('Create and edit task')
  await nav('Role management')
  for (const tab of [
    'History',
    'Departments',
    'Assignments',
    'Role designer',
  ]) {
    await click(tab)
    await shot('access-' + tab)
  }
  const suffix = Date.now().toString().slice(-7)
  await p.fill('[placeholder="Support Manager"]', 'Reader ' + suffix)
  await p.fill('[placeholder="SUPPORT_MGR"]', 'READ_' + suffix)
  await p.locator('[aria-label="Tasks View"]').click()
  await p.fill('.verify input', 'test-browser-only')
  await click('Create role')
  await p.getByText(/Saved. Changes/).waitFor()
  await click('Roles')
  await p
    .getByText('Reader ' + suffix, { exact: false })
    .first()
    .waitFor()
  await shot('access-Roles')
  await click('Clone')
  assert.equal(await p.inputValue('[placeholder="SUPPORT_MGR"]'), '')
  log.push('Saved role directory and clone form')
  await click('Assignments')
  await p.locator('.accessPanel select').first().selectOption('6')
  await p
    .locator('.accessPanel form select')
    .first()
    .selectOption({ label: 'Reader ' + suffix })
  await p.fill('.verify input', 'test-browser-only')
  await click('Apply and revoke sessions')
  await p.getByText(/Saved. Changes/).waitFor()
  await nav('Sign out')
  await login(5)
  assert.equal(await p.locator('nav [title=Leads]').count(), 0)
  await nav('Tasks')
  assert.equal(await p.locator('.heading .primary').count(), 0)
  await p.evaluate(() => (location.hash = 'Employees'))
  await p.waitForTimeout(400)
  assert.equal(await p.locator('h1').innerText(), 'My dashboard')
  log.push(
    'Role creation, assignment, restricted navigation, direct-link fallback',
  )
} catch (e) {
  console.error(await p.locator('[role=alert],.error').allInnerTexts())
  throw e
} finally {
  fs.writeFileSync(
    'docs/visual/interaction-checks.json',
    JSON.stringify(log, null, 2),
  )
  await b.close()
}
