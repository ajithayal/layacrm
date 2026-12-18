// Only run against the disposable local PostgreSQL test service, with CRM_BOOTSTRAP=only-for-disposable-browser-test.
import {chromium,expect} from '@playwright/test'
import {randomUUID} from 'node:crypto'
const browser=await chromium.launch({channel:'msedge'})
const url='http://127.0.0.1:8011/'
const page=await browser.newPage({baseURL:url,extraHTTPHeaders:{'x-laya':'web'}})
page.setDefaultTimeout(12000)
const errors=[]
page.on('pageerror',err=>errors.push(err.message))
const click=name=>page.getByRole('button',{name,exact:true}).click()
const fill=(s,v)=>page.getByLabel(s).first().fill(v)
const form=page.locator('form')
const email='browser@example.org',password='QA-only-browser-2026',slug='qa-'+randomUUID().slice(0,8)
async function snapshot(view){
for(const width of [1920,1440,1366,1024,768,390]){
await page.setViewportSize({width,height:900})
await page.evaluate(()=>document.fonts.ready)
const extra=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
if(extra>0)errors.push(view+' '+width+' overflow '+extra)
await page.screenshot({path:'.local/'+view+width+'.png',fullPage:true})
}
await page.setViewportSize({width:1366,height:900})
}
try{
const api=async(path, data)=>{
const response=await page.request.post('api/v1/'+path,{data})
if(!response.ok())throw Error(path+' '+response.status())
return response.json()
}
if((await (await page.request.get('api/v1/entry')).json()).bootstrap)
await api('platform/bootstrap',{key:'only-for-disposable-browser-test',email,password})
await api('platform/login',{email,password})
const {token}=await api('platform/invite',{email})
await api('platform/logout',{})
await page.goto(url)
await page.getByText('Create new organization').waitFor()
await snapshot('signin')
await click('Create new organization')
await fill('Invitation code',token)
await click('Continue setup')
await fill('Legal company name','QA Browser Co')
await fill('Display name',slug)
await fill('Official email',email)
await snapshot('wizard')
for(let i=1;i<=7;i++){
await page.getByText('Step '+i+' of 8').waitFor()
if(i===2){await fill('Tenant code',slug);await fill('Workspace name',slug)}
if(i===5){await fill('First name','Browser');await fill('Last name','Owner');await fill('Username','owner');await fill('Password ·',password);await fill('Confirm password',password)}
await click('Next step')
}
await page.getByRole('checkbox',{name:/confirm the organization/}).check()
await click('Launch workspace')
await click('Continue to sign in')
await form.locator('[name=email]').fill(email)
await form.locator('[name=password]').fill(password)
await click('Sign in')
await page.getByRole('heading',{name:'Company settings'}).waitFor()
await page.reload()
await page.getByRole('heading',{name:'Company settings'}).waitFor()
await snapshot('company')
await click('Branding')
await expect(page.getByLabel('Workspace name')).toHaveValue(slug)
await click('Departments')
await fill('New department','Quality')
await click('Save settings')
await page.getByText('Quality',{exact:true}).waitFor()
await click('Branches')
await fill('Branch name','West')
await fill('Branch code','WEST')
await click('Save settings')
await page.getByText('West',{exact:true}).waitFor()
await click('Dark mode')
await page.screenshot({path:'.local/dark.png'})
await page.locator('.avatar').click()
await click('Sign out / Switch organization')
await page.getByText('Create new organization').waitFor()
console.log('Browser flow completed',errors)
if(errors.length)process.exitCode=1
}catch(e){console.log((await page.locator('body').innerText()).slice(-400),errors);throw e}finally{await browser.close()}
