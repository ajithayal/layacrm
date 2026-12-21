export async function verify({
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
}) {
  await ctx.addInitScript(() => {
    window.print = () => {
      window.top.__printChecks = (window.top.__printChecks || 0) + 1
    }
  })
  await p.reload()
  const btn = async (n) => click(n, p.locator('.apProfile'))
  const fill = (k, v) => field(k).fill(String(v))
  const add = async () => {
    await click('Add New Asset')
    await field('title').waitFor()
  }
  await add()
  await btn('Save asset')
  await visible('Required')
  await fill('title', 'Atlas engineering laptop')
  await btn('Save draft')
  await visible('Draft saved. Resume it from IT assets.')
  p.once('dialog', d=>d.message()==='Discard unsaved asset changes?'?d.accept():d.dismiss())
  await btn('Cancel')
  await click('Resume draft')
  assert.equal(await field('title').inputValue(), 'Atlas engineering laptop')
  p.once('dialog', d=>d.message()==='Discard unsaved asset changes?'?d.accept():d.dismiss())
  await btn('Reset form')
  assert.equal(await field('title').inputValue(), '')
  const types = [
    'Laptop',
    'Desktop',
    'Server',
    'Mouse',
    'Keyboard',
    'Monitor',
    'Printer',
    'Switch',
    'Router',
    'Firewall',
    'NAS',
    'UPS',
    'CCTV Camera',
    'Access Point',
    'Mobile Phone',
    'Tablet',
    'Rack',
    'Furniture',
    'Other Equipment',
  ]
  const checks = [
    'cpu',
    'ram',
    'raid',
    'dpi',
    'layout',
    'resolution',
    'speed',
    'poe',
    'wan',
    'throughput',
    'bays',
    'runtime',
    'lens',
    'wifi',
    'screen',
    'storage',
    'rackUnits',
    'material',
    'specification',
  ]
  for (const [i, t] of types.entries()) {
    await field('type').selectOption(t)
    await field(checks[i]).waitFor()
    await p.waitForTimeout(320)
    await visible('QR verified')
    assert.equal(await p.locator('.labelLibrary button').count(), 11)
    console.log(
      'PASS',
      t,
      await p.locator('.proofCaption span').first().innerText(),
    )
  }
  await field('type').selectOption('Laptop')
  for (const k of [
    'Thermal',
    'Micro',
    'Industrial',
    'Vertical',
    'Horizontal',
    'Corporate',
    'Rack',
    'Category',
    'Custom',
    'Compact',
    'Branded',
  ]) {
    await p
      .locator('.labelLibrary button')
      .filter({ hasText: k })
      .first()
      .click()
    await p.waitForTimeout(330)
    await visible('QR verified')
  }
  await p.locator('[aria-label="Template name"]').fill('QA Blue')
  await btn('Set category default')
  await visible('Template saved.')
  if(!await field('custom:Dock serial').count()){
  await p.locator('[aria-label="Custom field name"]').fill('Dock serial')
  await btn('Add custom field')
  }
  const serial='QA-'+Date.now()
  const values = {
    title: 'Atlas engineering laptop',
    group: 'Office',
    subcategory: 'Ultrabook',
    make: 'Sample',
    model: 'Air',
    serial: serial,
    description: 'Design workstation',
    cpu: '8 cores',
    ram: '16 GB',
    ssd: '1 TB',
    hdd: 'None',
    os: 'OS',
    mouse: 'Wired',
    bag: 'Yes',
    lan: 'AA:BB:CC:DD:00:11',
    wlan: 'AA:BB:CC:DD:00:12',
    userAccount: 'Test',
    adminAccount: 'Local',
    vendor: 'Supplier',
    purchaseOrder: 'PO-91',
    invoice: 'INV-22',
    purchaseDate: '2026-09-01',
    price: '1100',
    gst: '18',
    usefulLife: '5',
    residual: '50',
    warrantyStart: '2026-09-01',
    warrantyEnd: '2027-09-01',
    provider: 'Services',
    amcStart: '2027-09-02',
    amcEnd: '2028-09-01',
    support: 'IT help',
    siteBranch: 'HQ',
    location: 'Chennai',
    department: 'IT',
    division: 'Systems',
    floor: '3',
    area: 'Suite',
    rack: 'A',
    building: 'Centre',
    manager: 'Team lead',
    assignedDate: '2026-10-09',
    custodian: 'Tester',
    comments: 'Initial',
    notes: 'Internal only',
    tags: 'new, lab',
    remarks: 'Reviewed',
    'custom:Dock serial': 'TEST-0001',
    due: '2027-09-01',
  }
  for (const [k, v] of Object.entries(values)) await fill(k, v)
  await field('stage').selectOption('Assigned')
  await field('warrantyType').selectOption('Manufacturer')
  await field('depreciation').selectOption('Straight line')
  await field('payment').selectOption('Paid')
  assert.equal(await field('total').inputValue(), '1,298.00')
  await p
    .locator('.apHero input[type=file]')
    .setInputFiles({
      name: 'photo.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64',
      ),
    })
  await p.locator('.apPhoto img').waitFor()
  await p
    .locator('[aria-label="Document type"]')
    .selectOption('Purchase invoice')
  await p.locator('.apDrop').evaluate((el) => {
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(
      new File(['%PDF-1.4\n%%EOF'], 'invoice.pdf', { type: 'application/pdf' }),
    )
    el.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer }))
  })
  await p.locator('.docName').filter({ hasText: 'invoice.pdf' }).click()
  await p.locator('iframe[title="Document preview"]').waitFor()
  await field('warrantyEnd').fill('2025-01-01')
  await btn('Save asset')
  await visible('Choose an expiry on or after the start date.')
  await field('warrantyEnd').fill(values.warrantyEnd)
  await layout('qa-form')
  const laptopTag = await field('tag').inputValue()
  await btn('Save & print sticker')
  await p.locator('.viewHero').waitFor()
  await p.waitForFunction(() => window.__printChecks === 1)
  await p
    .getByText(/Asset saved.*Print dialog/)
    .first()
    .waitFor()
  const link = p.url()
  assert.ok(link.includes('#asset/'))
  console.log('PASS create, attachments, draft, validation, print fallback')
  await p.reload()
  await p.locator('.viewHero').waitFor()
  await btn('Edit asset')
  for (const [k, v] of Object.entries(values))
    assert.equal(await field(k).inputValue(), v, k)
  assert.equal(await p.locator('.docName').count(), 2)
  await fill('title', 'New device name')
  await btn('Save asset')
  await p.locator('.viewHero').waitFor()
  await p.locator('.apActions').waitFor({ state: 'hidden' })
  await p.reload()
  await visible('New device name')
  await btn('Assign asset')
  await fill('custodian', 'Team two')
  await btn('Save asset')
  await p.locator('.viewHero').waitFor()
  await p.reload()
  await btn('Transfer asset')
  await fill('floor', '6')
  await btn('Save asset')
  await p.locator('.viewHero').waitFor()
  await p.reload()
  await p.locator('[aria-label="Service note"]').fill('Battery replaced')
  await btn('Log service')
  await p.locator('#block-service').getByText('Battery replaced').waitFor()
  await p
    .locator('#block-transfers')
    .getByText('Transfer', { exact: true })
    .first()
    .waitFor()
  assert.equal(p.url(), link)
  await download(() => btn('Download PDF'), 'qa-asset.pdf')
  await btn('Print sticker')
  await p.waitForFunction(() => window.__printChecks === 1)
  await p
    .getByText(/Print dialog opened/)
    .first()
    .waitFor()
  await p.reload()
  await btn('More actions')
  await btn('Sticker center')
  await click('Print History',p.locator('.moduleRail'))
  await p.locator('.apJob').first().waitFor()
  await click('Failed')
  await click('Retry')
  await p.waitForFunction(() => window.__printChecks === 1)
  await click('Asset Inventory',p.locator('.mainLinks'))
  await add()
  await fill('title', 'Sample printer')
  await field('type').selectOption('Printer')
  await fill('serial', serial)
  await btn('Save asset')
  await visible('Serial number already registered.')
  await fill('serial', serial+'-B')
  await p.locator('.labelControls input[type=checkbox]').check()
  const printerTag = await field('tag').inputValue()
  await btn('Save & auto print')
  await p.locator('.viewHero').waitFor()
  await p.waitForFunction(() => window.__printChecks === 2)
  console.log(
    'PASS readback, edit, assignment, transfer, service, PDF, queue, retry, serial conflict, auto print',
  )
  await p.reload()
  await btn('More actions')
  await btn('Sticker center')
  await click('Clear selection')
  for (const id of [laptopTag, printerTag]) {
    await p.locator('.labelPick label').filter({ hasText: id }).locator('input').check()
  }
  await p.locator('.centerPage select').nth(1).selectOption('A4')
  await p.locator('.a4preview img').first().waitFor()
  await click('Verify QR scans')
  await visible('2 QR codes verified against their asset links.')
  await click('Print selected')
  await p.waitForFunction(() => window.__printChecks === 1)
  await p.getByText(/Print dialog opened/).first().waitFor()
  await click('Test print first label')
  await p.waitForFunction(() => window.__printChecks === 2)
  console.log('PASS A4 mixed batch and test-label dialog')
}
