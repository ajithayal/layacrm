import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { audit } from './audit.mjs'
import fs from 'node:fs'
const mode = process.argv[2] || 'after'
const browser = await chromium.launch({ channel: 'chrome' }),
  p = await browser.newPage({ viewport: { width: 1440, height: 900 } }),
  log = [],
  checks = audit(p, 'tenant-' + mode)
const url = 'http://127.0.0.1:18766/',
  password = 'tenant-test-only',
  email = 'fixture@example.org'
p.setDefaultTimeout(10000)
const shot = async (n) => {
  await p.waitForTimeout(200)
  await checks.scan(n)
  await p.screenshot({
    path: 'docs/visual/' + mode + '-' + n + '.jpg',
    animations: 'disabled',
  })
  log.push([
    n,
    await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ])
  if (mode === 'after') {
    for (const [width, height] of [
      [1920, 1080],
      [1366, 768],
      [1024, 768],
      [768, 1024],
      [390, 844],
      [360, 800],
    ]) {
      await p.setViewportSize({ width, height })
      await checks.scan(n)
      log.push([
        n + '-' + width,
        await p.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        ),
      ])
    }
    await p.setViewportSize({ width: 1440, height: 900 })
  }
}
const click = (name) => p.getByRole('button', { name, exact: true }).click()
const post = async (path, data) => {
  let r = await p.request.post(url + 'api/v1/' + path, {
    headers: { 'X-Laya': 'web' },
    data,
  })
  if (!r.ok()) throw Error(path + r.status())
  return r.json()
}
try {
  if (mode === 'after') {
    await p.goto(url)
    await click('Create new organization')
    await p.locator('[name=key]').waitFor()
    assert.equal(await p.locator('[name=token]').count(), 0)
    await click('Back to sign in')
    await click('Platform administrator login')
    await click('First-time setup')
    await shot('bootstrap')
    await p.fill('[name=key]', process.env.CRM_BOOTSTRAP)
    await p.fill('[name=email]', email)
    await p.fill('[name=password]', password)
    await click('Create platform administrator')
    await p.getByText('Platform initialized. Sign in to continue.').waitFor()
  } else {
    await post('platform/bootstrap', {
      email,
      password,
      key: process.env.CRM_BOOTSTRAP,
    })
  }
  await p.goto(url)
  await p.locator('.platformLink').waitFor()
  await shot('tenant-login')
  for (const [name, view] of [
    ['Find workspace', 'discover'],
    ['Privacy', 'privacy'],
    ['Terms of use', 'terms'],
    ['Help & support', 'help'],
  ]) {
    await click(name)
    await shot(view)
    await click('Back to sign in')
  }
  await click('Platform administrator login')
  await shot('platform-login')
  await p.fill('[name=email]', email)
  await p.fill('[name=password]', password)
  await p.press('[name=password]', 'Enter')
  if (mode === 'after') {
    await p.locator('.pKPIs').waitFor()
    await shot('platform-overview')
    await click('Email Manager')
    await shot('email-manager')
    await click('Invitations')
  }
  await p.getByText('Workspace directory').waitFor()
  await shot('platform')
  if (mode === 'before') await post('platform/invite', { name: 'Example Company' })
  await p.getByRole('button', { name: 'Sign out', exact: true }).first().click()
  await click('Create new organization')
  if (mode === 'after') {
    await p.locator('[name=name]').waitFor()
    assert.equal(await p.locator('[name=token]').count(), 0)
    await shot('organization')
    await p.fill('[name=name]', 'Example Company')
    await click('Send code')
    await p.locator('[name=token]').waitFor()
    assert.equal(await p.locator('[name=name]').count(), 0)
    await click('Change name or resend code')
    assert.equal(await p.inputValue('[name=name]'), 'Example Company')
    await click('I already have a code')
  }
  const { token, to } = JSON.parse(fs.readFileSync(process.env.QA_CAPTURE, 'utf8'))
  assert.ok(token && !(await p.locator('body').innerText()).includes(token))
  await shot('invite')
  if (mode === 'after') {
    let submissions = 0
    p.on('request', (r) => {
      if (r.url().endsWith('/registration/open')) submissions++
    })
    await p.fill('[name=token]', email)
    await click('Continue setup')
    await p.getByRole('alert').filter({ hasText: 'email address' }).waitFor()
    assert.equal(submissions, 0)
    await p.fill('[name=token]', '  ' + token + '  ')
    await p.getByRole('alert').waitFor({ state: 'hidden' })
  } else await p.fill('[name=token]', token)
  await p.press('[name=token]', 'Enter')
  for (let step = 1; step <= 8; step++) {
    await p.getByText('Step ' + step + ' of 8').waitFor()
    for (let [i, input] of (
      await p.locator('.wizard input[required]').all()
    ).entries()) {
      const type = await input.getAttribute('type')
      if (type === 'checkbox') await input.check()
      else if (!(await input.inputValue()))
        await input.fill(
          type === 'password'
            ? password
            : type === 'email'
              ? email
              : step === 2
                ? 'workspaceqa'
                : step === 5
                  ? ['Test', 'User', 'testuser'][i]
                  : 'Example Company',
        )
    }
    await shot('setup-' + step)
    await p.locator('.wizardActions .primary').click()
  }
  await p.locator(mode === 'before' ? '.signin' : '.completion').waitFor()
  await shot('success')
  if (mode !== 'before') await click('Continue to sign in')
  await p.fill('[name=email]', to)
  await p.fill('[name=password]', password)
  await p.press('[name=password]', 'Enter')
  await p.locator('nav').waitFor()
  await p.locator('.company .tabs').waitFor()
  await shot('Company settings')
  for (const tab of await p.locator('.company .tabs button').all()) {
    await tab.click()
    await shot('company-' + (await tab.innerText()))
  }
  if (mode === 'after') {
    await click('Branches')
    for (const [i, input] of (
      await p.locator('.company input[required]').all()
    ).entries())
      await input.fill(i ? 'West' : 'W01')
    const save = async () => {
      const result = p.waitForResponse(
        (r) => r.url().endsWith('/company') && r.request().method() === 'PUT',
      )
      await click('Save settings')
      if (!(await result).ok()) throw Error('Company save failed')
      await p.locator('.company button.primary:enabled').waitFor()
      await p.waitForTimeout(500)
    }
    await save()
    await click('Departments')
    await p.fill('.company input[required]', 'Field operations')
    await save()
    await p.reload()
    await click('Departments')
    await p.getByText('Field operations', { exact: true }).waitFor()
    await click('Branches')
    await p.locator('.company .line').filter({ hasText: 'W01' }).waitFor()
    console.log('Branch and department persisted')
    for (const button of await p.locator('nav .links button').all()) {
      const title = await button.getAttribute('title')
      if (title === 'Company settings') continue
      checks.mark(title)
      await button.click()
      await shot('admin-' + title)
    }
  }
} catch (e) {
  console.error(
    await p
      .locator('[role=alert], :invalid:not(form)')
      .evaluateAll((els) =>
        els.map((el) => el.validationMessage || el.innerText),
      ),
  )
  throw e
} finally {
  fs.writeFileSync(
    'docs/visual/' + mode + '-tenant-checks.json',
    JSON.stringify(log),
  )
  checks.save()
  await browser.close()
}
