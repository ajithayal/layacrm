import fs from 'node:fs'
export function audit(p, name) {
  const rows = [],
    events = []
  let current = 'Opening'
  p.on('pageerror', (e) => events.push([current, 'JS', e.message]))
  p.on('response', (r) => {
    if (r.status() >= 400)
      events.push([current, r.status(), new URL(r.url()).pathname])
  })
  p.on('requestfailed', (r) => {
    if (r.failure()?.errorText !== 'net::ERR_ABORTED')
      events.push([current, 'Failed', new URL(r.url()).pathname])
  })
  p.on('console', (m) => {
    if (
      ['warning', 'error'].includes(m.type()) &&
      !m.text().startsWith('Failed to load resource:')
    )
      events.push([current, m.type(), m.text().slice(0, 180)])
  })
  async function scan(label) {
    current = label
    await p.evaluate(async () => {
      await document.fonts.ready
      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r)),
      )
    })
    const result = await p.evaluate(() => {
      const issues = []
      if (!document.body.innerText.trim()) issues.push('Blank screen')
      if (document.documentElement.scrollWidth > innerWidth)
        issues.push('Page overflow')
      for (const img of document.images)
        if (img.complete && !img.naturalWidth)
          issues.push('Broken image ' + img.alt)
      for (const el of document.querySelectorAll(
        '[role=alert],.error,button,summary,h1,h2,h3,dialog,.card,.popPanel,.popover,.tabs,fieldset',
      )) {
        // Chrome reports widths for children of closed details, even when hidden.
        if (!el.checkVisibility({ visibilityProperty: true })) continue
        const text = el.innerText.trim().slice(0, 40)
        if (el.matches('[role=alert],.error') && text)
          issues.push('Alert ' + text)
        if (
          el.scrollWidth > el.clientWidth + 2 &&
          !['scroll', 'auto'].includes(getComputedStyle(el).overflowX)
        )
          issues.push(
            el.tagName +
              ' ' +
              el.className +
              ' ' +
              text +
              ' overflow ' +
              (el.scrollWidth - el.clientWidth),
          )
        if (
          el.matches('button,summary') &&
          !text &&
          !el.title &&
          !el.getAttribute('aria-label')
        )
          issues.push('No label ' + el.tagName + ' ' + el.className)
        if (el.matches('.popPanel,.popover,details>.card,dialog')) {
          const box = el.getBoundingClientRect()
          if (box.left < 0 || box.right > innerWidth)
            issues.push('Outside viewport ' + el.className)
        }
      }
      return { width: innerWidth, issues: [...new Set(issues)] }
    })
    if (name === 'business' && result.width === 1440) {
      const path = 'pages/' + label.replaceAll(' / ', '-') + '.jpg'
      await p.screenshot({
        path: 'docs/visual/' + path,
        quality: 79,
        animations: 'disabled',
      })
      result.image = path
    }
    rows.push({ label, ...result })
    if (result.issues.length) {
      console.log(label, result)
      await p.screenshot({
        path: '.local/page-' + name + '-' + rows.length + '.jpg',
      })
    }
  }
  return {
    scan,
    mark(label) {
      current = label
    },
    save() {
      fs.writeFileSync(
        'docs/visual/' + name + '-audit.json',
        JSON.stringify({ rows, events }, null, 2),
      )
      console.log(name, rows.length, 'checks', events.length, 'events')
      const unexpected = events.filter(
        ([view, status, path]) =>
          !(
            status === 401 &&
            path === '/api/v1/workspace' &&
            ['Opening', 'bootstrap'].includes(view)
          ),
      )
      if (unexpected.length || rows.some((row) => row.issues.length))
        process.exitCode = 1
    },
  }
}
