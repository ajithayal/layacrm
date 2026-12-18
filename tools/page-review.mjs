import fs from 'node:fs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'
const dir = 'docs/visual/'
const read = (name) => JSON.parse(fs.readFileSync(dir + name + '.json', 'utf8'))
const audits = [read('business-audit'), read('tenant-after-audit')]
const after = read('recovery-checks'),
  before = read('recovery-before')
const recovery = after.results
const widths = [1920, 1440, 1366, 1024, 768, 390, 360]
const views = new Map()
const escape = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const labels = {
  bootstrap: 'Platform setup',
  'tenant-login': 'Workspace sign-in',
  discover: 'Find workspace',
  privacy: 'Privacy',
  terms: 'Terms of use',
  help: 'Help and support',
  'platform-login': 'Platform sign-in',
  platform: 'Organizations',
  invite: 'Invitation',
  success: 'Workspace created',
}
let probes = 0
for (const { events, rows } of audits) {
  for (const [where, code, path] of events) {
    assert.ok(
      ['Opening', 'bootstrap'].includes(where) &&
        code === 401 &&
        path === '/api/v1/workspace',
      JSON.stringify([where, code, path]),
    )
    probes++
  }
  for (const row of rows) {
    const { label, width, issues, image } = row
    assert.deepEqual(issues, [], label + ' at ' + width)
    const parts = label.split(' / ')
    const role =
      parts.length > 1
        ? parts.shift()
        : label.startsWith('admin-') ||
            label.startsWith('company-') ||
            label === 'Company settings'
          ? 'Company admin'
          : label.startsWith('platform') || label === 'bootstrap'
            ? 'Platform admin'
            : 'Entry and setup'
    const title = label.includes(' / ')
      ? parts.join(' · ')
      : labels[label] ||
        label
          .replace('setup-', 'Organization setup · Step ')
          .replace('company-', 'Settings · ')
          .replace('admin-', '')
    const view = views.get(label) || { role, title, widths: [] }
    if (width === 1440) view.file = image || 'after-' + label + '.jpg'
    view.widths.push(width)
    views.set(label, view)
  }
}
const entries = [...views.values()]
for (const v of entries) {
  assert.ok(v.file && fs.existsSync(dir + v.file), v.title)
  assert.deepEqual(
    v.widths.sort((a, b) => b - a),
    widths,
    v.title,
  )
}
assert.ok(recovery.every((r) => r.pass) && !after.exceptions.length)
const roles = [...new Set(entries.map((v) => v.role))]
assert.equal(roles.length, 9)
const results = entries
  .map(
    (v) =>
      '<tr data-role="' +
      escape(v.role) +
      '"><td>' +
      escape(v.role) +
      '</td><td>' +
      escape(v.title) +
      '</td><td><span>Passed</span></td><td><a href="' +
      escape(encodeURI(v.file)) +
      '" target="_blank" rel="noopener">Screenshot ↗</a></td></tr>',
  )
  .join('')
const recoveryRows = recovery
  .map(
    (r) =>
      '<tr><td>' +
      escape(r.test) +
      '</td><td>' +
      (!before.results.some((x) => x.test === r.test)
        ? 'Added'
        : before.results.find((x) => x.test === r.test)?.pass
          ? 'Passed'
          : 'Failed') +
      '</td><td><span>Passed</span></td></tr>',
  )
  .join('')
const report =
  '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>LAYA CRM | Chrome page review</title>' +
  `
<style>
*{box-sizing:border-box}body{margin:0;background:#f6f7fa;color:#202735;font:15px/1.55 "Segoe UI",sans-serif}
main{max-width:1140px;margin:auto;padding:28px 24px 54px}header{display:flex;align-items:center;gap:14px;border-bottom:1px solid #dadee5;padding-bottom:16px;flex-wrap:wrap}
b{font-weight:650}header b{letter-spacing:1px;border-left:5px solid #e41f07;padding-left:12px}header small{margin-left:auto;color:#455265}
h1{font-size:clamp(26px,4vw,38px);letter-spacing:-1px;margin:26px 0 4px}h2{font-size:19px;margin:0}p{margin:8px 0 16px;color:#475367;max-width:86ch}
section,details{background:white;border:1px solid #dce0e8;border-radius:10px;margin:18px 0;overflow:hidden}
summary{padding:16px 20px;cursor:pointer;font-weight:600}details p{padding:0 20px}nav{display:flex;align-items:center;flex-wrap:wrap;padding:16px;gap:10px}
nav h2{margin-right:auto}input,select{border:1px solid #bbc4d2;padding:9px;border-radius:6px;color:inherit;background:white;font:inherit;max-width:100%}
article{overflow:auto}table{border-collapse:collapse;width:100%;text-align:left;font-size:14px}th,td{padding:11px 19px;border-top:1px solid #e7ebf0}th{background:#f8f9fc;color:#526075}
td span{color:#146241;font-weight:600;background:#e7f6ed;padding:3px 9px;border-radius:5px}a{color:#224c9e;text-underline-offset:3px}td a{white-space:nowrap}
footer{color:#536072;font-size:13px}#empty{padding-left:20px}tr:hover td{background:#fafbfe}
@media(max-width:660px){main{padding:14px}header small{margin-left:0}nav>*{width:100%}th,td{padding:9px}#pages tr:not([hidden]){display:grid;grid-template-columns:1fr auto;border-top:1px solid #ddd}#pages td{border:0}#pages th{display:none}#pages td:nth-child(2){grid-row:2}#pages td:nth-child(3){grid-row:1;grid-column:2}}
</style>
<main><header><b>LAYA CRM</b> Browser verification <small>Google Chrome · Local test data · 15 December 2026</small></header>
<h1>Page review</h1><p>` +
  entries.length +
  ' page and role combinations passed at seven screen sizes. Chrome completed ' +
  (entries.length * 7).toLocaleString('en-US') +
  ' checks for page overflow, blank screens, broken images, visible alerts, and control layout. No uncaught JavaScript errors or unexpected HTTP errors were recorded.' +
  `
</p><details><summary>` +
  recovery.length +
  ' interaction and recovery checks passed</summary><article><table><thead><tr><th>Check</th><th>Before</th><th>After</th></tr></thead><tbody>' +
  recoveryRows +
  '</tbody></table></article></details>' +
  `
<details><summary>Test scope and HTTP responses</summary>
<p>The run covered all menu pages for six business roles, platform administration, company administration, and the invitation and setup flow. The MD account created and edited all ten record types, checked board and calendar views, restored an archived task and opened a commercial case. The test confirmed the edited records after reload.</p>
<p>Chrome checked widths of 1920, 1440, 1366, 1024, 768, 390 and 360 pixels. Screenshots show the 1440-pixel viewport. Wide tables can scroll within their panels.</p>
<p>The PostgreSQL run recorded ` +
  probes +
  ` expected 401 responses from the workspace endpoint while checking for a session before sign-in. A separate SQLite run returned 503 when the multi-company service was disabled. Recovery tests also simulated a failed sign-out and an expired session.</p>
<p>All data was temporary. Public email registration, external integrations, and live records were outside this run. Automated checks cover the interactions tested and cannot rule out every visual defect.</p>
<p><a href="business-audit.json">Business results</a> · <a href="tenant-after-audit.json">Tenant results</a> · <a href="recovery-checks.json">Recovery results</a></p></details>
<section><nav><h2 id="count" aria-live="polite">Pages</h2>
<select aria-label="Role" id="role"><option value="">All roles</option>` +
  roles.map((r) => '<option>' + escape(r) + '</option>').join('') +
  `</select>
<input id="filter" aria-label="Search pages" type="search" placeholder="Search pages"></nav>
<table id="pages"><thead><tr><th>Role or area</th><th>Page or view</th><th>7 sizes</th><th>Desktop</th></tr></thead><tbody>` +
  results +
  `</tbody></table>
<p id="empty" hidden>No matching pages</p></section>
<footer>Generated from the isolated browser checks · <a href="comparison.html">Visual comparison</a></footer></main>
<script>
const role=document.querySelector('#role'),filter=document.querySelector('#filter'),rows=document.querySelectorAll('#pages tbody tr')
function update(){
let n=0
for(const row of rows){
row.hidden=!!((role.value&&role.value!==row.dataset.role)||!row.cells[1].textContent.toLowerCase().includes(filter.value.trim().toLowerCase()))
if(!row.hidden)n++
}
document.querySelector('#count').textContent='Pages and views ('+n+')'
document.querySelector('#empty').hidden=n!==0
}
role.onchange=filter.oninput=update
update()
</script></html>`
const path = dir + 'page-review.html'
fs.writeFileSync(path, report)
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage()
  await page.goto(pathToFileURL(path).href)
  await page.selectOption('select', 'MD')
  await page.fill('input', 'Tasks')
  for (const width of [1440, 360]) {
    await page.setViewportSize({ width, height: 850 })
    assert.equal(await page.locator('#pages tbody tr:visible').count(), 5)
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
      0,
    )
  }
  console.log(entries.length, entries.length * 7, roles, probes)
} finally {
  await browser.close()
}
