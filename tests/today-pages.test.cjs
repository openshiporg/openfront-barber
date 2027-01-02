const fs=require('node:fs'),assert=require('node:assert/strict'),test=require('node:test')
const ts = require('typescript')
const strip = source => ts.transpile(source, {target: ts.ScriptTarget.ES2022})
const src=fs.readFileSync('features/platform/today/TodayPage.tsx','utf8')
const loader=src.slice(src.indexOf('const crumbs'),src.indexOf('  const profile =')).replace('export default ','')+'  return result\n}'
const read=async params=>{
 let args
 const page=Function('keystoneClient',strip(loader)+';return TodayPage')(async(q,v={})=>{args={q,v}})
 await page({searchParams:Promise.resolve(params)})
 return args
}
for(const [query,expected] of [[{},[0,0]],[{open:'2',completed:'2'},[60,15]],[{open:'3',completed:'4'},[120,45]],[{open:'1.5',completed:'999999999999'},[0,0]],[{open:['3'],completed:'-3'},[0,0]]]){
 test('bounded pages '+JSON.stringify(query),async()=>{
  const {q,v}=await read(query)
  assert.deepEqual([v.openSkip,v.completedSkip],expected)
  assert.match(q,/take: 61, skip: \$openSkip/)
  assert.match(q,/take: 16, skip: \$completedSkip/)
  assert.match(q,/startsAt: asc }, { id: asc }/)
  assert.match(q,/startsAt: desc }, { id: desc }/)
 })
}
{

 for(const [section,size] of [['open',60],['completed',15]]){
 test('reach first hidden row and recover from empty page '+section,()=>{
 const paginate=Function(strip(loader)+';return visitPage')()
 const data=Array.from({length:size*2+1},(_,i)=>i+1)
 const found=[]
 const other=section==='open'?'completed':'open'
 for(let n=1;n<=4;n++){
 const start=(n-1)*size
 const page=paginate(data.slice(start,start+size+1),size,section,{[section]:n,[other]:3})
 found.push(...page.rows)
 assert.equal(Boolean(page.next),n<3);assert.equal(Boolean(page.previous),n>1)
 const url=new URL(page.next||page.previous,'https://example.invalid/')
 assert.equal(url.hash,'#'+section)
 assert.equal(url.searchParams.get(other),'3')
 assert.equal(url.searchParams.get(section),String(n<3?n+1:n-1))
 if(n===4){assert.ok(page.first);assert.equal(page.rows.length,0)}
 }
 assert.deepEqual(found,data)
 })
 }
}

test('document matches stored schema; both controls connect to the route', async () => {
  const { buildSchema, validate, parse } = require('graphql')
  const {q} = await read({})
  const document = parse(q)
  assert.deepEqual(validate(buildSchema(fs.readFileSync('schema.graphql','utf8')),document),[])
  const operation = document.definitions.find(node => node.kind === 'OperationDefinition')
  const open = operation.selectionSet.selections.find(field => field.name?.value === 'appointments' && !field.alias)
  const names = open.selectionSet.selections.filter(field => field.kind === 'Field' && !field.alias).map(field => field.name.value)
  for (const field of ['status', 'paymentStatus', 'source', 'depositCents']) {
    assert.ok(names.includes(field), `Missing open appointment field for deposit label: ${field}`)
  }
  assert.match(src, /<VisitLinks label="Open appointments" page=\{active\}/)
  assert.match(src, /<VisitLinks label="Completed visits" page=\{finished\}/)
  assert.match(fs.readFileSync('app/dashboard/(admin)/platform/today/page.tsx','utf8'), /export default TodayPage/)
})

// The real Today and Settings pages as staff see them. Only the read, page chrome and child controls are stand-ins.
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const compile = (file, ports) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  })
  const out = {}
  Function('exports', 'require', outputText)(out, id => {
    if (id === 'react/jsx-runtime') return require(id)
    assert.ok(Object.hasOwn(ports, id), id)
    return ports[id]
  })
  return out
}
const mark = name => () => React.createElement('i', null, name)
const show = async (file, answer, params = {}) => renderToStaticMarkup(await compile(file, {
  '@/features/dashboard/components/PageContainer': { PageContainer: ({ title, children }) => React.createElement('main', { title }, children) },
  '@/features/dashboard/lib/keystoneClient': { keystoneClient: async () => answer },
  '@/features/shared/business-time': compile('features/shared/business-time.ts', {}),
  '../lib/ui': compile('features/platform/lib/ui.tsx', { '@/lib/utils': { cn: (...names) => names.filter(Boolean).join(' ') } }),
  'next/link': { __esModule: true, default: ({ prefetch, ...props }) => React.createElement('a', props) },
  './TodayControls': { TodayControls: mark('visit controls') }, './RefundControls': { RefundControls: mark('refund controls') },
  './SetupForm': { SetupForm: mark('create business form') }, './SettingsForm': { SettingsForm: mark('settings form') },
}).default({ searchParams: Promise.resolve(params) }))
const TODAY = 'features/platform/today/TodayPage.tsx', SETTINGS = 'features/platform/setup/SetupPage.tsx'
const failed = { success: false, error: 'internal diagnostic' }
const loaded = (barberProfiles, rest) => ({ success: true, data: { barberProfiles, appointments: [], completed: [], products: [], ...rest } })
const shop = { id: 'p', businessName: 'North', slug: 'north', timezone: 'UTC' }

test('Today: a failed read offers a retry of the same pages, not business setup', async () => {
  const html = await show(TODAY, failed, { open: '2', completed: '3' })
  assert.match(html, /role="alert"[^>]*>Appointments could not be loaded/)
  assert.match(html, /href="\?open=2&amp;completed=3"[^>]*>Try again/)
  assert.doesNotMatch(html, /Set up|No open appointments|internal diagnostic/)
})
test('Settings: a failed read never shows the form that creates a business', async () => {
  const html = await show(SETTINGS, failed)
  assert.match(html, /role="alert"[^>]*>Your business settings could not be loaded/)
  assert.match(html, /href="\/dashboard\/platform\/setup"[^>]*>Try again/)
  assert.doesNotMatch(html, /create business form|Set up|settings form|internal diagnostic/)
})
test('a barber who really has no business is still taken through setup', async () => {
  assert.match(await show(TODAY, loaded([])), /href="\/dashboard\/platform\/setup"[^>]*>Set up business/)
  assert.match(await show(SETTINGS, loaded([])), /Set up your business.*create business form/)
})
test('an existing business still sees its visits and settings', async () => {
  const visit = { id: 'a', startsAt: '2026-01-01T10:00:00Z', priceCents: 3000, depositCents: 0, status: 'confirmed', paymentStatus: 'unpaid', client: { fullName: 'Sam' } }
  const html = await show(TODAY, loaded([shop], { appointments: [visit] }))
  assert.match(html, /Sam.*visit controls/)
  assert.doesNotMatch(html, /role="alert"/)
  assert.match(await show(TODAY, loaded([shop])), /No open appointments\. Share/)
  assert.match(await show(SETTINGS, loaded([shop])), /North.*settings form/)
})

test('Today: only unpaid online requests with a positive deposit are waiting for one', async () => {
  for (const [source, depositCents, paymentStatus, status, suffix] of [
    ['phone', 0, 'unpaid', 'requested', ' · requested'],
    ['walk_in', 0, 'unpaid', 'requested', ' · requested'],
    ['phone', 500, 'unpaid', 'requested', ' · requested'],
    ['walk_in', 500, 'unpaid', 'requested', ' · requested'],
    ['online', 0, 'unpaid', 'requested', ' · requested'],
    ['online', 500, 'deposit_paid', 'requested', ' · requested'],
    ['online', 500, 'paid', 'requested', ' · requested'],
    ['online', 500, 'unpaid', 'requested', ' · waiting on deposit'],
    ['online', 1, 'unpaid', 'requested', ' · waiting on deposit'],
    ['online', 500, 'unpaid', 'confirmed', ''],
    ['phone', 0, 'unpaid', 'confirmed', ''],
  ]) {
    const visit = { id: 'v', startsAt: '2026-01-01T10:00:00Z', priceCents: 3000, source, depositCents, paymentStatus, status, client: { fullName: 'Sam', phone: '555' } }
    const html = await show(TODAY, loaded([shop], { appointments: [visit] }))
    assert.ok(html.includes('Sam · 555' + suffix + '</p>'), JSON.stringify(visit))
    assert.equal(html.includes('deposit paid'), paymentStatus === 'deposit_paid')
    assert.match(html, /id="visit-v"[^>]*tabindex="-1"/i)
    assert.match(html, /visit controls/)
  }
})

// Dates as staff read them, on a fixed day in the shop's own timezone.
const dates = async (t, now, timezone, open, completed = []) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(now) })
  const visit = (startsAt, i) => ({ id: String(i), startsAt, priceCents: 3000, depositCents: 0, status: 'confirmed', paymentStatus: 'unpaid', client: { fullName: 'Sam' }, payments: [], productSales: [] })
  const html = await show(TODAY, loaded([{ ...shop, timezone }], { appointments: open.map(visit), completed: completed.map(visit) }))
  t.mock.timers.reset()
  return [...html.matchAll(/font-medium">([^·]+) · /g)].map(match => match[1])
}
test('visits in another year show it, in both lists; this year stays short', async t => {
  assert.deepEqual(
    await dates(t, '2026-12-26T17:00:00Z', 'America/New_York', ['2026-01-02T15:00:00Z', '2026-12-28T15:00:00Z', '2027-01-02T15:00:00Z'], ['2026-12-20T15:00:00Z', '2025-12-20T15:00:00Z']),
    ['Fri, Jan 2', 'Mon, Dec 28', 'Sat, Jan 2, 2027', 'Sun, Dec 20', 'Sat, Dec 20, 2025'],
  )
})
test('the year turns at midnight in the shop, not in UTC', async t => {
  const eve = '2027-01-01T03:00:00Z', morning = '2027-01-01T15:00:00Z'
  assert.deepEqual(await dates(t, '2027-01-01T02:00:00Z', 'America/New_York', [eve, morning]), ['Thu, Dec 31', 'Fri, Jan 1, 2027'])
  assert.deepEqual(await dates(t, '2027-01-01T06:00:00Z', 'America/New_York', [eve, morning]), ['Thu, Dec 31, 2026', 'Fri, Jan 1'])
  assert.deepEqual(await dates(t, '2026-12-31T15:00:00Z', 'Asia/Tokyo', ['2026-12-31T14:00:00Z', eve]), ['Thu, Dec 31, 2026', 'Fri, Jan 1'])
})
