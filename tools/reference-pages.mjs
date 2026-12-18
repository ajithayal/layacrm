import { chromium } from 'playwright'
import fs from 'node:fs'
const out = 'docs/visual/',
  b = await chromium.launch({ channel: 'chrome' }),
  ctx = await b.newContext({ viewport: { width: 1440, height: 900 } }),
  refs = JSON.parse(fs.readFileSync(out + 'reference.json'))
const pages =
  'executive-dashboard project-dashboard sales-dashboard activities activity-task data-tables leads-list projects-list manage-users tickets invoices leave-requests departments teams-list user-activity-logs company-settings appearance-settings form-fileupload ui-modals ui-nav-tabs ui-cards profile-settings faq email-verification company-reports chart-apex'
    .split(' ')
    .values()
await Promise.all(
  [1, 2, 3].map(async () => {
    const p = await ctx.newPage()
    for (const n of pages) {
      try {
        const response = await p.goto(
          'https://preadmin.dreamstechnologies.com/html/crm/' + n + '.html',
          { waitUntil: 'domcontentloaded', timeout: 30000 },
        )
        if (!response.ok()) {
          console.log(n, response.status())
          continue
        }
        await p.waitForTimeout(1200)
        const styles = await p.evaluate(() =>
          Object.fromEntries(
            [
              'body',
              '.sidebar',
              '.navbar-header',
              '.content',
              '.card',
              '.card-body',
              'h4',
              'h5',
              'th',
              'td',
              '.btn-primary',
              '.form-control',
            ].flatMap((s) => {
              const elem = [...document.querySelectorAll(s)].find(
                (e) => e.getClientRects().length,
              )
              if (!elem) return []
              let c = getComputedStyle(elem),
                r = elem.getBoundingClientRect()
              return [
                [
                  s,
                  {
                    x: r.x,
                    y: r.y,
                    width: r.width,
                    height: r.height,
                    padding: c.padding,
                    fontSize: c.fontSize,
                    color: c.color,
                    background: c.backgroundColor,
                    radius: c.borderRadius,
                  },
                ],
              ]
            }),
          ),
        )
        await p.screenshot({
          path: out + 'ref-' + n + '.jpg',
          animations: 'disabled',
          timeout: 12000,
          style: 'time,.daterange{visibility:hidden}',
        })
        refs[n + '.html'].visible = styles
      } catch (e) {
        console.log(n, e.message.slice(0, 80))
      }
    }
  }),
)
fs.writeFileSync(out + 'reference.json', JSON.stringify(refs, null, 2))
await b.close()
