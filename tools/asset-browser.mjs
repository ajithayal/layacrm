import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import jsQR from 'jsqr'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const live = process.argv.includes('--live'),
  show = process.argv.includes('--show')
const navigation=process.argv.includes('--navigation')
assert(!live||!navigation)
const host = navigation?'http://127.0.0.1:18811':live ? 'http://127.0.0.1:8010' : 'http://127.0.0.1:18766'
const url = host + '/org/' + (navigation?'layatech-demo':live ? 'ayal' : 'cedar') + '/login'
const browser = await chromium.launch({ channel: 'chrome', headless: !show })
const dir = navigation?'.local/nav-evidence':'.local/asset-demo'
fs.mkdirSync(dir, { recursive: true })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 980 } })
const p = await ctx.newPage()
p.setDefaultTimeout(13000)
const errors = []
p.on('pageerror', (e) => {
  errors.push(e.message)
  console.error(e.message.slice(0, 150))
})
p.on('response', (r) => {
  if (r.status() >= 400 && r.status() !== 401)
    console.log('HTTP', r.status(), new URL(r.url()).pathname)
})
const click = (name, root = p) =>
  root.getByRole('button', { name, exact: true }).first().click()
const field = (name) => p.locator('.ap [name="' + name + '"]')
const visible = async (text) =>
  p.getByText(text, { exact: true }).first().waitFor()
const capture = async (name, fullPage = false) => {
  await p.evaluate(() => document.fonts.ready)
  await p.screenshot({
    path: dir + '/' + name + '.png',
    animations: 'disabled',
    fullPage,
  })
}
const layout = async (name, full = false) => {
  for (const width of [1440, 820, 390]) {
    await p.setViewportSize({ width, height: width === 390 ? 844 : 980 })
    await p.evaluate(() => document.fonts.ready)
    await p.evaluate(() => window.scrollTo(0, 0))
    const v = await p.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      viewport: innerWidth,
    }))
    assert.ok(v.width <= v.viewport + 1, JSON.stringify([name, v]))
    await capture(name + '-' + width, full && width === 1440)
  }
  await p.setViewportSize({ width: 1440, height: 980 })
  console.log('PASS layout', name)
}
const download = async (act, name) => {
  const [d] = await Promise.all([p.waitForEvent('download'), act()])
  await d.saveAs(dir + '/' + name)
  assert.ok(fs.statSync(dir + '/' + name).size > 100)
}
try {
  await p.goto(url)
  const secret = live
    ? fs.readFileSync(0, 'utf8').trim()
    : process.env.TEST_PASS
  await p.fill(
    '[name=email]',
    navigation?'assetmanager':live ? 'asset' : 'organization-owner@example.org',
  )
  await p.fill('[name=password]', secret)
  await click('Sign in')
  await p.locator('.mainLinks').waitFor({timeout:30000})
  await p.goto(url+'#it/inventory/all-assets')
  await p.locator('.assetModule').waitFor()
  console.log('PASS sign in')
  if (live) {
    await click('Dashboard',p.locator('.mainLinks'))
    assert.deepEqual(
      await p.locator('.assetMetrics strong').allTextContents(),
      ['231', '154', '77', '3', '235'],
    )
    await click('QR & Barcode Studio',p.locator('.mainLinks'))
    await p.locator('.labelBatch img').first().waitFor()
    await click('Verify QR scans')
    await visible('5 QR codes verified against their asset links.')
    const images = p.locator('.labelBatch img')
    assert.equal(await images.count(), 5)
    const links = new Set()
    for (let i = 0; i < 5; i++) {
      const img = images.nth(i)
      const info = await img.locator('..').innerText()
      const tag = info.split('\n')[0]
      const decoded = await img.evaluate(async (el) => {
        const canvas = document.createElement('canvas')
        const raw = decodeURIComponent(el.src.split(',').slice(1).join(','))
        const dimensions = raw.match(/width="([\d.]+)mm" height="([\d.]+)mm"/)
        canvas.width = Math.round((Number(dimensions[1]) * 300) / 25.4)
        canvas.height = Math.round((Number(dimensions[2]) * 300) / 25.4)
        await el.decode()
        canvas.getContext('2d').drawImage(el, 0, 0, canvas.width, canvas.height)
        return [canvas.toDataURL(), dimensions[1], dimensions[2]]
      })
      assert.equal(
        decoded.slice(1).join('x'),
        tag.includes('SRV') ? '75x35' : '50x25',
      )
      const png = PNG.sync.read(Buffer.from(decoded[0].split(',')[1], 'base64'))
      const link = jsQR(
        new Uint8ClampedArray(png.data),
        png.width,
        png.height,
      )?.data
      assert.ok(
        link?.startsWith(url + '#asset/'),
        'Could not decode full sticker ' + tag,
      )
      links.add(link)
      const tab = await ctx.newPage()
      await tab.goto(link)
      await tab.locator('.viewHero').waitFor({ timeout: 10000 })
      assert.ok((await tab.locator('.viewHero').innerText()).includes(tag))
      assert.equal(await tab.locator('.apProfile .apCard').count(), 13)
      await tab.close()
      console.log(
        'PASS full sticker QR, dimensions, 13 sections and authenticated routing',
        tag,
      )
    }
    assert.equal(links.size, 5)
    const signedOut = await browser.newPage()
    await signedOut.goto([...links][0])
    await signedOut.locator('[name=password]').waitFor()
    assert.equal(await signedOut.locator('.viewHero').count(), 0)
    await signedOut.close()
    await p
      .locator('.labelBatch')
      .screenshot({ path: dir + '/Ayal-stickers.png' })
    await p.locator('.centerPage select').nth(1).selectOption('A4')
    await p.locator('.a4preview img').first().waitFor()
    await download(() => click('Download PDF'), 'Ayal-stickers.pdf')
    await download(() => click('Download SVG'), 'Ayal-stickers.svg')
    await download(() => click('Download PNG'), 'Ayal-stickers-a4.png')
    await layout('sticker-center')
    const detailURL = [...links][0]
    fs.writeFileSync(dir + '/view-url.txt', detailURL)
    if (show) {
      const add = await ctx.newPage()
      await add.goto(url + '#asset-new')
      await add.locator('.apProfile [name=title]').waitFor()
      const view = await ctx.newPage()
      await view.goto(detailURL)
      await view.locator('.viewHero').waitFor()
      await p.bringToFront()
      await p.reload()
      await p.locator('.labelBatch img').first().waitFor()
      await p
        .locator('.labelBatch')
        .evaluate((el) => el.scrollIntoView({ block: 'center' }))
      console.log('DEMO READY')
      await new Promise((resolve) => {
        ctx.on('page', listen)
        function listen(page) {
          page.on('close', () => {
            if (ctx.pages().length === 0) resolve()
          })
        }
        ctx.pages().forEach(listen)
      })
    } else {
      await p.goto([...links].find(Boolean))
      await p.locator('.viewHero').waitFor()
      await visible('QR verified')
      await layout('view', true)
      await click('Edit asset')
      await field('serial').waitFor()
      assert.ok(await field('serial').inputValue())
      await click('Cancel')
      await click('IT assets', p.locator('.apTop'))
      await click('Add New Asset')
      await visible('QR verified')
      await layout('add', true)
      if (process.argv.includes('--video')) {
        const tour = await browser.newContext({
          storageState: await ctx.storageState(),
          viewport: { width: 1360, height: 880 },
          recordVideo: { dir, size: { width: 1360, height: 880 } },
        })
        const page = await tour.newPage(),
          video = page.video()
        for (const dest of [url + '#asset-new', detailURL, url + '#stickers']) {
          await page.goto(dest)
          const center = dest.endsWith('#stickers')
          await page
            .locator(
              center
                ? '.labelBatch img'
                : dest === detailURL
                  ? '.viewHero'
                  : '.apProfile [name=title]',
            )
            .first()
            .waitFor()
          await page.evaluate(() =>
            window.scrollTo({ top: 0, behavior: 'instant' }),
          )
          await page.waitForTimeout(1900)
          const stops = page.locator(
            center ? '.labelBatch' : '.apProfile .apCard',
          )
          let previous = -1
          for (const stop of await stops.all()) {
            const top = await stop.evaluate(
              (el) => el.getBoundingClientRect().top + scrollY,
            )
            if (Math.abs(top - previous) < 130) continue
            previous = top
            await stop.evaluate(
              (el, center) =>
                el.scrollIntoView({
                  behavior: 'smooth',
                  block: center ? 'center' : 'start',
                }),
              center,
            )
            await page.waitForTimeout(center ? 3300 : 1700)
          }
        }
        await tour.close()
        await video.saveAs(dir + '/Asset-walkthrough.webm')
        await video.delete()
        console.log('PASS walkthrough')
      }
    }
  } else {
    await import('./test-asset-page.mjs').then((m) =>
      m.verify({
        ctx,
        p,
        field,
        click,
        visible,
        capture,
        layout,
        download,
        assert,
        dir,
      }),
    )
  }
  assert.deepEqual(errors, [])
} catch (e) {
  console.error(
    e.message.slice(0, 380),
    e.stack
      ?.split('\n')
      .filter((x) => x.includes('mjs:'))
      .slice(-2),
  )
  console.error(
    (await p.locator('.apNotice, [role=alert]').allTextContents())
      .join(' ')
      .slice(0, 150),
  )
  await capture('error-' + (live ? 'live' : 'qa'))
  process.exitCode = 1
} finally {
  await browser.close()
}
