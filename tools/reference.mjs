import { chromium } from 'playwright'
import fs from 'node:fs'
const browser = await chromium.launch({ channel: 'chrome' }),
  base = 'https://preadmin.dreamstechnologies.com/html/crm/',
  out = 'docs/visual/'
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const queue = new Set(['index.html']),
  report = {}
async function visit(page, file) {
  try {
    const res = await page.goto(base + file, {
      waitUntil: 'domcontentloaded',
      timeout: 25000,
    })
    const item = (report[file] = await page.evaluate(
      (base) => ({
        title: document.title,
        h: document.querySelector('h1,h2,h3,h4')?.innerText,
        links: [
          ...new Set(
            Array.from(document.links, (a) => a.href)
              .filter((x) => x.startsWith(base))
              .map((x) => x.slice(base.length).split(/[?#]/)[0])
              .filter((x) => /^[\w-]+\.html$/.test(x)),
          ),
        ],
        patterns: [
          '.card',
          'table',
          'form',
          '.offcanvas',
          '.modal',
          '.apexcharts-canvas',
        ].map((s) => document.querySelectorAll(s).length),
      }),
      base,
    ))
    item.status = res.status()
    item.links.forEach((l) => queue.add(l))
    if (
      /^(index|login|leads|roles-permissions|permissions|form-wizard|tasks|register|companies|super-admin-dashboard|users|activities|projects|deals-dashboard|leads-dashboard|contacts|layout-mini|layout-dark|invoice|chat|settings|analytics|tables-basic)\.html$/.test(
        file,
      )
    ) {
      await page.waitForTimeout(900)
      item.styles = await page.evaluate(() =>
        Object.fromEntries(
          [
            'body',
            '.sidebar',
            '.header',
            '.footer',
            '.content',
            '.card',
            '.card-header',
            '.card-body',
            '.btn-primary',
            '.form-control',
            'th',
            'td',
            'h1',
            'h2',
            'h3',
            'h4',
            'h5',
            '.sidebar-menu a',
            '.sidebar-menu i',
            '.badge',
            '.table',
            '.btn-secondary',
          ].flatMap((s) => {
            let el = document.querySelector(s)
            if (!el) return []
            let c = getComputedStyle(el)
            return [
              [
                s,
                Object.fromEntries(
                  'width height fontFamily fontSize fontWeight letterSpacing lineHeight padding margin color backgroundColor border borderRadius boxShadow transition'
                    .split(' ')
                    .map((k) => [k, c[k]]),
                ),
              ],
            ]
          }),
        ),
      )
      await page.screenshot({
        path: out + 'ref-' + file.replace('html', 'jpg'),
        animations: 'disabled',
        timeout: 9000,
      })
    }
    delete item.links
  } catch (e) {
    report[file] = { error: e.message.slice(0, 120) }
  }
  fs.writeFileSync(out + 'reference.json', JSON.stringify(report, null, 2))
}
await visit(await ctx.newPage(), 'index.html')
const iter = queue.values()
iter.next()
await Promise.all(
  Array.from({ length: 4 }, async () => {
    let p = await ctx.newPage()
    await p.route('**/*', (r) =>
      ['image', 'media', 'font'].includes(r.request().resourceType()) &&
      !/\/(index|login|leads|roles-permissions|permissions|form-wizard|tasks|register|companies|super-admin-dashboard|users|activities|projects|.*dashboard|contacts|layout-mini|layout-dark|invoice|chat|settings|analytics|tables-basic)\.html/.test(
        p.url(),
      )
        ? r.abort()
        : r.continue(),
    )
    for (let f of iter) await visit(p, f)
  }),
)
await browser.close()
