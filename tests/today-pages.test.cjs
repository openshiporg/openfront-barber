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
