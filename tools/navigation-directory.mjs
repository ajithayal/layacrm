// Check each distinct published directory entry once, using isolated role profiles.
import { chromium } from 'playwright'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const team = process.env.QA_NAV_TEAM === '1'
const extra = process.env.QA_NAV_EXTRA === '1'
const out = '.local/nav-evidence' + (team ? '/team' : extra ? '/extra' : '')
fs.mkdirSync(out, { recursive: true })
const base =
  'http://127.0.0.1:' + (team ? 18812 : 18811) + '/org/layatech-demo/login'
const password = process.env.LAYA_DEMO_PASSWORD
assert(password && fs.existsSync('.local/nav-dist/index.html'))
const browser = await chromium.launch({ channel: 'chrome' })
const catalog = JSON.parse(fs.readFileSync('src/menuInventory.json', 'utf8'))
const checks = [],
  errors = [],
  seen = new Set(
    extra
      ? JSON.parse(
          fs.readFileSync('.local/nav-evidence/directory-checks.json', 'utf8'),
        ).checks.map((c) => c.id)
      : [],
  )
try {
  for (const alias of team
    ? ['servicemanager']
    : extra
      ? [
          'hrmanager',
          'hr',
          'procurement',
          'servicemanager',
          'projectmanager',
          'financemanager',
          'developer',
          'sales',
          'inventory',
          'customer',
          'vendor',
        ]
      : [
          'platform',
          'md',
          'admin',
          'ceo',
          'gm',
          'salesmanager',
          'support',
          'assetmanager',
        ]) {
    const p = await browser.newPage({ viewport: { width: 1440, height: 960 } })
    p.on('pageerror', (e) => errors.push([alias, e.message]))
    p.on('response', (r) => {
      if (r.status() >= 400 && r.status() !== 401)
        errors.push([alias, r.status(), r.url().split('/api/v1/').pop()])
    })
    p.setDefaultTimeout(9000)
    try {
      const platform = alias === 'platform'
      await p.goto(base)
      if (platform)
        await p
          .getByText('Platform administrator login', { exact: true })
          .first()
          .click()
      await p
        .locator('[name=email]')
        .fill(platform ? 'superadmin@example.invalid' : alias)
      await p.locator('[name=password]').fill(password)
      await p.getByRole('button', { name: 'Sign in', exact: true }).click()
      await p.locator('.mainLinks').waitFor({ timeout: 22000 })
      if (['customer', 'vendor'].includes(alias)) {
        const group = catalog.find(
          (g) => g.id === (alias === 'customer' ? 'c05' : 'c06'),
        )
        for (const item of group.items.filter((i) => i.route)) {
          const id = item.id
          await p.goto(base + '#menu/' + id)
          await p.locator('.partnerPortal h2').waitFor()
          await p.evaluate(
            () =>
              new Promise((r) =>
                requestAnimationFrame(() => requestAnimationFrame(r)),
              ),
          )
          const heading = await p
            .locator('.partnerPortal h2')
            .first()
            .innerText()
          const menu = await p
            .locator('.mainLinks [aria-current]')
            .textContent()
          const target = group.items.find((i) => i.route?.[0] === item.route[0])
          if (item.route[0] === '@request') {
            assert(
              await p.locator('.partnerPortal input[name=subject]').isVisible(),
            )
          } else assert.equal(menu, target.label)
          checks.push({
            alias,
            id,
            group: group.name,
            label: item.label,
            hash: new URL(p.url()).hash,
            heading,
            menu,
          })
        }
        continue
      }
      const load = async () => {
        await p.goto(
          base +
            (platform ? '#platform/Menu%20directory' : '#Menu%20directory'),
        )
        await p.locator('.menuEntries').first().waitFor()
      }
      await load()
      const links = p.locator('.menuEntries button')
      const labels = await links.evaluateAll((nodes) =>
        nodes.map((el) => [
          el.closest('section').querySelector('h2').textContent,
          el.textContent,
        ]),
      )
      for (const [i, [group, label]] of labels.entries()) {
        const entry = catalog
          .find((g) => g.name === group)
          ?.items.find((item) => item.label === label)
        const id = entry?.id || group + '/' + label
        if (seen.has(id)) continue
        seen.add(id)
        await load()
        assert.equal(await links.nth(i).textContent(), label)
        await links.nth(i).click()
        try {
          await p.waitForFunction(
            (h) => location.hash !== h,
            platform ? '#platform/Menu%20directory' : '#Menu%20directory',
            { timeout: 1400 },
          )
        } catch (e) {
          console.log('No navigation', alias, id, label, p.url())
          await p.screenshot({
            path: out + '/directory-' + alias + '-error.png',
          })
          errors.push([alias, id, 'No route change'])
          continue
        }
        await p
          .locator('.menuEntries')
          .first()
          .waitFor({ state: 'hidden', timeout: 2500 })
          .catch((e) => {
            console.log('still directory', alias, id, p.url())
            throw e
          })
        await p.locator('.content h1,.pBody h1').first().waitFor()
        await p.evaluate(
          () =>
            new Promise((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(resolve)),
            ),
        )
        const result = await p.evaluate(() => ({
          hash: location.hash,
          heading: document.querySelector('.content h1,.pBody h1')?.textContent,
          menu: document.querySelector('.mainLinks [aria-current]')
            ?.textContent,
          error: document.querySelector('[role=alert]')?.innerText,
        }))
        if (!result.hash || result.error || !result.menu || !result.heading)
          errors.push([alias, id, result])
        checks.push({ alias, id, group, label, ...result })
      }
      console.log(
        alias,
        labels.length,
        'available,',
        checks.length,
        'distinct targets checked',
      )
    } catch (e) {
      errors.push([alias, e.message.slice(0, 240)])
    } finally {
      await p.close()
    }
  }
} finally {
  await browser.close()
  fs.writeFileSync(
    out + '/directory-checks.json',
    JSON.stringify({ checks, errors }, null, 2),
  )
  console.log(
    checks.length,
    'checks',
    errors.length,
    'issues',
    JSON.stringify(errors.slice(0, 5)),
  )
  if (errors.length) process.exitCode = 1
}
