import { chromium } from 'playwright'
import { writeFileSync } from 'node:fs'
const browser = await chromium.launch({ channel: 'chrome' })
const p = await browser.newPage({ viewport: { width: 1440, height: 900 } })
p.setDefaultTimeout(5000)
const url = 'http://127.0.0.1:18765/'
const check = (test, pass) => {
  results.push({ test, pass })
  console.log(pass ? 'PASS' : 'FAIL', test)
}
const results = [],
  exceptions = []
p.on('pageerror', (e) => exceptions.push(e.message))
const click = (name) => p.getByRole('button', { name, exact: true }).click()
const nav = (name) => p.locator('nav [title="' + name + '"]').click()
const filter = (q) => p.fill('.search input', q)
const visible = (selector) => p.locator(selector).first().isVisible()
const login = async () => {
  await p.fill('[name=email]', 'test0@example.org')
  await p.fill('[name=password]', 'test-browser-only')
  await p.press('[name=password]', 'Enter')
  await p.locator('nav').waitFor()
}
try {
  await p.goto(url)
  await p.waitForTimeout(350)
  check(
    'Hide unavailable workspace discovery',
    !(await p.getByText('Find workspace').isVisible()),
  )
  await login()
  await click('Toggle sidebar')
  await p.waitForTimeout(400)
  await p.screenshot({ path: '.local/compact.jpg' })
  check(
    'Compact sidebar fits the register group',
    await p
      .locator('nav summary')
      .evaluate(
        (el) => el.clientHeight <= 36 && el.scrollWidth <= el.clientWidth,
      ),
  )
  await click('Toggle sidebar')
  await p.waitForTimeout(360)
  await click('Layout settings')
  await p.locator('h1').click()
  check('Dismiss settings outside panel', !(await visible('.popPanel')))
  await p.keyboard.press('Escape')
  await p.locator('.widgetPicker summary').click()
  await p.keyboard.press('Escape')
  check('Escape closes KPI settings', !(await visible('.widgetPicker .card')))
  await click('Create')
  await click('Profile')
  check(
    'Only one open menu',
    (await p
      .locator('.popPanel:visible,.popover:visible,.widgetPicker .card:visible')
      .count()) === 1,
  )
  await p.keyboard.press('Escape')
  await nav('Tasks')
  await click('Create')
  await p.fill('dialog [name=title]', 'Test project')
  await click('Save record')
  await p.locator('tbody').waitFor()
  await p.selectOption('[aria-label="Stage filter"]', 'Open')
  await click('Board')
  await filter('missing')
  check('Keep stage filter on zero results', await visible('.filterBar'))
  await filter('')
  check(
    'Preserve board and stage after clearing search',
    (await visible('.board')) &&
      (await p.inputValue('[aria-label="Stage filter"]')) === 'Open',
  )
  await click('List')
  await p.locator('.filterBar summary').click()
  await p.keyboard.press('Escape')
  check(
    'Escape closes column choices',
    !(await visible('.filterBar details .card')),
  )
  for (const page of ['Employees', 'Audit log']) {
    await nav(page)
    await p.locator('h1').getByText(page, { exact: true }).waitFor()
    await filter('no matches here')
    check(page + ' explains empty search', await visible('.empty'))
  }
  // Hold a read open across sign-out. A response from the old account must not reload the new one.
  const pending = new Promise((resolve) =>
    p.route('**/api/v1/reviews', (route) => resolve(route), { times: 1 }),
  )
  const cancelled = p
    .waitForEvent('requestfailed', {
      predicate: (r) => r.url().endsWith('/reviews'),
      timeout: 5000,
    })
    .catch(() => null)
  await nav('Approvals')
  const oldRead = await pending
  await nav('Sign out')
  await p.locator('.signin').waitFor()
  await login()
  const aborted = await cancelled
  check(
    'Cancel pending reviews when switching sessions',
    aborted?.failure()?.errorText === 'net::ERR_ABORTED',
  )
  if (!aborted) await oldRead.abort()
  await nav('Dashboard')
  await p.route('**/api/v1/logout', (r) =>
    r.fulfill({ status: 502, contentType: 'text/plain', body: 'Bad gateway' }),
  )
  await nav('Sign out')
  await p.waitForTimeout(300)
  check(
    'Failed logout shows error with retry and keeps session',
    (await visible('[role=alert]')) && (await visible('nav')),
  )
  await p.unroute('**/api/v1/logout')
  await nav('Tasks')
  await click('Create')
  await p.fill('dialog [name=title]', 'Expiry test')
  await p.context().clearCookies()
  await click('Save record')
  await p.locator('.signin').waitFor()
  check('Expired session returns to sign-in', !(await visible('nav')))
  await login()
  await nav('Tasks')
  await p.route('**/api/v1/workspace', (r) =>
    r.fulfill({ status: 401, json: { detail: 'Sign in to continue.' } }),
  )
  await click('Create')
  await p.fill('dialog [name=title]', 'Session ended during save')
  await click('Save record')
  await p.waitForTimeout(600)
  check(
    'Expired session during refresh clears workspace',
    (await visible('.signin')) && !(await visible('nav')),
  )
  check('No uncaught errors on failed requests', exceptions.length === 0)
} finally {
  console.log(exceptions)
  writeFileSync(
    'docs/visual/recovery-checks.json',
    JSON.stringify({ results, exceptions }, null, 2),
  )
  await browser.close()
}
if (results.some((r) => !r.pass)) process.exitCode = 1
