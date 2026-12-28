// Only run through tenant_fixture against disposable records.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const base = 'http://127.0.0.1:18831/org/layatech-demo/login'
assert(process.env.QA_QR_STUDIO === '1' && process.env.TEST_PASS)
const out = '.local/qr-proof/'
fs.mkdirSync(out, { recursive: true })
const b = await chromium.launch({ channel: 'chrome' })
const p = await b.newPage({ viewport: { width: 1440, height: 980 } })
p.setDefaultTimeout(9000)
let errors = []
p.on('pageerror', (e) => errors.push(e.message.slice(0, 140)))
p.on('response', (r) => {
  if (r.status() >= 400 && r.status() !== 401)
    console.log('HTTP', r.status(), new URL(r.url()).pathname)
})
p.on('dialog', (d) => d.accept())
const button = (name) =>
  p.getByRole('button', { name, exact: true }).filter({ visible: true }).first()
const click = (name) => button(name).click()
const screen = async (name) => {
  await p.evaluate(() => document.fonts.ready)
  await p.screenshot({ path: out + name + '.png', animations: 'disabled' })
  console.log('PASS', name)
}
const tab = async (key) => {
  await p.goto(base + '#it/qr/' + key)
  await p.locator('.centerPage').waitFor()
  await p.evaluate(() => window.scrollTo(0, 0))
}
async function layouts(name) {
  for (const width of [1440, 820, 390]) {
    await p.setViewportSize({ width, height: 980 })
    await screen(name + width)
    const excess = await p.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    )
    assert(excess < 3, 'overflow ' + excess)
  }
  await p.setViewportSize({ width: 1440, height: 980 })
}
try {
  await p.goto(base)
  await p.fill('[name=email]', 'assetmanager')
  await p.fill('[name=password]', process.env.TEST_PASS)
  await click('Sign in')
  await p.locator('.mainLinks').waitFor({ timeout: 25000 })
  await tab('qr-dashboard')
  await p.getByText('QR coverage').waitFor()
  await screen('overview')
  await tab('qr-code-designer')
  await click('Property label')
  await p.getByText('QR verified', { exact: true }).first().waitFor()
  await layouts('designer')
  await p
    .locator('.qrChoices')
    .getByText('Device name', { exact: true })
    .or(p.locator('.qrChoices').getByText('Asset name', { exact: true }))
    .first()
    .click()
  await p
    .locator('.labelParts')
    .getByText('Serial number', { exact: true })
    .click()
  await p.getByLabel('Template name', { exact: true }).fill('QA Property')
  const saved = p.waitForResponse(
    (r) => r.url().endsWith('assets/config') && r.request().method() === 'PUT',
  )
  await click('Save template')
  assert.equal((await saved).status(), 200)
  await tab('qr-templates')
  await p.reload()
  await p.getByText(/QA Property · v1/).waitFor()
  await layouts('templates')
  async function saveClick(name) {
    const response = p.waitForResponse(
      (r) =>
        r.url().endsWith('assets/config') && r.request().method() === 'PUT',
    )
    await click(name)
    assert.equal((await response).status(), 200)
  }
  await saveClick('Archive')
  await saveClick('Restore')
  await p.locator('.qrTools:visible select').first().selectOption('Monitor')
  await saveClick('Set category default')
  await tab('qr-code-designer')
  await p.locator('.qrTools:visible select').first().selectOption('QA Property')
  await p.getByLabel('Description', { exact: true }).fill('QA revision')
  await saveClick('Save template')
  await tab('qr-templates')
  await p.getByText(/QA Property · v4/).waitFor()
  console.log('PASS archive restore default and revision')
  await tab('qr-assignment')
  await p.locator('.qrTools:visible select').first().selectOption('QA Property')
  const applied = p.waitForResponse((r) => r.url().endsWith('qr/assign'))
  await click('Apply to selected')
  assert.equal((await applied).status(), 200)
  await p
    .getByText('QA Property', { exact: true })
    .filter({ visible: true })
    .first()
    .waitFor()
  await screen('assignment')
  await tab('bulk-qr-generator')
  await button('Verify QR scans').click()
  await p
    .getByText(/verified against their contents/)
    .first()
    .waitFor()
  await layouts('bulk')
  await tab('qr-print-center')
  await button('Download PDF').waitFor()
  const pdf = p.waitForEvent('download')
  await click('Download PDF')
  await (await pdf).saveAs(out + 'label.pdf')
  await layouts('print')
  const cal = p.waitForEvent('download')
  await click('Calibration PDF')
  await (await cal).saveAs(out + 'calibration.pdf')
  // Exercise the print path without sending anything to an operating-system printer.
  await p.evaluate(() => {
    const original = document.createElement.bind(document)
    document.createElement = (...args) => {
      const el = original(...args)
      if (args[0] === 'iframe') {
        const insert = document.body.appendChild.bind(document.body)
        document.body.appendChild = (node) => {
          const result = insert(node)
          if (node === el)
            node.contentWindow.print = () => {
              document.body.dataset.printed = String(
                node.contentDocument.images.length,
              )
            }
          return result
        }
      }
      return el
    }
  })
  await click('Print selected')
  await p
    .getByText(/Print dialog opened/)
    .first()
    .waitFor()
  assert.equal(await p.locator('body').getAttribute('data-printed'), '2')
  console.log('PASS simulated print with two pages')
  const image = p.locator('.qrBatch .labelBatch img').first()
  await image.screenshot({ path: out + 'scan-test.png' })
  const href = await p
    .locator('.qrBatch .labelBatch a')
    .first()
    .getAttribute('href')
  assert(href.includes('#scan/'))
  await p.goto(href)
  await p.getByText('View asset & history').first().waitFor()
  console.log('PASS authenticated link')
  await tab('qr-scanner')
  await p
    .locator('.qrScanner input[type=file]')
    .setInputFiles(out + 'scan-test.png')
  await p.getByText('View asset & history').first().waitFor()
  console.log('PASS uploaded QR image')
  await p.getByPlaceholder('Scan or enter asset ID').fill('QA-STOCK')
  await p.getByPlaceholder('Scan or enter asset ID').press('Enter')
  await p.getByText('QA-STOCK', { exact: true }).first().waitFor()
  await layouts('scanner')
  await p.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 800
    canvas.height = 600
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, 800, 600)
    window.demoCanvas = canvas
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: async () => canvas.captureStream(10),
    })
  })
  const code = fs.readFileSync(out + 'scan-test.png').toString('base64')
  await p.evaluate(async (raw) => {
    const i = new Image()
    i.src = 'data:image/png;base64,' + raw
    await i.decode()
    window.paint = setInterval(
      () =>
        window.demoCanvas
          .getContext('2d')
          .drawImage(i, 80, 140, i.width, i.height),
      80,
    )
  }, code)
  const cam = p.waitForResponse(
    (r) =>
      r.url().endsWith('me/asset-scan') &&
      r.request().postDataJSON().method === 'Camera',
  )
  await click('Use camera')
  assert.equal((await cam).status(), 200)
  await p.evaluate(() => clearInterval(window.paint))
  console.log('PASS simulated webcam')

  await tab('qr-history')
  await p.getByText('Keyboard / USB').first().waitFor()
  await screen('history')
  await tab('qr-settings')
  await p.getByText('Default scan policy').waitFor()
  await tab('generate-qr-code')
  await p.getByText('Single label').waitFor()
  await p.locator('.labelPick label').filter({ hasText: 'QA-MISSING' }).click()
  await click('Preview missing IDs and links')
  await p
    .getByText(/QA-MISSING · QA New Category/)
    .first()
    .waitFor()
  await click('Confirm registration')
  await p
    .getByText('QA-MISSING', { exact: true })
    .first()
    .waitFor({ timeout: 15000 })
  console.log('PASS background registration of new category')
  const employee = await b.newPage()
  employee.on('pageerror', (e) => errors.push(e.message.slice(0, 110)))
  employee.on('response', (r) => {
    if (r.status() >= 400)
      console.log('Employee response', r.status(), new URL(r.url()).pathname)
  })
  employee.on('close', () => {})
  employee.setDefaultTimeout(12000)
  await employee.goto(base)
  await employee.fill('[name=email]', 'employee')
  await employee.fill('[name=password]', process.env.TEST_PASS)
  await employee.getByRole('button', { name: 'Sign in', exact: true }).click()
  await employee.locator('.mainLinks').waitFor({ state: 'attached' })
  await employee.goto(base + '#scan/')
  await employee.getByPlaceholder('Scan or enter asset ID').fill('QA-ITSM-01')
  await employee.getByRole('button', { name: 'Look up' }).click()
  await employee.getByText('QA-ITSM-01', { exact: true }).first().waitFor()
  assert.equal(await employee.getByText('Update asset').count(), 0)
  await employee.getByPlaceholder('Scan or enter asset ID').fill('QA-STOCK')
  await employee.getByRole('button', { name: 'Look up' }).click()
  await employee
    .getByText(/Asset unavailable/)
    .first()
    .waitFor()
  console.log('PASS employee assigned only')
  assert.deepEqual(errors, [])
  console.log('All ten views verified')
} catch (e) {
  await screen('failure')
  console.log(errors)
  throw e
} finally {
  await b.close()
}
