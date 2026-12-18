import { chromium } from 'playwright'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const mode = process.argv[2] || 'after',
  b = await chromium.launch({ channel: 'chrome' }),
  p = await b.newPage({ viewport: { width: 1440, height: 900 } }),
  log = []
p.setDefaultTimeout(10000)
const click = (name) => p.getByRole('button', { name, exact: true }).click()
const nav = (name) => p.locator('nav [title="' + name + '"]').click()
const shot = async (name) =>
  p.screenshot({
    path: 'docs/visual/' + mode + '-' + name + '.jpg',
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
  if (mode === 'before') {
    await nav('Role management')
    for (const t of [
      'Role designer',
      'Assignments',
      'Departments',
      'History',
    ]) {
      await click(t)
      await shot('access-' + t)
    }
  }
  await nav('Employees')
  await click('Add employee')
  await p.fill('dialog [name=name]', 'Test Analyst')
  await p.fill('dialog [name=email]', 'analyst@example.org')
  await p.fill('dialog [name=branch]', 'Test HQ')
  await p.fill('dialog [name=password]', 'fixture-only-123')
  await shot('add-employee')
  await click('Create account')
  await p.getByText('analyst@example.org').waitFor()
  log.push('Employee account created')
  await nav('Policies')
  await p.selectOption('select[name=kind]', 'Tasks')
  await p.selectOption('[aria-label="Add reviewer to level 1"]', '2')
  await click('Publish policy')
  await p.locator('summary').filter({ hasText: 'Tasks' }).waitFor()
  log.push('Published one-level task policy')
  await nav('Tasks')
  await click('Create')
  await p.fill('dialog [name=title]', 'Approval check')
  await click('Save record')
  await p.getByText('Approval check', { exact: true }).waitFor()
  await nav('Approvals')
  await p
    .locator('.line')
    .filter({ hasText: 'Approval check' })
    .getByText('Submit', { exact: true })
    .click()
  await p.locator('summary').filter({ hasText: 'Approval check' }).click()
  assert.deepEqual(
    await p.locator('select[name=outcome] option').allTextContents(),
    ['Withdrawn'],
  )
  log.push('Submitted request, requester can withdraw only')
  await nav('Sign out')
  await login(1)
  await nav('Approvals')
  await p.locator('summary').filter({ hasText: 'Approval check' }).click()
  await p.selectOption('select[name=outcome]', 'Approved')
  await p.fill('[name=reason]', 'Reviewed in the isolated workspace')
  await click('Record decision')
  await p.locator('summary').filter({ hasText: 'Approved' }).click()
  await p.getByText(/Reviewed in the isolated workspace/).waitFor()
  await shot('decision')
  await p.reload()
  await nav('Approvals')
  await p.locator('summary').filter({ hasText: 'Approved' }).waitFor()
  log.push('Independent CEO review persisted with reason after reload')
} finally {
  fs.writeFileSync(
    'docs/visual/' + mode + '-workflow.json',
    JSON.stringify(log),
  )
  await b.close()
}
