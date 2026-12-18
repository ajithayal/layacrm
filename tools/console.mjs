import { chromium } from 'playwright'
import fs from 'node:fs'
const mode = process.argv[2] || 'after',
  out = 'docs/visual/' + mode + '-',
  browser = await chromium.launch({ channel: 'chrome' }),
  log = []
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  p.setDefaultTimeout(10000)
  p.on('pageerror', (e) => log.push(e.message))
  p.on('console', (m) => {
    if (m.type() === 'error') log.push(m.text())
  })
  const shot = async (n) => {
    await p.waitForTimeout(250)
    await p.screenshot({
      path: out + n + '.jpg',
      animations: 'disabled',
      style: '*{transition:none!important} time{visibility:hidden}',
    })
    log.push([
      n,
      await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ])
  }
  await p.goto('http://127.0.0.1:18765/')
  await p.locator('[name=email]').waitFor()
  await shot('login')
  async function login(i) {
    await p.fill('[name=email]', 'test' + i + '@example.org')
    await p.fill('[name=password]', 'test-browser-only')
    await p.press('[name=password]', 'Enter')
    await p.locator('nav').waitFor()
  }
  await login(0)
  const req = async (url, data) => {
    const r = await p.request.fetch('http://127.0.0.1:18765/api/v1/' + url, {
      headers: { 'X-Laya': 'web' },
      method: data ? 'POST' : 'GET',
      data,
    })
    if (!r.ok()) throw Error(await r.text())
    return r.json()
  }
  if (!(await req('workspace')).records.length) {
    for (let [i, stage] of [
      'Done',
      'Open',
      'In progress',
      'Open',
      'Done',
      'Open',
      'In progress',
      'Open',
      'Done',
      'Open',
      'Open',
      'In progress',
    ].entries()) {
      await req('records', {
        title: [
          'Review project milestones',
          'Confirm delivery schedule',
          'Prepare monthly report',
          'Review customer feedback',
        ][i % 4],
        kind: 'Tasks',
        owner: 1,
        stage,
        due: '2026-12-' + (15 + i),
      })
    }
    for (let [i, stage] of [
      'New',
      'Qualified',
      'Won',
      'New',
      'Proposal',
    ].entries())
      await req('records', {
        title: 'Opportunity ' + (i + 1),
        kind: 'Leads',
        owner: 1,
        amount: 5000 * (i + 1),
        stage,
      })
    await p.reload()
    await p.locator('nav').waitFor()
  }
  const nav = (n) => p.locator('nav button[title="' + n + '"]').click()
  for (let n of await p
    .locator('nav button[title]')
    .evaluateAll((els) =>
      els.map((e) => e.title).filter((n) => n !== 'Sign out'),
    )) {
    await nav(n)
    await shot(n)
    if (n === 'Coordination') {
      await p.setViewportSize({ width: 360, height: 800 })
      await shot('coordination-mobile')
      await p.setViewportSize({ width: 1440, height: 900 })
    }
  }
  await nav('Dashboard')
  for (let [width, height] of [
    [1920, 1080],
    [1440, 900],
    [1366, 768],
    [1024, 768],
    [768, 1024],
    [390, 844],
    [360, 800],
  ]) {
    await p.setViewportSize({ width, height })
    await shot('dashboard-' + width)
  }
  await p.getByLabel('Menu', { exact: true }).click()
  await nav('Tasks')
  await shot('mobile-tasks')
  await p.setViewportSize({ width: 1440, height: 900 })
  await p.locator('.heading .primary').click()
  await shot('editor')
  await p.keyboard.press('Escape')
  await p.reload()
  await p.locator('nav').waitFor()
  for (let i = 1; i < 6; i++) {
    await p.locator('nav [title="Sign out"]').click()
    await login(i)
    await shot('role-' + i)
    for (const [width, height] of [
      [1920, 1080],
      [1366, 768],
      [1024, 768],
      [768, 1024],
      [390, 844],
      [360, 800],
    ]) {
      await p.setViewportSize({ width, height })
      const overflow = await p.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      )
      log.push(['role-' + i + '-' + width, overflow])
      if (width === 360)
        await p.screenshot({
          path: out + 'role-' + i + '-mobile.jpg',
          animations: 'disabled',
        })
    }
    await p.setViewportSize({ width: 1440, height: 900 })
    log.push(await p.locator('nav').innerText())
  }
} finally {
  fs.writeFileSync(out + 'checks.json', JSON.stringify(log, null, 2))
  await browser.close()
}
