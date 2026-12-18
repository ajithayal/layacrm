import fs from 'node:fs'
import { chromium } from 'playwright'
const out = 'docs/visual/',
  read = (name) => JSON.parse(fs.readFileSync(out + name + '.json')),
  refs = read('reference'),
  rows = []
function add(
  view,
  component,
  ref,
  changes,
  functional,
  gap,
  screen = view,
  state = 'Tested',
) {
  const path =
    view === 'Review decision'
      ? '/#Approvals · Review decision'
      : view === 'Add employee'
        ? '/#Employees · Add employee'
        : state === 'Blocked'
          ? 'Unavailable'
          : component === 'Entry' ||
              component === 'Platform' ||
              component === 'Wizard'
            ? '/ · ' + view
            : component === 'Company'
              ? '/?workspace=…#Company%20settings · ' + view
              : component === 'AccessPanel'
                ? '/#Role%20management · ' + view
                : component === 'Analytics'
                  ? '/#Dashboard · ' + view
                  : component === 'Editor' || component === 'Schedule'
                    ? 'Register · ' + view
                    : component === 'WorkspaceSearch'
                      ? '/ · Ctrl+K'
                      : '/#' + encodeURIComponent(view)
  const file = (name) =>
    fs.existsSync(out + name + '.jpg') ? name + '.jpg' : null
  if (refs[ref + '.html']?.status !== 200 || !file('ref-' + ref))
    ref = 'data-tables'
  rows.push({
    view,
    path,
    component,
    ref,
    changes,
    functional,
    gap,
    state,
    before: file('before-' + screen),
    after: file('after-' + screen),
    reference: file('ref-' + ref),
  })
}
add(
  'Dashboard',
  'Home',
  'index',
  'Stage analysis, active mix, KPIs',
  'MD login, layout and widget preferences',
  'Real stage counts replace demo revenue',
)
for (const [i, n, ref] of [
  [1, 'CEO', 'executive-dashboard'],
  [2, 'Management', 'sales-dashboard'],
  [3, 'Manager', 'project-dashboard'],
  [4, 'Team Leader', 'project-dashboard'],
  [5, 'Team Member', 'activities'],
])
  add(
    n,
    'Analytics',
    ref,
    'Contextual KPIs and register focus',
    'Login and navigation captured',
    'Fixture department is Sales. No full financial or HR feed',
    'role-' + i,
  )
add(
  'Coordination',
  'Home',
  'activities',
  'Follow-up and deadline KPIs',
  'Navigation and scoped record display',
  'Shared workspace view. Independent Coordinator role unavailable',
)
for (const [name, ref] of Object.entries({
  Customers: 'contacts',
  Leads: 'leads-list',
  Tasks: 'tasks',
  Projects: 'projects-list',
  Tickets: 'tickets',
  Tenders: 'data-tables',
  'Purchase requests': 'data-tables',
  'Stock requests': 'data-tables',
  Receivables: 'invoices',
  'Leave requests': 'leave-requests',
})) {
  add(
    name,
    'Register',
    ref,
    'Table, filters, stage board, calendar',
    name === 'Tasks'
      ? 'Create, edit, filter, pagination, export and views'
      : name === 'Leads'
        ? 'List and search'
        : 'Navigation and empty state',
    'Local sorting and pagination. Export covers all permitted rows.',
  )
}
for (const [name, component, ref, change, test] of [
  [
    'Role management',
    'AccessPanel',
    'roles-permissions',
    'Role list and actions',
    'Saved role and clone opened',
  ],
  [
    'Approvals',
    'Enterprise',
    'activities',
    'Review counts and event timeline',
    'Submitted task, independent approval and reload',
  ],
  [
    'Policies',
    'Enterprise',
    'form-wizard',
    'Approval steps and limits',
    'Published policy in browser, isolated API policy checks',
  ],
  [
    'Organization',
    'Enterprise',
    'teams-list',
    'Reporting hierarchy, teams and assignments',
    'Navigation and API directory checks',
  ],
  [
    'Commercial cases',
    'Commercial',
    'activities',
    'Forms and handoff history',
    'Navigation and API case test',
  ],
  [
    'Employees',
    'Home',
    'manage-users',
    'Employee directory and account form',
    'Directory and employee creation',
  ],
  [
    'Audit log',
    'Home',
    'user-activity-logs',
    'Event rows and time labels',
    'Log opened',
  ],
  [
    'Archive',
    'ArchiveList',
    'data-tables',
    'Archive and restore controls',
    'Page opened, isolated API restore',
  ],
  [
    'Record editor',
    'Editor',
    'ui-modals',
    'Record header and form controls',
    'Task create and edit',
  ],
])
  add(
    name,
    component,
    ref,
    change,
    test,
    'Retains existing LAYA fields and workflow',
    name === 'Record editor' ? 'editor' : name,
  )
for (const t of [
  'Roles',
  'Role designer',
  'Assignments',
  'Departments',
  'History',
])
  add(
    t,
    'AccessPanel',
    t === 'Departments' ? 'departments' : 'roles-permissions',
    'Tabs, matrix, preview and version history',
    ['History', 'Departments'].includes(t)
      ? 'Tab opened'
      : 'Profile or grant flow tested',
    'Additional scope types require API support',
    'access-' + t,
  )
for (const [screen, title, ref] of [
  ['tenant-login', 'Workspace sign in', 'login'],
  ['discover', 'Find workspace', 'login'],
  ['help', 'Help & support', 'faq'],
  ['privacy', 'Privacy', 'login'],
  ['terms', 'Terms of use', 'login'],
  ['invite', 'Invitation', 'register'],
  ['platform-login', 'Platform sign in', 'login'],
  ['bootstrap', 'Bootstrap', 'register'],
  ['platform', 'Organizations', 'dashboard'],
  ['success', 'Workspace ready', 'email-verification'],
]) {
  add(
    title,
    screen === 'platform' ? 'Platform' : 'Entry',
    ref,
    'Brand, spacing and controls',
    screen === 'bootstrap'
      ? 'Page opened, API bootstrap'
      : 'PostgreSQL flow opened',
    'Existing authentication, tenant and support fields',
    screen,
  )
}
for (const [i, title] of [
  'Company',
  'Workspace',
  'Branches',
  'Departments',
  'Administrator',
  'Business',
  'Modules',
  'Review',
].entries())
  add(
    'Step ' + (i + 1) + ' · ' + title,
    'Wizard',
    'form-wizard',
    'Responsive step rail, section cards and validation',
    'Submitted in tenant provisioning flow',
    'Eight server-backed steps',
    'setup-' + (i + 1),
  )
for (const t of [
  'Profile',
  'Branding',
  'Branches',
  'Departments',
  'Business',
  'Modules',
  'Documents',
  'History',
])
  add(
    t,
    'Company',
    {
      Branding: 'appearance-settings',
      Departments: 'departments',
      Documents: 'form-fileupload',
      History: 'user-activity-logs',
    }[t] || 'company-settings',
    'Settings tabs and responsive controls',
    ['Branches', 'Departments'].includes(t)
      ? 'Created and verified after reload'
      : 'Company admin opened tab',
    'Company-specific configuration and revision checks',
    'company-' + t,
  )
add(
  'Board',
  'Schedule',
  'kanban-view',
  'Grouped by server stages',
  'Switched task views',
  'Changes use record editor',
  'board',
)
add(
  'Calendar',
  'Schedule',
  'calendar',
  'Follow-ups by month and unscheduled records',
  'Changed month and selected day',
  'Displays register due dates',
  'calendar',
)
add(
  'Search',
  'WorkspaceSearch',
  'ui-modals',
  'Find records, pages and create actions',
  'Opened permitted lead from global search',
  'Local workspace results',
  'workspace-search',
)
add(
  'Add employee',
  'Editor',
  'manage-users',
  'Account form and role selection',
  'Created employee in disposable workspace',
  'Fields retained from current directory',
  'add-employee',
)
add(
  'Review decision',
  'Enterprise',
  'activities',
  'Independent decision and review timeline',
  'Approved as CEO and verified after reload',
  'Approvals detail within /#Approvals',
  'decision',
)
for (const n of [
  'Public email verification',
  'Customer portal',
  'Vendor portal',
  'AI assistant',
  'Active profile switch',
])
  add(
    n,
    'Entry',
    n === 'AI assistant' ? 'chat' : 'login',
    'Requires service availability',
    'Unavailable for browser test',
    n.startsWith('Public')
      ? 'Requires enabled public signup and SMTP'
      : 'No matching active service in this build',
    'missing',
    'Blocked',
  )
const browser = await chromium.launch({ channel: 'chrome' }),
  page = await browser.newPage()
const cache = new Map()
async function signature(file) {
  if (!file) return
  if (cache.has(file)) return cache.get(file)
  const vector = await page.evaluate(
    async (src) => {
      const img = new Image()
      img.src = src
      await img.decode()
      const c = document.createElement('canvas')
      c.width = 72
      c.height = 45
      const ctx = c.getContext('2d')
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, 0, 0, 72, 45)
      const bytes = ctx.getImageData(0, 0, 72, 45).data
      const values = []
      for (let y = 0; y < 45; y++)
        for (let x = 0; x < 72; x++) {
          if (x >= 43 && y >= 3 && y <= 7) continue
          const pos = (y * 72 + x) * 4
          values.push(...bytes.slice(pos, pos + 3))
        }
      return values
    },
    'data:image/jpeg;base64,' + fs.readFileSync(out + file).toString('base64'),
  )
  cache.set(file, vector)
  return vector
}
try {
  for (const row of rows) {
    const reference = await signature(row.reference)
    for (const k of ['before', 'after']) {
      const vec = await signature(row[k])
      row[k + 'Delta'] = vec
        ? (
            vec.reduce((s, n, i) => s + Math.abs(n - reference[i]), 0) /
            vec.length
          ).toFixed(2)
        : '—'
    }
    if (!row.after) row.state = 'Blocked'
  }
} finally {
  await browser.close()
}
const csv = [
  [
    'View',
    'Existing route or state',
    'Component',
    'Reference',
    'Changes',
    'Status',
    'Functional result',
    'Before RGB MAE',
    'After RGB MAE',
    'Differences',
    'Before',
    'After',
  ],
  ...rows.map((r) => [
    r.view,
    r.path,
    r.component,
    'https://preadmin.dreamstechnologies.com/html/crm/' + r.ref + '.html',
    r.changes,
    r.state,
    r.functional,
    r.beforeDelta,
    r.afterDelta,
    r.gap,
    r.before,
    r.after,
  ]),
]
fs.writeFileSync(
  'docs/route-matrix.csv',
  '\uFEFF' +
    csv
      .map((line) =>
        line
          .map((v) => '"' + String(v || '').replaceAll('"', '""') + '"')
          .join(','),
      )
      .join('\r\n'),
)
const pane = (label, file, delta = '') =>
  '<figure><figcaption>' +
  label +
  ' ' +
  delta +
  '</figcaption>' +
  (file
    ? '<a href="' + file + '"><img alt="' + label + '" src="' + file + '"></a>'
    : '<p>No comparable capture</p>') +
  '</figure>'
fs.writeFileSync(
  out + 'comparison.html',
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>LAYA CRM · Visual review</title>
<style>body{font:15px/1.5 system-ui;background:#f7f8f9;color:#1f2020;margin:3vw}main{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(min(400px,100%),1fr))}figure{margin:0;padding:12px;background:white;border:1px solid #e2e8f0;border-radius:6px}figcaption{font-weight:bold;margin-bottom:8px}img{width:100%}select{font:inherit;padding:8px;max-width:100%}a{color:#a6230d}h1{font-size:24px}</style>
<h1>LAYA CRM · Visual review</h1>
<label>View <select id="views">${rows
    .filter((r) => r.after)
    .map(
      (r, i) =>
        '<option value="' +
        i +
        '">' +
        r.component +
        ' · ' +
        r.view +
        '</option>',
    )
    .join('')}</select></label>
<p id="summary"></p><main id="images"></main><p>Open any capture at full size. Numbers show mean absolute RGB differences on a 72 × 45 grid, from 0 to 255. Lower means closer average color. Content, text and chart data affect these values. They do not measure usability or percentage similarity.</p>
<a href="../route-matrix.csv">Route and test matrix</a>
<script>const rows=${JSON.stringify(rows.filter((r) => r.after))};const pane=${pane.toString()};function draw(){const r=rows[views.value];summary.textContent=r.functional+' · '+r.gap;images.innerHTML=pane('Reference',r.reference)+pane('Before',r.before,r.beforeDelta)+pane('After',r.after,r.afterDelta)}views.onchange=draw;draw()</script></html>`,
)
console.log(
  rows.length,
  rows.filter((r) => r.after).length,
  rows.filter((r) => r.before).length,
  rows[0],
)
