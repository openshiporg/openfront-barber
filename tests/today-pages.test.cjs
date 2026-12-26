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
  assert.deepEqual(validate(buildSchema(fs.readFileSync('schema.graphql','utf8')),parse(q)),[])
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
