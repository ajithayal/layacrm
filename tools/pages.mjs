import { chromium } from 'playwright'
import { audit } from './audit.mjs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  channel: 'chrome',
  headless: process.env.QA_VISIBLE !== '1',
})
const desktop = { width: 1440, height: 900 },
  phone = { width: 360, height: 800 }
const p = await browser.newPage({ viewport: desktop }),
  a = audit(p, 'business')
p.setDefaultTimeout(6000)
const click = (name) => p.getByRole('button', { name, exact: true }).click()
const visit = async (name) => {
  await p.locator('nav button[title="' + name + '"]').click()
  await p.locator('nav button.active[title="' + name + '"]').waitFor()
  await p.waitForTimeout(160)
}
const inspect = async (label) => {
  for (const size of [
    desktop,
    { width: 1920, height: 1080 },
    { width: 1366, height: 768 },
    { width: 1024, height: 768 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
    phone,
  ]) {
    await p.setViewportSize(size)
    await a.scan(label)
  }
  await p.setViewportSize(desktop)
}
try {
  await p.goto('http://127.0.0.1:18766/')
  await p.locator('[name=email]').waitFor()
  for (let i = 0; i < 6; i++) {
    a.mark('Sign in')
    await p.fill('[name=email]', 'test' + i + '@example.org')
    await p.fill('[name=password]', 'test-browser-only')
    await p.press('[name=password]', 'Enter')
    await p.locator('nav').waitFor()
    const data = await (
      await p.request.get('http://127.0.0.1:18766/api/v1/workspace')
    ).json()
    const pages = await p
      .locator('nav .links button')
      .evaluateAll((els) => els.map((e) => e.title))
    console.log(data.user.role, pages.length)
    assert.ok(pages.length > 0)
    if (!i) assert.ok(Object.keys(data.stages).every((k) => pages.includes(k)))
    for (const name of pages) {
      const label = data.user.role + ' / ' + name
      a.mark(label)
      await visit(name)
      if (!i && data.stages[name]) {
        await click('Create')
        await p.fill('dialog [name=title]', 'Test ' + name)
        await p.fill('dialog [name=due]', '2026-12-20')
        await inspect(label + ' / New')
        await click('Save record')
        await p.locator('dialog').waitFor({ state: 'hidden' })
        await p
          .getByText('Test ' + name, { exact: true })
          .first()
          .click()
        await p.fill('dialog [name=title]', 'Edited ' + name)
        await inspect(label + ' / Edit')
        await click('Save record')
        await p
          .getByText('Edited ' + name, { exact: true })
          .first()
          .waitFor()
        for (const view of ['Board', 'Calendar', 'List']) {
          await click(view)
          if (view !== 'List') await inspect(label + ' / ' + view)
        }
      }
      await inspect(label)
      if (i && name === 'Commercial cases') {
        const cases = p
          .locator('.enterprise details > summary')
          .filter({ hasText: 'Office equipment enquiry' })
        if (await cases.count()) {
          await cases.first().click()
          await p.locator('.enterprise .event summary').first().click()
          await inspect(label + ' / Handoff history')
        }
      }
      if (!i && name === 'Role management') {
        for (const tab of await p.locator('.accessPanel .tabs button').all()) {
          await tab.click()
          await inspect(label + ' / ' + (await tab.innerText()))
        }
      }
    }
    if (!i) {
      await visit('Tasks')
      await p.getByText('Edited Tasks', { exact: true }).first().click()
      await click('Archive record')
      await click('Confirm archive')
      await p.locator('dialog').waitFor({ state: 'hidden' })
      await visit('Archive')
      await p.getByRole('button', { name: 'Restore', exact: true }).waitFor()
      await inspect('MD / Archive / Archived task')
      await click('Restore')
      await p.getByText('No archived records available.').waitFor()
      await visit('Tasks')
      await p.getByText('Edited Tasks', { exact: true }).first().waitFor()
      await visit('Commercial cases')
      await p.fill('.enterprise [name=title]', 'Office equipment enquiry')
      await p.fill('.enterprise [name=due]', '2027-01-15')
      await click('Open case')
      await p
        .locator('summary')
        .filter({ hasText: 'Office equipment enquiry' })
        .click()
      await p.locator('.enterprise .event summary').first().click()
      await inspect('MD / Commercial cases / Handoff history')
      await visit('Dashboard')
      for (const tool of [
        'Layout settings',
        'Profile',
        'Follow-ups',
        'Quick create',
      ]) {
        await click(tool)
        await p.locator('.popPanel').waitFor()
        await inspect('MD / Dashboard / ' + tool)
        await p.keyboard.press('Escape')
      }
      await click('Create')
      await inspect('MD / Dashboard / Create')
      await p.keyboard.press('Escape')
      await p.locator('.widgetPicker summary').click()
      await inspect('MD / Dashboard / KPIs')
      await p.keyboard.press('Escape')
      await p.keyboard.press('Control+k')
      await inspect('MD / Dashboard / Search')
      await p.keyboard.press('Escape')
      await visit('Approvals')
      await inspect('MD / Approvals / Eligible records')
      await p.reload()
      await p.locator('nav').waitFor()
      const updated = await (
        await p.request.get('http://127.0.0.1:18766/api/v1/workspace')
      ).json()
      for (const kind of Object.keys(data.stages))
        assert.ok(
          updated.records.some(
            (r) => r.kind === kind && r.title === 'Edited ' + kind,
          ),
        )
    }
    a.mark('Sign out')
    await p.locator('nav [title="Sign out"]').click()
    await p.locator('[name=email]').waitFor()
  }
} catch (e) {
  console.error(await p.locator('[role=alert]').allInnerTexts())
  throw e
} finally {
  a.save()
  await browser.close()
}
