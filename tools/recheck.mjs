import { chromium } from 'playwright'
import fs from 'node:fs'
const out = 'docs/visual/',
  base = 'https://preadmin.dreamstechnologies.com/html/crm/'
const refs = JSON.parse(fs.readFileSync(out + 'reference.json')),
  pending = new Set(Object.keys(refs).filter((k) => refs[k].status === 429))
const b = await chromium.launch({ channel: 'chrome' }),
  p = await b.newPage({ viewport: { width: 1440, height: 900 } })
try {
  for (let file of pending) {
    await p.waitForTimeout(1500)
    const res = await p.goto(base + file, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    })
    if (res.status() === 429) {
      console.log('Request limit', file)
      break
    }
    if (!res.ok()) {
      refs[file] = { status: res.status() }
      continue
    }
    await p.waitForTimeout(600)
    const result = await p.evaluate(
      (base) => ({
        title: document.title,
        h: document.querySelector('h1,h2,h3,h4')?.innerText,
        links: Array.from(document.links, (a) => a.href)
          .filter((x) => x.startsWith(base))
          .map((x) => x.slice(base.length).split(/[?#]/)[0])
          .filter((x) => /^[\w-]+\.html$/.test(x)),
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
    )
    for (const url of result.links) if (!refs[url]) pending.add(url)
    delete result.links
    refs[file] = { ...result, status: res.status(), retried: true }
    if (
      /^(layout-|tasks|dashboard|company\.|companies\.|calendar|kanban|tenant-|invitations-list|growth-dashboard)/.test(
        file,
      )
    )
      await p.screenshot({
        path: out + 'ref-' + file.replace('html', 'jpg'),
        animations: 'disabled',
      })
    fs.writeFileSync(out + 'reference.json', JSON.stringify(refs, null, 2))
  }
} finally {
  fs.writeFileSync(out + 'reference.json', JSON.stringify(refs, null, 2))
  await b.close()
}
