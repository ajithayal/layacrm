import assert from 'node:assert/strict'
import fs from 'node:fs'
import { chromium } from 'playwright'

const origin = process.env.LAYA_ORIGIN || 'http://127.0.0.1:18770'
const url = origin + '/org/layatech-demo/login'
const folder = '.local/laya-demo'
import {aliases} from './role-aliases.mjs'
const browser = await chromium.launch({ channel: 'chrome' })
const resultsPath = folder + '/role-verification.json'
const results =
  process.env.LAYA_RESUME === '1' && fs.existsSync(resultsPath)
    ? JSON.parse(fs.readFileSync(resultsPath, 'utf8'))
    : {}
const errors = []
const workspace = await browser.newContext({
  extraHTTPHeaders: { 'x-laya': 'web' },
  viewport: { width: 1440, height: 980 },
})
const page = await workspace.newPage()
page.on('pageerror', (error) => errors.push(error.message))
page.setDefaultTimeout(15000)

async function login(alias, target = page) {
  await target.context().clearCookies()
  await target.goto(url)
  await target.locator('[name=email]').fill(alias)
  await target.locator('[name=password]').fill(process.env.TEST_PASS)
  const [authenticated] = await Promise.all([
    target.waitForResponse((response) =>
      response.url().endsWith('/api/v1/company-login'),
    ),
    target.getByRole('button', {name: 'Sign in', exact: true}).click(),
  ])
  assert.equal(authenticated.status(), 200, alias + ' sign-in')
  await target.locator('main h1, .partnerPortal h2').first().waitFor()
  const response = await target.request.get(origin + '/api/v1/workspace')
  assert.equal(response.status(), 200, alias)
  return response.json()
}

try {
  for (const alias of aliases) {
    if (results[alias]) continue
    if (process.env.LAYA_SIGNIN_ONLY === '1') {
      const session = await browser.newContext({
        extraHTTPHeaders: { 'x-laya': 'web' },
      })
      try {
        const data = await login(alias, await session.newPage())
        console.log('PASS', alias, data.user.jobTitle || data.user.role)
      } finally {
        await session.close()
      }
      continue
    }
    const data = await login(alias)
    const external = ['customer', 'vendor'].includes(alias)
    assert.equal(!!data.portal, external, alias)
    assert.equal(!!data.selfService, !external, alias)
    await page.screenshot({
      path: folder + '/' + alias + '.png',
      animations: 'disabled',
    })
    const heading = await page
      .locator('main h1, .partnerPortal h2')
      .first()
      .innerText()
    const menus = []
    if (!external) {
      assert.ok(!heading.includes('Platform'), alias)
      for (const button of await page
        .locator('nav .links button[title]')
        .all()) {
        const title = await button.getAttribute('title')
        assert.ok(title, alias)
        if (title in data.stages)
          assert.ok(data.permissions[title]?.includes('View'))
        menus.push(title)
      }
      for (const title of menus) {
        await page
          .locator('nav .links')
          .getByRole('button', { name: title, exact: true })
          .first()
          .click()
        await page.waitForFunction(
          (expected) => location.hash.slice(1) === encodeURIComponent(expected),
          title,
        )
        if (!['Dashboard', 'Coordination'].includes(title)) {
          await page
            .locator('main h1')
            .filter({
              hasText:
                title === 'Employee app' ? 'Employee Self-Service' : title,
            })
            .waitFor()
        }
      }
      await page.goto(url + '#Employee%20app')
      await page
        .getByRole('heading', { name: 'Employee Self-Service', exact: true })
        .waitFor()
      await page
        .getByRole('heading', { name: 'Attendance history', exact: true })
        .waitFor()
      if (alias !== 'admin')
        assert.equal(
          (await page.request.get(origin + '/api/v1/company')).status(),
          403,
        )
    } else {
      assert.equal(
        (await page.request.get(origin + '/api/v1/mobile')).status(),
        403,
      )
      assert.equal(
        (await page.request.get(origin + '/api/v1/assets/config')).status(),
        403,
      )
      for (const button of await page
        .locator('.partnerPortal .mMetrics button')
        .all()) {
        await button.click()
        await button.click()
      }
      menus.push(...Object.keys(data.stages))
    }
    results[alias] = {
      dashboard: heading,
      menus,
      records: data.records.length,
      selfService: !!data.selfService,
    }
    fs.writeFileSync(
      folder + '/role-verification.json',
      JSON.stringify(results, null, 2),
    )
    const signedOut = await page.request.post(origin + '/api/v1/logout', {
      data: {},
    })
    assert.equal(signedOut.status(), 200, alias)
    assert.equal(
      (await page.request.get(origin + '/api/v1/workspace')).status(),
      401,
      alias,
    )
    console.log('PASS', alias, heading, menus.length)
  }

  if (process.env.LAYA_ROLES_ONLY !== '1') {
    await login('employee')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(url + '#Employee%20app')
    await page
      .getByRole('heading', { name: 'Employee Self-Service', exact: true })
      .waitFor()
    await page.getByRole('button', { name: 'Punch in', exact: true }).click()
    const remaining = page.locator(
      '[aria-label="Remaining working hours"] strong',
    )
    await remaining.waitFor()
    const initial = await remaining.textContent()
    await page.waitForFunction(
      (initial) =>
        document.querySelector('[aria-label="Remaining working hours"] strong')
          ?.textContent !== initial,
      initial,
    )
    await page.getByRole('button', { name: 'Break', exact: true }).click()
    await page.getByRole('button', { name: 'Resume', exact: true }).waitFor()
    const paused = await remaining.textContent()
    await page.waitForTimeout(1200)
    assert.equal(await remaining.textContent(), paused)
    await page.reload()
    await page.getByRole('button', { name: 'Resume', exact: true }).click()
    await page.getByRole('button', { name: 'Punch out', exact: true }).click()
    await page.getByRole('button', { name: 'Punch in', exact: true }).waitFor()
    await page.screenshot({ path: folder + '/employee-mobile.png' })
    await page.getByLabel('Request type').selectOption('Remote Work')
    const remoteSummary = 'Demo approved remote shift ' + Date.now()
    await page.getByLabel('Details').fill(remoteSummary)
    await page.getByRole('button', { name: 'Submit', exact: true }).click()
    await page.getByText(remoteSummary, { exact: false }).first().waitFor()
    const send = async (endpoint, data, status) => {
      const response = await page.request.post(
        origin + '/api/v1/mobile/' + endpoint,
        { data },
      )
      assert.equal(
        response.status(),
        status,
        endpoint + ' ' + (await response.text()),
      )
      return response.json()
    }
    await send(
      'punch',
      { id: crypto.randomUUID(), kind: 'Punch in', work_mode: 'Remote Work' },
      403,
    )
    await login('admin')
    const management = await page.request
      .get(origin + '/api/v1/mobile/manage')
      .then((r) => r.json())
    const request = management.reports.find((r) => r.summary === remoteSummary)
    assert.ok(request)
    await send(
      'manage/review',
      { kind: 'reports', id: request.id, result: 'Approved' },
      200,
    )
    await send(
      'manage',
      {
        action: 'Configure',
        employees: [request.employee],
        shift: 'Demo split shift',
        required_minutes: 420,
        features: ['Attendance', 'Leave', 'Expense'],
        geo: { lat: 13.05, lon: 80.24, radius: 150, max_accuracy: 40 },
      },
      200,
    )
    await login('employee')
    const punch = (kind, options = {}, status = 200) =>
      send('punch', { id: crypto.randomUUID(), kind, ...options }, status)
    assert.equal(
      (await punch('Punch in', { work_mode: 'Remote Work' })).status,
      'Recorded',
    )
    await punch('Punch in', {}, 409)
    assert.equal((await punch('Punch out')).status, 'Recorded')
    assert.equal(
      (await punch('Punch in', { lat: 13.05, lon: 80.24, accuracy: 15 }))
        .status,
      'Recorded',
    )
    assert.equal(
      (await punch('Punch out', { lat: 13.05, lon: 80.24, accuracy: 95 }))
        .status,
      'Pending',
    )
    console.log(
      'PASS mobile timer, persistence, break, remote authorization, GPS accuracy, double-punch denial',
    )
  }
  await page.setViewportSize({ width: 1440, height: 980 })
  await workspace.clearCookies()
  await page.goto(origin)
  await page
    .getByRole('button', { name: /Platform administrator login/ })
    .first()
    .click()
  await page.locator('[name=email]').fill('superadmin@example.invalid')
  await page.locator('[name=password]').fill(process.env.TEST_PASS)
  await page.locator('[name=password]').press('Enter')
  await page.waitForResponse(
    (response) =>
      response.url().endsWith('/admin/dashboard/overview') && response.ok(),
  )
  await page.screenshot({ path: folder + '/superadmin.png' })
  const platform = await page.request.get(
    origin + '/api/v1/admin/dashboard/overview',
  )
  assert.equal(platform.status(), 200)
  console.log('PASS platform administrator isolation and overview')
  assert.deepEqual(errors, [])
} catch (error) {
  console.error(
    'Browser verification error',
    page.url(),
    errors,
    await page.getByRole('alert').allTextContents(),
  )
  await page.screenshot({ path: folder + '/failure.png' }).catch(() => {})
  throw error
} finally {
  await browser.close()
}

if (process.env.LAYA_SHOW === '1') {
  const demoBrowser = await chromium.launch({
    channel: 'chrome',
    headless: false,
  })
  const demoContext = await demoBrowser.newContext({
    viewport: { width: 1440, height: 970 },
  })
  const dashboard = await demoContext.newPage()
  await login('md', dashboard)
  const personal = await demoContext.newPage()
  await personal.goto(url + '#Employee%20app')
  await dashboard.bringToFront()
  console.log('DEMO READY')
  await new Promise((resolve) => demoBrowser.on('disconnected', resolve))
}
