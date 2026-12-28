import assert from 'node:assert/strict'
import { writeFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const require = createRequire(`${root}/package.json`)
const { createServer } = await import(pathToFileURL(require.resolve('vite')))
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const htmlPath = `${root}/inventory-review.html`
const entryPath = `${root}/inventory-review.tsx`
await writeFile(htmlPath, '<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/inventory-review.tsx"></script></body></html>')
await writeFile(entryPath, `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AxiosError } from 'axios'
import { InventoryCountPanel } from '/src/features/catalog/components/inventory-check/InventoryCountPanel'
import { privateClient } from '/src/api/client'
import '/src/index.css'
const copies = ['BC00000001', 'BC00000002'].map((copyBarcode,i)=>({id:'copy-'+i,copyBarcode,titleName:'Đầu sách '+i,status:'AVAILABLE',shelfCode:'A1',sellingPrice:30000,rentalRate:2000}))
const makeCount = (id,status) => ({id,countCode:'KK-'+id,scopeLabel:'Kiểm kê kệ A1',shelfCode:'A1',categoryId:null,seriesId:null,status,expectedCount:2,scannedCount:0,varianceCount:0,createdAdjustmentRequestCount:0,note:null,createdBy:'warehouse',createdByName:'Nhân viên kho',createdAt:'2026-12-26T01:00:00Z',closedBy:null,closedByName:null,closedAt:null,lines:copies.map((copy,i)=>({id:id+'-line-'+i,copyId:copy.id,copyBarcode:copy.copyBarcode,titleName:copy.titleName,expectedStatus:'AVAILABLE',observedStatus:null,isScanned:false,scannedAt:null,varianceType:null,adjustmentRequestId:null}))})
let counts = Array.from({length:10},(_,i)=>makeCount('recent-'+i,'CLOSED')).concat(makeCount('older','IN_PROGRESS'))
window.requests = []
privateClient.defaults.adapter = async config => {
  const body = typeof config.data === 'string' ? JSON.parse(config.data) : config.data
  window.requests.push({method:config.method,url:config.url,params:config.params,body})
  let data
  if (config.url === '/inventory-counts' && config.method === 'get') {
    const page=Number(config.params.Page),pageSize=Number(config.params.PageSize)
    data={items:counts.slice((page-1)*pageSize,page*pageSize),page,pageSize,totalCount:counts.length,totalPages:Math.ceil(counts.length/pageSize),hasPreviousPage:page>1,hasNextPage:page*pageSize<counts.length}
  } else if (config.url === '/inventory-counts' && config.method === 'post') {
    data=makeCount('created','IN_PROGRESS'); counts.unshift(data)
  } else {
    const [, , id, action] = config.url.split('/')
    data=counts.find(count=>count.id===id)
    if (!data) throw new Error('Unexpected request '+config.url)
    if (action === 'cancel') data.status='CANCELLED'
    if (action === 'scan') {
      const line=data.lines.find(line=>line.copyBarcode===body.copyBarcode)
      if (line.isScanned) throw new AxiosError('Conflict','ERR_BAD_REQUEST',config,null,{data:{message:'Bản sách đã được quét.'},status:409,statusText:'Conflict',headers:{},config})
      line.isScanned=true; line.observedStatus=body.observedStatus || line.expectedStatus; data.scannedCount++
    }
    if (action === 'close') {
      data.status='CLOSED'; data.varianceCount=data.expectedCount-data.scannedCount
      data.createdAdjustmentRequestCount=data.varianceCount
      data.lines.filter(line=>!line.isScanned).forEach(line=>{line.varianceType='MISSING';line.adjustmentRequestId='request-1'})
    }
  }
  return {data:structuredClone(data),status:200,statusText:'OK',headers:{},config}
}
const client=new QueryClient({defaultOptions:{queries:{retry:false}}})
const details = new URLSearchParams(location.search).get('details') !== '0'
const allowed = new URLSearchParams(location.search).get('allowed') !== '0'
createRoot(document.getElementById('root')).render(<QueryClientProvider client={client}><main className="min-w-0 p-2"><InventoryCountPanel canReadCounts={allowed} canReadCountDetails={details} canCreateCount={details} canScanCount={details} canCloseCount={details} canCancelCount={details} categoryOptions={[]} seriesOptions={[]} seriesFetching={false} onSeriesSearchChange={()=>{}} selectedCopies={copies} onClearSelectedCopies={()=>{}} onOpenRequestsModal={()=>{}}/></main></QueryClientProvider>)
`)
let server, browser
try {
  server = await createServer({root,server:{host:'127.0.0.1',port:5197,strictPort:true,hmr:false}})
  await server.listen()
  browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox']})
  const page = await browser.newPage({viewport:{width:1440,height:1000}})
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  page.on('dialog',dialog=>dialog.accept())
  page.setDefaultTimeout(10000)
  const url='http://127.0.0.1:5197/inventory-review.html'
  await page.goto(url)
  await page.waitForLoadState('networkidle')
  await page.getByRole('button',{name:'Trang phiên sau',exact:true}).click()
  await page.getByRole('button',{name:'Hủy đợt & Mở khóa',exact:true}).click()
  await page.waitForFunction(()=>window.requests.some(r=>r.url==='/inventory-counts/older/cancel'))
  await page.getByRole('button',{name:'Mở phiên cho 2 bản đã chọn',exact:true}).click()
  const scan=page.getByLabel('Quét CopyBarcode trong phiên KK-created')
  await scan.waitFor()
  const create=await page.evaluate(()=>window.requests.find(r=>r.url==='/inventory-counts'&&r.method==='post').body)
  assert.deepEqual(create.copyBarcodes,['BC00000001','BC00000002'])
  assert.equal(create.copyIds,undefined)
  await scan.fill('BC00000001')
  await page.getByRole('button',{name:'Ghi nhận quét',exact:true}).click()
  await page.waitForFunction(()=>document.querySelector('#inv-count-scan-barcode')?.value==='')
  await scan.fill('BC00000001')
  await page.getByRole('button',{name:'Ghi nhận quét',exact:true}).click()
  await page.getByRole('alert').filter({hasText:'Bản sách đã được quét.'}).waitFor()
  assert.equal(await scan.inputValue(),'BC00000001')
  for(const width of [390,768,1440]) {
    await page.setViewportSize({width,height:1000})
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'Horizontal overflow at '+width)
    await scan.focus()
    await page.keyboard.press('Tab')
    assert.equal(await page.evaluate(()=>document.activeElement!==document.body),true)
  }
  await page.getByRole('button',{name:'Hoàn tất & Đối chiếu',exact:true}).click()
  await page.getByRole('button',{name:'Xem 1 chênh lệch chờ duyệt',exact:true}).waitFor()
  assert.deepEqual(await page.evaluate(()=>window.requests.find(r=>r.url.endsWith('/close')).body),{createAdjustmentRequestsForVariances:true})
  await page.goto(url+'?details=0')
  await page.waitForLoadState('networkidle')
  await page.getByRole('button',{name:'Làm mới',exact:true}).click()
  await page.waitForLoadState('networkidle')
  assert.equal(await page.evaluate(()=>window.requests.some(r=>r.url!=='/inventory-counts')),false,'List permission must not fetch a detail, even via refresh')
  assert.equal(await page.locator('#inv-count-scan-barcode').count(),0)
  await page.goto(url+'?allowed=0')
  await page.waitForLoadState('networkidle')
  assert.equal(await page.getByRole('region',{name:'Phiên kiểm kê theo phạm vi'}).count(),0)
  assert.equal(await page.evaluate(()=>window.requests.length),0)
  assert.deepEqual(errors,[])
  console.log('PASS: older active count pagination, cancel, CopyBarcode create, duplicate scan, close with variance, list/detail permissions, keyboard and 390/768/1440px layouts')
} finally {
  await browser?.close()
  await server?.close()
  await rm(htmlPath,{force:true})
  await rm(entryPath,{force:true})
}
