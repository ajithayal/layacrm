import assert from 'node:assert/strict'
import fs from 'node:fs'
import { chromium } from 'playwright'

const host = process.env.LAYA_ORIGIN || 'http://127.0.0.1:18776'
const url = host + '/org/layatech-demo/login'
const dir = '.local/employee-verification'
fs.mkdirSync(dir, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const errors = []
const roles = []
const locator = (page, name) =>
  page.getByRole('button', { name, exact: true }).first()
const workDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Kolkata',
}).format(new Date())
const previousMonth = new Date(
  Date.UTC(Number(workDate.slice(0, 4)), Number(workDate.slice(5, 7)) - 2, 1),
)
  .toISOString()
  .slice(0, 7)
const suffix = Date.now().toString().slice(-9)

async function login(alias, options = {}) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 950 },
    extraHTTPHeaders: { 'x-laya': 'web' },
    ...options,
  })
  const page = await context.newPage()
  roles.push(page)
  page.setDefaultTimeout(15000)
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(url)
  await page.locator('[name=email]').fill(alias)
  await page.locator('[name=password]').fill(process.env.TEST_PASS)
  await page.locator('[name=password]').press('Enter')
  await page.locator('main h1, .partnerPortal h2').first().waitFor()
  return page
}
const req = (page, path, data) =>
  page.request.fetch(
    host + '/api/v1/' + path,
    data ? { method: 'POST', data } : {},
  )
async function call(page, path, data) {
  const response = await req(page, path, data)
  assert.equal(response.status(), 200, path + ' ' + (await response.text()))
  return response.json()
}

try {
  const employee = await login('employee', {
    geolocation: { latitude: 13.05, longitude: 80.24, accuracy: 12 },
    permissions: ['geolocation'],
  })
  const me = (await call(employee, 'workspace')).user
  await employee
    .getByRole('heading', { name: 'Employee Self-Service', exact: true })
    .waitFor()
  assert.equal(
    await req(employee, 'company').then((result) => result.status()),
    403,
  )
  assert.equal(
    await req(employee, 'mobile/manage').then((result) => result.status()),
    403,
  )
  await employee.goto(url + '#Dashboard')
  await employee
    .getByRole('heading', { name: 'Employee Self-Service', exact: true })
    .waitFor()
  assert.equal(
    await employee.locator('nav button[title="Dashboard"]').count(),
    0,
  )
  assert.equal(await employee.locator('nav button[title="Payroll"]').count(), 0)
  const admin = await login('admin')
  await call(admin, 'mobile/manage', {
    employees: [me.id],
    action: 'Configure',
    shift: 'Portal acceptance shift',
    features: ['Attendance', 'Daily report', 'Expense', 'Leave'],
    permission_minutes: 90,
    geo: { lat: 19.07, lon: 72.87, radius: 100, max_accuracy: 40 },
    geofences: [{ lat: 13.05, lon: 80.24, radius: 140, max_accuracy: 40 }],
  })
  const md = await login('md')
  const director = (await call(md, 'workspace')).user
  const deviceTitle = 'QA assigned laptop ' + suffix
  const createDevice = (owner, title, marker) =>
    call(md, 'records', {
      kind: 'IT assets',
      title,
      owner,
      stage: 'Assigned',
      asset: {
        type: 'Laptop',
        group: 'QA devices',
        tag: 'PORTAL-' + marker + suffix,
      },
    })
  await createDevice(me.id, deviceTitle, 'E')
  await createDevice(director.id, 'QA other employee laptop ' + suffix, 'M')
  if (
    !(await call(employee, 'mobile/payslips')).some(
      (item) => item.month === previousMonth,
    )
  ) {
    const payroll = await call(md, 'records', {
      kind: 'Payroll',
      owner: director.id,
      title: 'QA payroll ' + suffix,
      stage: 'Draft',
    })
    const payrollState = await call(md, 'operations/' + payroll.id)
    await call(md, 'operations/' + payroll.id, {
      action: 'Payroll',
      version: payrollState.version,
      request: crypto.randomUUID(),
      employee: me.id,
      month: previousMonth,
      amount: 100,
      regular: 160,
      overtime: 150,
      allowance: 1000,
      deduction: 200,
      ref: 'Acceptance payslip ' + suffix,
    })
  }
  await employee.reload()
  await employee.getByText(deviceTitle, { exact: true }).waitFor()
  assert.equal(
    await employee
      .getByText('QA other employee laptop ' + suffix, { exact: true })
      .count(),
    0,
  )
  const profiles = await call(employee, 'mobile/assets')
  assert.ok(profiles.some((item) => item.title === deviceTitle))
  assert.ok(
    !profiles.some((item) => item.title.includes('other employee laptop')),
  )
  const slips = await call(employee, 'mobile/payslips')
  assert.ok(slips.length && slips.every((item) => item.employee === me.id))
  await employee
    .locator('#ess-payslips summary')
    .filter({ hasText: previousMonth })
    .click()
  const [file] = await Promise.all([
    employee.waitForEvent('download'),
    locator(employee, 'Download salary slip PDF').click(),
  ])
  await file.saveAs(dir + '/employee-payslip.pdf')
  assert.equal(
    fs
      .readFileSync(dir + '/employee-payslip.pdf')
      .subarray(0, 4)
      .toString(),
    '%PDF',
  )
  console.log(
    'PASS employee landing and restricted pages, assigned-asset isolation and own payslip PDF',
  )

  await locator(employee, 'Punch in').click()
  await locator(employee, 'Break').waitFor()
  const timer = employee.getByRole('timer', {
    name: 'Working time',
    exact: true,
  })
  await employee.waitForFunction(
    () => document.querySelector('.attElapsed')?.textContent !== '00:00:00',
  )
  const firstElapsed = await timer.textContent()
  await employee.reload()
  await locator(employee, 'Break').waitFor()
  assert.ok((await timer.textContent()) >= firstElapsed)
  await employee.evaluate(() => window.scrollTo(0, 0))
  await employee.screenshot({ path: dir + '/attendance-default.png' })
  const secondDevice = await login('employee', {
    viewport: { width: 390, height: 844 },
    geolocation: { latitude: 13.05, longitude: 80.24, accuracy: 12 },
    permissions: ['geolocation'],
  })
  await locator(secondDevice, 'Break').waitFor()
  await secondDevice.getByRole('button', { name: 'Menu', exact: true }).click()
  await secondDevice
    .getByRole('button', { name: 'Sign out', exact: true })
    .click()
  await secondDevice.locator('[name=email]').fill('employee')
  await secondDevice.locator('[name=password]').fill(process.env.TEST_PASS)
  await secondDevice.locator('[name=password]').press('Enter')
  await locator(secondDevice, 'Break').waitFor()

  const checkIn = employee.locator('#ess-attendance time').first()
  const remoteCheckIn = secondDevice.locator('#ess-attendance time').first()
  assert.equal(
    await checkIn.getAttribute('datetime'),
    await remoteCheckIn.getAttribute('datetime'),
  )

  assert.match(
    await employee.locator('.mDial').getAttribute('title'),
    /09:00:00/,
  )
  assert.equal(
    (
      await req(employee, 'mobile/punch', {
        id: crypto.randomUUID(),
        kind: 'Punch in',
      })
    ).status(),
    409,
  )
  await locator(employee, 'Break').click()
  await locator(employee, 'Resume').waitFor()
  const pausedTime = await timer.textContent()
  await employee.waitForTimeout(1200)
  assert.equal(await timer.textContent(), pausedTime)
  await locator(employee, 'Resume').click()
  await locator(employee, 'Punch out').click()
  await employee.waitForFunction(
    () => !document.querySelector('.attPunchIn')?.disabled,
  )
  await secondDevice.evaluate(() => window.dispatchEvent(new Event('focus')))
  await secondDevice.waitForFunction(
    () => document.querySelectorAll('#ess-attendance time').length === 2,
  )
  const finishedTime = await timer.textContent()
  await employee.waitForTimeout(1100)
  assert.equal(await timer.textContent(), finishedTime)
  await employee
    .locator('#ess-calendar summary')
    .filter({ hasText: workDate })
    .filter({ hasText: 'Present' })
    .waitFor()
  const calendar = await call(
    employee,
    'mobile/calendar?month=' + workDate.slice(0, 7),
  )
  assert.ok(
    calendar.some(
      (shift) =>
        shift.day === workDate &&
        shift.location === 'Office' &&
        shift.status === 'Present',
    ),
  )
  console.log(
    'PASS second geofence, default nine-hour target, punch sequence and private attendance calendar',
  )

  const requestTitle = 'QA hourly permission ' + suffix
  await employee.getByLabel('Request type').selectOption('Hourly Permission')
  await employee.getByLabel('Details').fill(requestTitle)
  await employee.getByLabel('From time (IST)').fill('14:00')
  await employee.getByLabel('To time (IST)').fill('15:00')
  await employee
    .getByText('Requested: 60 minutes · Daily limit: 90 minutes')
    .waitFor()
  await locator(employee, 'Submit').click()
  await employee
    .locator('#ess-reports .mRow')
    .filter({ hasText: requestTitle })
    .waitFor()
  const ask = (start, end) =>
    req(employee, 'mobile/report', {
      kind: 'Hourly Permission',
      summary: 'QA conflicting request',
      work_date: workDate,
      start_time: start,
      end_time: end,
    })
  assert.equal((await ask('14:30', '15:30')).status(), 409)
  assert.equal((await ask('15:00', '16:00')).status(), 422)
  await admin.goto(url + '#Employee%20App%20Management')
  const review = admin
    .locator('#ess-reports .mRow')
    .filter({ hasText: requestTitle })
  await locator(admin, 'Approve').count()
  await review.getByRole('button', { name: 'Approve', exact: true }).click()
  await review.getByText(/Approved/).waitFor()
  await employee.reload()
  await employee
    .locator('#ess-reports .mRow')
    .filter({ hasText: requestTitle })
    .getByText(/Approved/)
    .waitFor()
  console.log(
    'PASS hourly permission duration, daily and overlap limits, approval and employee status',
  )

  const dashboard = employee.locator('.essDashboard')
  await dashboard
    .getByRole('heading', { name: 'Welcome, ' + me.name })
    .waitFor()
  await dashboard
    .getByRole('heading', { name: 'Weekly working hours' })
    .waitFor()
  assert.equal(await dashboard.getByRole('listitem').count(), 7)
  assert.equal(
    await dashboard.locator('progress').getAttribute('max'),
    String(540 * 60000),
  )
  await dashboard.getByRole('button', { name: /Assigned assets/ }).waitFor()
  const attendanceMenu = employee.locator('nav .links details').filter({
    has: employee.locator('summary').getByText('Attendance', { exact: true }),
  })
  if ((await attendanceMenu.getAttribute('open')) === null)
    await attendanceMenu.locator('summary').click()
  await attendanceMenu
    .getByRole('button', { name: 'Work From Home', exact: true })
    .click()
  await employee.waitForFunction(
    () =>
      document.querySelector('select[name=kind]')?.value === 'Work From Home',
  )
  const requestMenu = employee.locator('nav .links details').filter({
    has: employee.locator('summary').getByText('My Requests', { exact: true }),
  })
  if ((await requestMenu.getAttribute('open')) === null)
    await requestMenu.locator('summary').click()
  await requestMenu
    .getByRole('button', { name: 'Approved Requests', exact: true })
    .click()
  await employee.waitForFunction(
    () => document.querySelector('#ess-reports select')?.value === 'Approved',
  )
  await employee.evaluate(() => {
    location.hash = 'Employee%20app'
  })
  await dashboard
    .getByRole('heading', { name: 'Today\u2019s attendance' })
    .waitFor()
  await employee
    .getByRole('heading', { name: 'Employee Self-Service', exact: true })
    .waitFor()
  assert.equal(
    await dashboard
      .locator('h2')
      .evaluate((element) => getComputedStyle(element).color),
    'rgb(255, 255, 255)',
  )
  assert.equal(
    await req(employee, 'mobile/punch', {
      id: crypto.randomUUID(),
      kind: 'Punch in',
      work_mode: 'Customer Site',
    }).then((result) => result.status()),
    403,
  )
  await call(employee, 'mobile/report', {
    kind: 'Work From Home',
    summary: 'Approved attendance widget test',
    work_date: workDate,
  })
  const wfh = (await call(admin, 'mobile/manage')).reports.find(
    (report) =>
      report.employee === me.id &&
      report.summary === 'Approved attendance widget test',
  )
  assert.ok(wfh)
  await call(admin, 'mobile/manage/review', {
    id: wfh.id,
    kind: 'reports',
    result: 'Approved',
  })
  const hr = await login('hrmanager')
  assert.equal((await req(employee, 'mobile/policy')).status(), 403)
  await hr.goto(url + '#Attendance%20policy')
  const minutes = hr.getByLabel('Required working minutes per shift')
  assert.equal(await minutes.inputValue(), '540')
  await minutes.fill('1')
  await locator(hr, 'Save attendance policy').click()
  await hr.getByText('Changes saved.', { exact: true }).waitFor()
  assert.equal((await call(hr, 'mobile/policy')).minutes, 1)
  assert.equal(
    await dashboard.locator('progress').getAttribute('max'),
    String(540 * 60000),
  )
  const punchId = crypto.randomUUID()
  const pair = await Promise.all([
    req(employee, 'mobile/punch', {
      id: punchId,
      kind: 'Punch in',
      work_mode: 'Work From Home',
    }),
    req(secondDevice, 'mobile/punch', {
      id: crypto.randomUUID(),
      kind: 'Punch in',
      work_mode: 'Work From Home',
    }),
  ])
  assert.deepEqual(pair.map((response) => response.status()).sort(), [200, 409])
  await employee.reload()
  const attendance = employee.locator('#ess-attendance')
  await attendance.getByText('Out of Office', { exact: true }).waitFor()
  await attendance.getByText('Present', { exact: true }).waitFor()
  await attendance.getByText('Work From Home', { exact: true }).waitFor()
  assert.equal(
    await attendance.locator('progress').getAttribute('max'),
    '60000',
  )
  console.log(
    'PASS refresh and fresh login restoration, cross-device checkout, concurrent punches, HR target and approved outside work',
  )
  await employee.setViewportSize({ width: 820, height: 1024 })
  assert.ok(
    await employee.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  )
  await employee.evaluate(() => window.scrollTo(0, 0))
  await employee.screenshot({ path: dir + '/tablet.png' })
  await employee.setViewportSize({ width: 1440, height: 950 })
  await employee.evaluate(() => window.scrollTo(0, 0))
  await employee.screenshot({ path: dir + '/desktop.png' })
  await employee.setViewportSize({ width: 390, height: 844 })
  await employee.evaluate(() => window.scrollTo(0, 0))
  const bottom = employee.getByRole('navigation', {
    name: 'Employee portal sections',
  })
  await bottom.waitFor()
  assert.deepEqual(
    (await bottom.getByRole('button').allTextContents()).map((value) =>
      value.trim(),
    ),
    ['Home', 'Attendance', 'Requests', 'Tasks', 'Profile'],
  )
  assert.ok(
    await employee.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  )
  await employee.screenshot({ path: dir + '/mobile.png' })
  await employee
    .getByRole('timer', { name: 'Overtime', exact: true })
    .waitFor({ timeout: 75000 })
  assert.equal(
    await attendance.locator('.attDial').getAttribute('data-achieved'),
    'true',
  )
  await employee.evaluate(() => window.scrollTo(0, 0))
  await employee.screenshot({ path: dir + '/attendance-overtime.png' })
  await locator(employee, 'Punch out').click()
  await employee.waitForFunction(
    () => !document.querySelector('.attPunchIn')?.disabled,
  )
  for (const mode of ['Remote Work', 'Customer Site']) {
    const summary = 'QA authorized ' + mode + ' ' + suffix
    await call(employee, 'mobile/report', { kind: mode, summary, work_date: workDate })
    const report = (await call(admin,'mobile/manage')).reports.find(
      (entry) => entry.employee === me.id && entry.summary === summary,
    )
    assert.ok(report)
    await call(admin,'mobile/manage/review',{ id: report.id, kind: 'reports', result: 'Approved' })
    await employee.reload()
    await attendance.getByLabel('Work location for check-in').selectOption(mode)
    await locator(employee, 'Punch in').click()
    await attendance.getByText('Out of Office', { exact: true }).waitFor()
    await attendance.getByText(mode, { exact: true }).waitFor()
    await locator(employee,'Punch out').click()
    await employee.waitForFunction(() => !document.querySelector('.attPunchIn')?.disabled)
  }
  const outside = await req(employee, 'mobile/punch', {
    id: crypto.randomUUID(),
    kind: 'Punch in',
    lat: 0,
    lon: 0,
    accuracy: 8,
  })
  assert.equal(outside.status(), 200)
  assert.equal((await outside.json()).status, 'Pending')
  await employee.reload()
  await attendance.getByText('Pending review', { exact: true }).waitFor()
  assert.equal(await timer.textContent(), '00:00:00')
  console.log('PASS overtime, approved remote and customer site punches, and office geofence pending review')
  assert.deepEqual(errors, [])
  console.log(
    'PASS desktop and 390px employee layout with all five mobile navigation actions',
  )
} catch (error) {
  for (const [index, page] of roles.entries()) {
    console.error(page.url(), await page.getByRole('alert').allTextContents())
    await page
      .screenshot({ path: dir + '/failure-' + index + '.png' })
      .catch(() => {})
  }
  throw error
} finally {
  await browser.close()
}
