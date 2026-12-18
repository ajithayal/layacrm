import {checkProjects} from './project-check.mjs'
import {checkSpace} from './employee-space-check.mjs'
let qaAdmin
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import { chromium } from 'playwright'

const origin = process.env.LAYA_ORIGIN
const temporary = process.env.TEST_PASS
const browser = await chromium.launch({ channel: 'chrome' })
const directory = '.local/final-config'
fs.mkdirSync(directory, { recursive: true })

try {
  for (const [name, username, role] of [
    ['crm-admin', 'admin', 'Company CRM Administrator'],
    ['md', 'md', 'MD'],
    ['platform', 'superadmin@example.invalid', 'Platform Administrator'],
  ]) {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 960 },
      extraHTTPHeaders: { 'x-laya': 'web' },
    })
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    const platform = name === 'platform'
    const url = origin + '/org/layatech-demo/login'
    async function start(password) {
      await page.goto(url)
      if (platform) await page.getByRole('button', {name:'Platform administrator login'}).click()
      await page.locator('[name=email]').fill(username)
      await page.locator('[name=password]').fill(password)
      await page.getByRole('button',{name:'Sign in',exact:true}).click()
    }

    await start(temporary)
    await page.getByLabel('New password', {exact:true}).waitFor()
    assert.ok(!(await context.cookies()).some((cookie) => ['laya','platform'].includes(cookie.name)))
    const password = randomBytes(24).toString('base64url')
    await page.getByLabel('New password',{exact:true}).fill(password)
    await page.getByLabel('Confirm new password',{exact:true}).fill(password)
    await page.getByRole('button',{name:'Change password and sign in'}).click()
    if (platform) {
      await page.getByRole('button',{name:'Sign out'}).first().waitFor()
      assert.equal((await page.request.get(origin+'/api/v1/admin/dashboard/overview')).status(),200)
      assert.equal((await page.request.get(origin+'/api/v1/workspace')).status(),401)
    } else {
      const card = page.locator('#ess-attendance')
      await card.getByRole('button',{name:'Punch in',exact:true}).click()
      await card.getByText('Present',{exact:true}).waitFor()
      await page.waitForFunction(() => document.querySelector('.attElapsed')?.textContent !== '00:00:00')
      const stamp = await card.locator('time').first().getAttribute('datetime')
      await page.reload()
      await card.getByText('Present',{exact:true}).waitFor()
      assert.equal(await card.locator('time').first().getAttribute('datetime'),stamp)
      await page.screenshot({path: directory+'/'+name+'.png'})
      await card.getByRole('button',{name:'Punch out',exact:true}).click()
      await card.locator('time').nth(1).waitFor()
      const workspace = await (await page.request.get(origin+'/api/v1/workspace')).json()
      assert.equal(workspace.user.role,role)
      assert.equal(await page.locator('nav .links details').count(),0)
      assert.equal((await page.request.get(origin+'/api/v1/admin/dashboard/overview')).status(),403)
    }
    await page.getByRole('button',{name:'Sign out',exact:true}).first().click()
    await page.locator('[name=email]').waitFor()
    await start(password)
    await page.getByRole('button',{name:'Sign out',exact:true}).first().waitFor()
    if (platform) await page.screenshot({ path: directory+'/platform.png' })
    assert.deepEqual(errors,[])
    console.log('PASS',name,platform ? 'separate platform account' : 'personal attendance and flat navigation')
    if(name==='crm-admin'&&process.env.QA_PG_PORT)qaAdmin=page
    else await context.close()
  }

  if(process.env.QA_PG_PORT && origin.startsWith('http://127.0.0.1:')){
    const page=await browser.newPage()
    page.setDefaultTimeout(8000)
    const login=async pw=>{
      await page.goto(origin+'/org/layatech-demo/login')
      await page.locator('[name=email]').fill('employee')
      await page.locator('[name=password]').fill(pw)
      await page.getByRole('button',{name:'Sign in',exact:true}).click()
      await page.locator('#ess-attendance').waitFor()
    }
    await login(temporary)
    const visit=async (group,item)=>{
      await page.locator('nav .links').getByText(group,{exact:true}).click()
      await page.locator('.moduleLinks').getByText(item,{exact:true}).click()
    }
    const desk=page.locator('.empSpace')
    await checkProjects(page,qaAdmin,visit,origin)
    await visit('Projects','Project Timesheets')
    await desk.locator('[name=title]').fill('Test hours')
    await desk.locator('[name=project]').fill('Test work plan')
    await desk.locator('[name=day]').fill('2026-12-17')
    await desk.locator('[name=amount]').fill('90')
    await desk.locator('form button').click()
    await desk.getByText('Saved.',{exact:true}).waitFor()
    await visit('Reports','Project Timesheet Report')
    await desk.getByText(/1.50 hours/).waitFor()
    console.log('PASS project tracking and timesheet report')
    await checkSpace(page,qaAdmin,visit,origin)
    await visit('Requests','IT Access Request')
    await page.locator('.employeeDesk textarea').fill('Isolated browser check')
    await page.getByText('Submit for review',{exact:true}).click()
    await page.getByText(/Submitted for review/).first().waitFor()
    await visit('Requests','Pending Requests')
    await page.locator('#ess-reports').getByText(/Isolated browser check/).first().waitFor()
    await visit('Profile','Change Password')
    const next=randomBytes(24).toString('base64url')
    for(const [field,value] of Object.entries({password:temporary,replacement:next,repeat:next}))
      await page.locator('.employeeDesk [name='+field+']').fill(value)
    await page.locator('.employeeDesk button').click()
    await page.getByText(/Password updated/).waitFor()
    await visit('Settings','Logout')
    await page.locator('[name=email]').waitFor()
    await login(next)
    console.log('PASS employee service submission, pending history, password change, logout and re-login')
  }
} finally {
  await browser.close()
}
