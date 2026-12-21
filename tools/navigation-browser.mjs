// Acceptance test for tools.isolated_pg laya-demo with QA_NAVIGATION=QA_ITSM=1.
// Only the isolated .local/nav-dist build on this test port. Never use production credentials.
import { chromium } from 'playwright'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const team = process.env.QA_NAV_TEAM === '1'
const base =
  'http://127.0.0.1:' + (team ? 18812 : 18811) + '/org/layatech-demo/login'
const pwd = process.env.LAYA_DEMO_PASSWORD
assert.ok(pwd && fs.existsSync('.local/nav-dist/index.html'))
const out = team ? '.local/nav-evidence/team' : '.local/nav-evidence'
fs.mkdirSync(out, { recursive: true })
const roles =
  'assetmanager md employee admin platform customer vendor ceo cto gm hrmanager hr salesmanager sales presales bdm technicalmanager projectmanager servicemanager support sysadmin networkengineer cloudengineer developer financemanager accountant procurement inventory warehouse auditor'.split(
    ' ',
  )
const browser = await chromium.launch({ channel: 'chrome' })
const tests = process.argv.slice(2)
const all = tests.length === 0
const queue = all ? roles : tests
let failures = 0
async function test(alias) {
  assert(roles.includes(alias))
  let role = alias
  const errors = [],
    routes = [],
    layouts = [],
    inventory = []
  const p = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    extraHTTPHeaders: { 'x-laya': 'web' },
  })
  p.setDefaultTimeout(6500)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('response', (r) => {
    if (r.status() >= 400 && r.status() !== 401)
      errors.push(r.status() + ' ' + r.url().split('/api/v1/').pop())
  })
  const button = (name) => p.getByRole('button', { name, exact: true })
  const links = p.locator('.mainLinks')
  const rail = p.locator('.content > .moduleRail .moduleLinks')
  const shot = async (name) =>
    p.screenshot({ path: out + '/' + alias + '-' + name + '.png' })
  const go = async (hash) => {
    await p.goto(base + '#' + hash)
    await p.waitForFunction((h) => location.hash === '#' + h, hash)
  }
  async function observe(main, tab) {
    await p.evaluate(
      () =>
        new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        ),
    )
    const state = await p.evaluate(() => ({
      hash: location.hash,
      active: document.querySelector('.mainLinks [aria-current]')?.textContent,
      title: document.querySelector('.content h1,.pBody h1,.partnerPortal h2')
        ?.textContent,
      overflow: document.documentElement.scrollWidth - innerWidth,
      error: document.querySelector('[role=alert]')?.innerText,
    }))
    if (tab && !tab.includes(' / ')) {
      const current = await rail
        .locator('button[aria-current=page]')
        .allTextContents()
      if (current.length !== 1 || current[0] !== tab)
        errors.push(
          'Inactive tab ' + state.hash + ' expected ' + tab + ' got ' + current,
        )
    }
    if (process.env.CHECK_WIDTHS === '1' && p.viewportSize().width === 1440) {
      state.widths = {}
      for (const width of [820, 390]) {
        await p.setViewportSize({ width, height: 880 })
        const n = await p.evaluate(
          () =>
            new Promise((r) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() =>
                  r(document.documentElement.scrollWidth - innerWidth),
                ),
              ),
            ),
        )
        state.widths[width] = n
        if (n > 2) {
          if (!errors.length) await shot('overflow-' + width)
          errors.push('Overflow ' + width + ' ' + state.hash + ' ' + n)
        }
      }
      await p.setViewportSize({ width: 1440, height: 900 })
    }
    routes.push({ main, tab, ...state })
    if (
      state.overflow > 2 ||
      !state.title ||
      state.error ||
      state.active !== main
    )
      errors.push(JSON.stringify({ main, tab, ...state }))
  }
  async function children(main, tab) {
    if (['Role management', 'Roles & Permissions'].includes(tab))
      await p.locator('.accessPanel .moduleLinks').waitFor()
    if (tab === 'Company settings')
      await p.locator('.moduleLinks[aria-label="Company settings"]').waitFor()
    const sections = p
      .locator('.moduleLinks')
      .filter({ hasNot: p.locator('.unavailable') })
    for (const group of await sections.all()) {
      if (
        await group.evaluate((e) =>
          e.parentElement.parentElement.classList.contains('content'),
        )
      )
        continue
      const label = await group.getAttribute('aria-label')
      if (
        !['Company settings', 'Access management', 'My Assets'].includes(label)
      )
        continue
      for (const name of await group
        .locator('button:enabled')
        .allTextContents()) {
        await group.getByRole('button', { name, exact: true }).click()
        await observe(main, [tab, label, name].filter(Boolean).join(' / '))
      }
    }
  }
  async function visitMenus() {
    const inside =
      (await links.getAttribute('aria-label')) === 'IT Asset Management'
    const names = await links.getByRole('button').allTextContents()
    assert(names.length)
    for (const name of names) {
      const nav = links.getByRole('button', { name, exact: true })
      await nav.click()
      await p.evaluate(
        () =>
          new Promise((r) =>
            requestAnimationFrame(() => requestAnimationFrame(r)),
          ),
      )
      if (
        !inside &&
        (await links.getAttribute('aria-label')) === 'IT Asset Management'
      ) {
        routes.push({
          main: name,
          tab: '',
          hash: '#IT%20assets',
          title: 'IT workspace',
        })
        await p.goBack()
        await nav.waitFor()
        continue
      }
      const tabs = await rail.locator('button:enabled').allTextContents()
      if (!tabs.length) {
        await observe(name, '')
        await children(name, '')
        continue
      }
      for (const t of tabs) {
        const link = rail.getByRole('button', { name: t, exact: true })
        assert.equal(await link.count(), 1, 'Missing tab ' + name + ' / ' + t)
        await link.click()
        if (
          !inside &&
          (await links.getAttribute('aria-label')) === 'IT Asset Management'
        ) {
          routes.push({
            main: name,
            tab: t,
            hash: '#IT%20assets',
            title: 'IT workspace',
          })
          await p.goBack()
          await links.getByRole('button', { name, exact: true }).waitFor()
          continue
        }
        await observe(name, t)
        await children(name, t)
        if (await p.locator('dialog[open]').count())
          await p.keyboard.press('Escape')
      }
    }
  }
  try {
    await p.goto(base)
    if (alias === 'platform')
      await button('Platform administrator login').first().click()
    await p
      .locator('[name=email]')
      .fill(alias === 'platform' ? 'superadmin@example.invalid' : alias)
    await p.locator('[name=password]').fill(pwd)
    await button('Sign in').click()
    await links.waitFor({ timeout: 14000 })
    await shot('home')
    for (const width of [820, 390]) {
      await p.setViewportSize({ width, height: 880 })
      await p.evaluate(
        () =>
          new Promise((r) =>
            requestAnimationFrame(() => requestAnimationFrame(r)),
          ),
      )
      const overflow = await p.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      )
      if (overflow > 2) {
        errors.push('Home overflow ' + width + ' ' + overflow)
        await shot('width-failure-' + width)
      }
      const drawer = await button('Menu').first().isVisible()
      if (drawer) {
        await button('Menu').first().click()
        await links.waitFor()
        await p.keyboard.press('Escape')
      }
      layouts.push({ width, overflow, drawer })
    }
    await p.setViewportSize({ width: 1440, height: 900 })
    const workspace =
      alias === 'platform'
        ? null
        : await (
            await p.request.get(
              '/api/v1/workspace'.replace(
                '/api',
                new URL(base).origin + '/api',
              ),
            )
          ).json()
    role =
      workspace?.user?.role ||
      (alias === 'platform' ? 'Platform Administrator' : alias)
    if (alias !== 'assetmanager') await visitMenus()
    if (workspace?.assetWorkspace && !workspace.employeePortalOnly) {
      await go('it/inventory/all-assets')
      await p.locator('.assetSheet').waitFor()
      await shot('inventory')
      const items = await links.getByRole('button').allTextContents()
      inventory.push(...items)
      assert(items.includes('Asset Inventory'))
      assert.equal(new Set(items).size, items.length)
      if (alias === 'md') assert.equal(items.length, 30)
      await visitMenus()
      if (alias === 'assetmanager') {
        await go('it/inventory/all-assets')
        await p.locator('.assetSheet').waitFor()
        const tabs = rail.getByRole('button')
        await tabs.first().focus()
        await p.keyboard.press('End')
        assert.equal(
          await tabs.last().evaluate((el) => el === document.activeElement),
          true,
        )
        await p.keyboard.press('Home')
        await p.keyboard.press('ArrowRight')
        await p.keyboard.press('Enter')
        await p.waitForURL(/it\/inventory\/available$/)
        await p.reload()
        await p
          .locator('.moduleLinks [aria-current]')
          .filter({ hasText: 'Available' })
          .waitFor()
        await p.goBack()
        await p.waitForURL(/it\/inventory\/all-assets$/)
        await p.goForward()
        await p.waitForURL(/it\/inventory\/available$/)
        await p
          .getByRole('button', { name: 'Add New Asset', exact: true })
          .click()
        await p.waitForURL(/#asset-new$/)
        await p.locator('.apSections').waitFor()
        await shot('add')
        await p.goBack()
        await p.locator('.assetSheet').waitFor()
        for (const width of [820, 390]) {
          await p.setViewportSize({ width, height: 880 })
          await observe('Asset Inventory', 'Available')
          await shot('width-' + width)
          if (await button('Menu').isVisible()) {
            await button('Menu').click()
            await shot('drawer-' + width)
            await p.keyboard.press('Escape')
          }
        }
      }
    }
    if (alias === 'employee') {
      await go('menu/ess-assets-overview')
      await p.getByRole('heading', { name: 'My Assets', exact: true }).waitFor()
      await shot('mine')
      assert(
        !(await links.getByRole('button', { name: 'Asset Inventory' }).count()),
      )
    }
  } catch (e) {
    errors.push(e.message.slice(0, 320))
    await shot('error').catch(() => {})
  } finally {
    await p.close()
    const info = {
      alias,
      role,
      layouts,
      inventory,
      routes,
      errors: [...new Set(errors)],
    }
    fs.writeFileSync(out + '/' + alias + '.json', JSON.stringify(info, null, 2))
    console.log(
      alias,
      routes.length,
      'pages',
      info.errors.length,
      'issues',
      info.errors.slice(0, 2),
    )
    if (errors.length) failures++
  }
}
try {
  const pending = [...queue]
  const worker = async () => {
    while (pending.length) await test(pending.shift())
  }
  await Promise.all([worker(), worker()])
} finally {
  await browser.close()
}
if (failures) process.exitCode = 1
