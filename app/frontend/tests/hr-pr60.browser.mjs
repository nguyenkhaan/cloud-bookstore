import assert from 'node:assert/strict'
import { writeFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
const root = fileURLToPath(new URL('..', import.meta.url))
const require = createRequire(`${root}/package.json`)
const { createServer } = await import(pathToFileURL(require.resolve('vite')))
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const htmlPath = `${root}/pr60-review.html`
const entryPath = `${root}/pr60-review.tsx`
await writeFile(htmlPath, '<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/pr60-review.tsx"></script></body></html>')
await writeFile(entryPath, `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { AuthContext } from '/src/context/AuthProvider'
import { PermissionsProvider } from '/src/context/PermissionsProvider'
import { IntegratedAttendanceWorkspace } from '/src/features/hr/components/IntegratedAttendanceWorkspace'
import { privateClient } from '/src/api/client'
import '/src/index.css'
const user = { id: 'employee-1', name: 'Admin', email: 'admin@test.io', role: 'Quản trị viên', roleCode: 'ADMIN' }
const permissions = ['HrAttendance.List', 'HrShifts.List', 'HrRequests.Create', 'HrPayroll.GetPeriod', 'HrPayroll.Initialize', 'HrPayroll.Approve']
const client = new QueryClient({defaultOptions:{queries:{retry:false}}})
client.setQueryData(['role-permissions', user.id, user.email, user.roleCode], permissions)
window.requests = []
privateClient.defaults.adapter = async config => {
  const body = typeof config.data === 'string' ? JSON.parse(config.data) : config.data
  window.requests.push({method:config.method, url:config.url, body})
  await new Promise(resolve => setTimeout(resolve, 150))
  let data
  if(config.url === '/settings/my-permissions') data=permissions
  else if(config.url === '/hr/shifts') data={items:[],totalPages:1}
  else if(config.url === '/hr/attendance') data={summary:{standardMinutes:0,overtimeMinutes:0,lateShifts:0,missingCheckoutShifts:0},records:{items:[],page:1,totalPages:1,totalCount:0}}
  else if(config.url === '/hr/requests') data={id:'request-1',requestCode:'HR-1',type:'ATTENDANCE_EXPLANATION',applyDate:body.applyDate,shiftNo:1,status:'PENDING',requesterName:'Admin',history:[]}
  else if(config.url.includes('/hr/payroll/periods/')) data={periodKey:'12/2026',exists:false,status:'DRAFT',rows:[],batches:[],history:[]}
  else throw new Error('Unexpected request '+config.url)
  return {data,status:200,statusText:'OK',headers:{},config}
}
createRoot(document.getElementById('root')).render(<QueryClientProvider client={client}><AuthContext.Provider value={{session:{authenticated:true,user}}}><PermissionsProvider><MemoryRouter><IntegratedAttendanceWorkspace isAdminView={true}/></MemoryRouter></PermissionsProvider></AuthContext.Provider></QueryClientProvider>)
`)
let server, browser
try {
  server = await createServer({root,server:{host:'127.0.0.1',port:5196,strictPort:true,hmr:false}})
  await server.listen()
  browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox']})
  const page = await browser.newPage({viewport:{width:1440,height:1000}})
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  page.setDefaultTimeout(8000)
  await page.goto('http://127.0.0.1:5196/pr60-review.html')
  await page.waitForLoadState('networkidle')
  await page.getByRole('button',{name:'Giải trình vắng mặt hoặc thiếu chấm công'}).click()
  const inputs = page.locator('input[type=datetime-local]')
  assert.equal(await inputs.count(),2,'Overnight corrections require an explicit date for each timestamp')
  await page.getByLabel('Ngày cần giải trình').fill('2026-11-20')
  await inputs.nth(0).fill('2026-11-20T23:00')
  await inputs.nth(1).fill('2026-11-21T02:00')
  await page.getByLabel('Lý do giải trình').fill('Ca qua đêm, quên chấm công')
  for(const width of [390,768,1440]){
    await page.setViewportSize({width,height:1000})
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'Horizontal overflow at '+width)
    await page.keyboard.press('Tab')
    assert.equal(await page.evaluate(()=>document.activeElement!==document.body),true)
  }
  await page.getByRole('button',{name:'Gửi giải trình',exact:true}).click()
  await page.waitForFunction(()=>window.requests.some(r=>r.method==='post' && r.url==='/hr/requests'))
  const request=await page.evaluate(()=>window.requests.find(r=>r.method==='post' && r.url==='/hr/requests').body)
  assert.equal(request.applyDate,'2026-11-20')
  assert.equal(request.correctCheckInAt,'2026-11-20T23:00:00+07:00')
  assert.equal(request.correctCheckOutAt,'2026-11-21T02:00:00+07:00')
  await page.waitForFunction(()=>!document.querySelector('textarea'))
  await page.getByRole('button',{name:'Khóa công tháng',exact:true}).click()
  await page.waitForFunction(()=>window.requests.some(r=>r.url.endsWith('/approve')))
  const actions=await page.evaluate(()=>window.requests.filter(r=>r.method==='post' && r.url.includes('/hr/payroll/periods/')).map(r=>r.url.split('/').at(-1)))
  assert.deepEqual(actions,['initialize','approve'])
  assert.deepEqual(errors,[])
  console.log('PASS: overnight correction payload, initialize before approve, keyboard and 390/768/1440px layouts')
} finally {
  await browser?.close()
  await server?.close()
  await rm(htmlPath,{force:true})
  await rm(entryPath,{force:true})
}
