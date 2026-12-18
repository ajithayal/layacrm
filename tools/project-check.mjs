import assert from 'node:assert/strict'
export async function checkProjects(page, admin, visit, origin) {
  assert.ok(process.env.QA_PG_PORT && origin.startsWith('http://127.0.0.1:'))
  const root = origin + '/api/v1/'
  const workspace = async (p) =>
    (await p.request.get(root + 'workspace')).json()
  const employee = (await workspace(page)).user.id
  const button = (p, name) => p.getByRole('button', { name, exact: true })
  admin.on('response', async (r) => {
    if (r.status() >= 400 && r.url().includes('/api/v1/records'))
      console.log(r.status(), await r.text())
  })
  await admin.goto(origin + '/org/layatech-demo/login#Projects')
  const title = 'Test work plan'
  const save = async () => {
    await button(admin, 'Save record').click()
    await admin.locator('[name=title]').waitFor({ state: 'hidden' })
  }
  const actions = (name) => button(admin, 'Actions for ' + name)
  for (const name of [title, 'Private plan']) {
    await button(admin, 'Add New Project').click()
    await admin.locator('[name=title]').fill(name)
    if (name === title)
      await admin.locator('[name=owner]').selectOption(String(employee))
    await admin.locator('[name=client]').fill('Office')
    await save()
    await admin.getByText('Project created.', { exact: true }).waitFor()
    await actions(name).waitFor()
  }
  await actions(title).click()
  await button(admin, 'Edit').click()
  await admin.locator('[name=priority]').selectOption('High')
  await save()
  await admin.getByText('Project updated.', { exact: true }).waitFor()
  await admin.reload()
  await actions(title).waitFor()
  const rows = (await workspace(admin)).records
  const r = rows.find((x) => x.title === title),
    other = rows.find((x) => x.title === 'Private plan')
  assert.equal(r.project.priority, 'High')
  await page.reload()
  await page.locator('#ess-attendance').waitFor()
  await visit('Projects', 'My Projects')
  const status = page.getByLabel('Status for ' + title)
  await status.waitFor()
  assert.equal(await button(page, 'Add New Project').count(), 0)
  assert.equal(await page.getByText('Private plan').count(), 0)
  const send = async (path, data, method = 'POST') =>
    (
      await page.request.fetch(root + path, {
        method,
        headers: { 'x-laya': 'web' },
        data,
      })
    ).status()
  for (const kind of ['Project', 'Progress'])
    assert.equal(await send('mobile/manage/space', { kind, title }), 403)
  const entry = {
    kind: 'Projects',
    title,
    owner: employee,
    stage: 'Planned',
    version: r.version,
  }
  assert.equal(await send('records', entry), 403)
  assert.equal(await send('records/' + r.id, entry, 'PUT'), 403)
  assert.equal(
    await send('records/' + r.id + '/archive', { version: r.version }),
    403,
  )
  const patch = (row, extra = {}) =>
    send(
      'projects/' + row.id + '/status',
      { stage: 'In progress', version: row.version, ...extra },
      'PATCH',
    )
  assert.equal(await patch(other), 403)
  assert.equal(await patch(r, { title: 'Forbidden' }), 422)
  const response = page.waitForResponse(
    (res) =>
      res.url().endsWith('/status') && res.request().method() === 'PATCH',
  )
  await status.selectOption('In progress')
  assert.equal((await response).status(), 200)
  await page.getByText('Project status updated to In progress.', { exact: true }).waitFor()
  assert.equal(await patch(r), 409)
  assert.equal(
    (await workspace(page)).records.find((x) => x.id === r.id).stage,
    'In progress',
  )
  await button(page, 'List view').click()
  await page.locator('table').getByText(title).waitFor()
  await actions(other.title).click()
  await button(admin, 'Delete').click()
  await button(admin, 'Cancel').click()
  assert.ok((await workspace(admin)).records.some((x) => x.id === other.id))
  await actions(other.title).click()
  await button(admin, 'Delete').click()
  await button(admin, 'Confirm delete').click()
  await admin.getByText('Project archived.', { exact: true }).waitFor()
  await actions(other.title).waitFor({ state: 'hidden' })
  assert.ok(!(await workspace(admin)).records.some((x) => x.id === other.id))
  console.log(
    'PASS admin project CRUD and employee assignment, status-only access and version checks',
  )
}
