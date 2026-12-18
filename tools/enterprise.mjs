import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const base = 'https://127.0.0.1:18767'
const browser = await chromium.launch({ channel: 'chrome' })
const admin = process.argv[2] === 'Activation'
const ctx = await browser.newContext({
  ignoreHTTPSErrors: true,
  geolocation: { latitude: 10, longitude: 78, accuracy: 5 },
  permissions: ['geolocation'],
  viewport: { width: 1440, height: 940 },
})
const page = await ctx.newPage()
page.setDefaultTimeout(10000)
const errors = []
page.on('pageerror', (e) => errors.push(e.name))
page.on('response', (r) => {
  if (r.status() >= 400 && r.status() !== 401)
    errors.push([r.status(), new URL(r.url()).pathname])
})
page.on('dialog', (d) => d.accept())
const click = (name) => page.getByRole('button', { name, exact: true }).click()
const password = process.env.QA_USER_PASSWORD
async function scan(name, widths) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 })
    await page.evaluate(() => document.fonts.ready)
    const extra = await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    )
    assert.ok(extra <= 1, name + width + ' overflow ' + extra)
    await page.screenshot({
      path: 'docs/visual/' + name + '-' + width + '.jpg',
      animations: 'disabled',
      fullPage: true,
    })
  }
}
try {
  await page.goto(base + '/#activate/' + process.env.QA_KEY)
  await click('Verify key')
  await page.fill('[name=password]', password)
  await page.fill('[name=confirm]', password)
  await page.check('input[type=checkbox]')
  await page.locator('form button.primary').click()
  await page
    .getByText('Password saved. Sign in to your organization.')
    .waitFor()
  await page.fill(
    '[name=email]',
    admin ? 'admin@example.org' : 'arun@example.org',
  )
  await page.fill('[name=password]', password)
  await page.press('[name=password]', 'Enter')
  await page.locator('nav').waitFor()
  if (admin) {
    for (const [i, name] of [
      'Arun Kumar',
      'Priya Sharma',
      'Karthik Raj',
      'Divya Kumar',
      'Vijay Anand',
    ].entries()) {
      const r = await page.request.post(base + '/api/v1/employees', {
        headers: { 'X-Laya': 'web' },
        data: {
          name,
          role: 'Team Member',
          email: name.split(' ')[0].toLowerCase() + '@example.org',
          branch: 'HQ',
          password,
          department: ['Support', 'Sales', 'Operations', 'Accounts', 'Sales'][
            i
          ],
        },
      })
      assert.equal(r.status(), 200)
    }
    await page
      .locator('nav')
      .getByText('Employee App Management', { exact: true })
      .click()
    await page.getByText(/Select all visible/).click()
    await page.getByText('Check location at punch in and out').click()
    for (const [key, v] of [
      ['lat', '10'],
      ['lon', '78'],
      ['radius', '150'],
    ])
      await page.fill('[name=' + key + ']', v)
    await scan('employee-release', [390, 1440])
    await click('Release app to 5')
    await page.getByText('Invitations queued.').waitFor()
  } else {
    await page.locator('nav').getByText('Employee app', { exact: true }).click()
    await page.locator('.mClock').waitFor()
    await scan('employee-home', [1440, 768, 360, 390])
    for (const [name, next] of [
      ['Punch in', 'Break'],
      ['Break', 'Resume'],
      ['Resume', 'Punch out'],
      ['Punch out', 'Punch in'],
    ]) {
      await click(name)
      await page.getByRole('button', { name: next, exact: true }).waitFor()
    }
    await scan('employee-clock', [390])
    const r = await page.request.get(base + '/api/v1/mobile')
    const body = await r.json()
    assert.equal(body.punches.length, 4)
    assert.ok(body.punches.every((e) => e.status === 'Recorded'))
  }
  assert.deepEqual(errors, [])
  console.log(
    'PASS Chrome HTTPS',
    admin
      ? 'organization activation and five employee releases'
      : 'employee activation, responsive dashboard, GPS and punch cycle',
  )
} catch (e) {
  console.error(
    errors,
    e.name,
    e.message.split('Call log')[0].replace(/ORG-[A-Z0-9]+/g, '[hidden]'),
  )
  console.error(await page.locator('[role=alert],.error').allTextContents())
  process.exitCode = 1
} finally {
  await browser.close()
}
