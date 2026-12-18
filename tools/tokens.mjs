import { chromium } from 'playwright'
import fs from 'node:fs'
const b = await chromium.launch({ channel: 'chrome' }),
  p = await b.newPage({ viewport: { width: 1440, height: 900 } })
try {
  await p.goto('https://preadmin.dreamstechnologies.com/html/crm/index.html', {
    waitUntil: 'domcontentloaded',
  })
  const measure = () =>
    p.evaluate(() => {
      const css = getComputedStyle(document.documentElement)
      return {
        vars: Object.fromEntries(
          [...css]
            .filter((k) => k.startsWith('--'))
            .map((k) => [k, css.getPropertyValue(k)]),
        ),
        body: document.body.className,
        root: document.documentElement.outerHTML.split('>')[0],
        elements: Object.fromEntries(
          [
            '.sidebar',
            '.page-wrapper',
            '.topbar',
            '.navbar-header',
            '.card-body',
            '.sidebar-menu a',
            'body',
            '.footer',
          ].flatMap((s) => {
            let el = document.querySelector(s)
            if (!el) return []
            let c = getComputedStyle(el)
            return [
              [
                s,
                [
                  c.width,
                  c.height,
                  c.color,
                  c.backgroundColor,
                  c.transition,
                  c.display,
                ],
              ],
            ]
          }),
        ),
        media: [
          ...new Set(
            [...document.styleSheets].flatMap((s) => {
              try {
                return [...s.cssRules]
                  .map((r) => r.media?.mediaText)
                  .filter(Boolean)
              } catch {
                return []
              }
            }),
          ),
        ],
      }
    })
  let report = { light: await measure() }
  console.log(
    await p.evaluate(() =>
      [
        ...document.querySelectorAll(
          '[id*=dark],[id*=toggle],[class*=moon],[id*=light]',
        ),
      ]
        .slice(0, 20)
        .map((x) => x.outerHTML.slice(0, 140)),
    ),
  )
  for (let [name, s] of [
    ['mini', '#toggle_btn'],
    ['dark', '#dark-mode-toggle, .ti-moon, .isax-moon'],
  ]) {
    let el = p.locator(s).first()
    if (await el.isVisible()) {
      await el.click()
      await p.mouse.move(900, 600)
      await p.waitForTimeout(700)
      report[name] = await measure()
    }
  }
  for (let width of [1024, 992, 991, 768, 390]) {
    await p.setViewportSize({ width, height: 850 })
    await p.waitForTimeout(400)
    report[width] = (await measure()).elements
  }
  fs.writeFileSync('docs/visual/tokens.json', JSON.stringify(report, null, 2))
} finally {
  await b.close()
}
