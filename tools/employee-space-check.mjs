import assert from 'node:assert/strict'
export async function checkSpace(page, admin, visit, origin) {
  assert.ok(process.env.QA_PG_PORT && origin.startsWith('http://127.0.0.1:'))
  const root = origin + '/api/v1/mobile/manage/space'
  const employee = (
    await (await page.request.get(origin + '/api/v1/workspace')).json()
  ).user.id
  const send = (client, data) =>
    client.request.post(root, { headers: { 'x-laya': 'web' }, data })
  const read = async (client) => (await client.request.get(root)).json()
  const image = await page.screenshot()
  const upload = { file: image.toString('base64'), extension: 'png' }
  assert.equal(
    (await send(page, { kind: 'Announcement', title: 'Forbidden' })).status(),
    403,
  )
  assert.equal(
    (
      await send(page, {
        kind: 'Direct message',
        title: 'Forbidden',
        recipients: [-1],
      })
    ).status(),
    403,
  )
  for (const kind of [
    'Announcement',
    'HR policy',
    'Company policy',
    'Company document',
    'Knowledge article',
    'Employee document',
    'Form 16',
    'Performance review',
  ]) {
    const recipients = [
      'Employee document',
      'Form 16',
      'Performance review',
    ].includes(kind)
      ? [employee]
      : []
    const res = await send(admin, {
      kind,
      title: 'Issued ' + kind,
      recipients,
      ...(['Company document', 'Employee document', 'Form 16'].includes(kind)
        ? upload
        : {}),
    })
    assert.equal(res.status(), 200, kind)
  }
  const people = (await read(page)).people
  console.log(
    'PASS restricted publishing and recipient validation. Team size',
    people.length,
  )
  const actions = {
    Projects: ['Project Milestones', 'Project Documents'],
    Chat: [
      'Team Chat',
      'Project Group Chat',
      'Direct Messages',
      'File Sharing',
    ],
    HRD: ['Performance Appraisal'],
    Accounts: ['Tax Declaration', 'Bank Account Details'],
    Calendar: ['Team Meetings', 'Project Meetings', 'Meeting Schedule'],
    Profile: [
      'Emergency Contacts',
      'Education Details',
      'Experience Details',
      'KYC Documents',
      'My Documents',
      'Profile Photo',
    ],
    Settings: ['Language Preferences', 'Notification Preferences'],
  }
  const panel = page.locator('.empSpace')
  for (const [group, items] of Object.entries(actions))
    for (const name of items) {
      await visit(group, name)
      await panel.locator('input[type=search]').waitFor()
      const form = panel.locator('form')
      const recipient = form.locator('[name=recipient]').first()
      if (
        !people.length &&
        (group === 'Chat' ||
          (group === 'Calendar' && name !== 'Meeting Schedule'))
      ) {
        console.log('No fixture recipient', name)
        continue
      }
      if (await recipient.count()) {
        if (await recipient.evaluate((el) => el.tagName === 'SELECT'))
          await recipient.selectOption({ index: 1 })
        else await recipient.check()
      }
      for (const [key, value] of Object.entries({
        title: 'Test ' + name,
        detail: 'Test detail',
        day: group === 'Calendar' ? '2030-02-01T10:00' : '2030-02-01',
        project: 'Test work plan',
        amount: '56',
      })) {
        const input = form.locator('[name=' + key + ']')
        if (await input.count()) {
          if (await input.evaluate((el) => el.tagName === 'SELECT'))
            await input.selectOption({ index: 1 })
          else await input.fill(value)
        }
      }
      if (await form.locator('[name=file]').count())
        await form
          .locator('[name=file]')
          .setInputFiles({
            name: 'test.png',
            buffer: image,
            mimeType: 'image/png',
          })
      const response = page.waitForResponse(
        (r) => r.url() === root && r.request().method() === 'POST',
      )
      await form.locator('button.primary').click()
      const saved = await response
      assert.equal(saved.status(), 200, name + ' ' + (await saved.text()))
      await panel.locator('[role=status]').waitFor()
      console.log('PASS', name)
    }
  const all = await read(page)
  const file = all.entries.find((r) => r.kind === 'KYC')
  assert.deepEqual(
    await (await page.request.get(root + '/' + file.id)).body(),
    image,
  )
  assert.equal((await admin.request.get(root + '/' + file.id)).status(), 404)
  assert.equal(
    (
      await admin.request.delete(root + '/' + file.id, {
        headers: { 'x-laya': 'web' },
      })
    ).status(),
    404,
  )
  assert.equal(
    (
      await page.request.delete(root + '/' + file.id, {
        headers: { 'x-laya': 'web' },
      })
    ).status(),
    200,
  )
  assert.ok(
    !(await read(admin)).entries.some(
      (e) => e.kind === 'Bank' || e.kind === 'Appraisal',
    ),
  )
  console.log('PASS private attachment download and deletion boundaries')
  for (const [group, label, match] of [
    ['HRD', 'HR Policies', 'Issued HR policy'],
    ['HRD', 'Company Documents', 'Issued Company document'],
    ['HRD', 'Company Policies', 'Issued Company policy'],
    ['Support', 'Knowledge Base', 'Issued Knowledge article'],
    ['Reports', 'Performance Report', 'Issued Performance review'],
    ['Accounts', 'Form 16', 'Issued Form 16'],
    ['Notifications', 'Company Announcements', 'Issued Announcement'],
    ['HRD', 'Employee Documents', 'Issued Employee document'],
  ]) {
    await visit(group, label)
    await panel.getByText(match, { exact: true }).waitFor()
  }
  await visit('Profile', 'Birthday')
  const today = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Kolkata',
  }).format(new Date())
  await panel.locator('[name=month]').selectOption(today.slice(5, 7))
  await panel.locator('[name=date]').selectOption(today.slice(8))
  await panel.getByText('Share birthday with my team').click()
  await panel.getByText('Saved.', { exact: true }).waitFor()
  await page
    .locator('nav .links')
    .getByText('Dashboard', { exact: true })
    .click()
  await page.locator('.growthTable').getByText('Test work plan').waitFor()
  await page.getByRole('heading', {name:'Activity',exact:true}).waitFor()
  assert.equal(await page.locator('.growth img, .growth header, .heading small').count(), 0)
  await page
    .locator('.Birthday time')
    .getByText('Today', { exact: true })
    .first()
    .waitFor({ timeout: 1500 })
    .catch(async () =>
      assert.equal(
        await page.locator('.Birthday time').first().innerText(),
        'Today',
      ),
    )
  await page.locator('.news').getByText('Issued Announcement').waitFor()
  assert.equal(await page.locator('.growthTable table').count(), 2)
  console.log('PASS birthdays, announcements and separate tables')
  await page.screenshot({
    path: '.local/final-config/demo-growth.png',
    fullPage: true,
  })
  console.log('PASS issued publications, activity tables and dashboard heading')
}
