const {test} = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const source = require('node:fs').readFileSync('features/storefront/BookingFlow.tsx','utf8')
// Extract only the availability effect, its local state and Time fieldset.
const begin = source.indexOf('  const [slots, setSlots]')
const end = source.indexOf('  return (\n    <form', begin)
const legend = source.indexOf('>Time</legend>',end)
const first = source.lastIndexOf('<fieldset',legend)
const last = source.indexOf('</fieldset>',legend)
assert.ok(begin>0 && end>begin && first>end && last>first)
const fragment = 'export function view(date,serviceId){\n' + source.slice(begin,end) +
  'return {error,slot,tree:(' + source.slice(first,last+11) + ')}}'
assert.ok(!fragment.includes('onSubmit') && !fragment.includes('book('))
const parsed = ts.transpileModule(fragment,{fileName:'times.tsx',reportDiagnostics:true,
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}})
assert.deepEqual(parsed.diagnostics,[])
function fixture(){
  const cells=[], calls=[]
  let cursor=0, effect
  const bindings={slug:'shop',services:[{id:'cut'}],timezone:'UTC',Btn:'button',useTransition:()=>[false,()=>assert.fail()],
    useState(init){const k=cursor++; if(!(k in cells))cells[k]=init
      return [cells[k],v=>{cells[k]=typeof v==='function'?v(cells[k]):v}]},
    useEffect(fn,deps){if(!effect || deps.some((x,i)=>x!==effect.deps[i])){effect?.cleanup();effect={deps,cleanup:fn()}}},
    loadSlots:(...args)=>new Promise((resolve,reject)=>calls.push({args,resolve,reject})),
  }
  const api={}
  Function('exports','require',...Object.keys(bindings),parsed.outputText)(api,require,...Object.values(bindings))
  return {calls,view(date='2030-03-01') {cursor=0;const {tree,...state}=api.view(date,'cut');return {...state,body:tree.props.children[1]}}}
}
const tick=()=>new Promise(resolve=>setImmediate(resolve))
const empty={success:true,data:[]}
for(const reject of [false,true]) test(reject?'rejection is recoverable':'failure is not an empty day', async()=>{
  const f=fixture();f.view()
  if(reject) f.calls[0].reject(Error('transport'))
  else f.calls[0].resolve({success:false,error:'Unavailable'})
  await tick()
  const {body,error}=f.view()
  assert.equal(body.props.role,'alert');assert.equal(error,null)
  const retry=body.props.children.find(x=>x?.type==='button')
  assert.equal(retry.props.type,'button');assert.equal(retry.props.children,'Try again')
  retry.props.onClick();f.view();assert.equal(f.calls.length,2)
  assert.deepEqual(f.calls[1].args,f.calls[0].args)
  f.calls[1].resolve({success:true,data:['2030-03-01T15:00Z']});await tick()
  const choice=f.view().body.props.children[0]
  assert.equal(choice.props.type,'button');choice.props.onClick()
  assert.equal(f.view().slot,'2030-03-01T15:00Z')
})
test('no day: prompt without a lookup',()=>{
  const f=fixture();assert.equal(f.view('').body.props.children,'Choose a service and day.');assert.equal(f.calls.length,0)
})
test('a late failure cannot overwrite a newer empty day',async()=>{
  const f=fixture(), next='2030-03-02';f.view();f.view(next)
  f.calls[1].resolve(empty);await tick();f.calls[0].resolve({success:false,error:'old'});await tick()
  const {body,error}=f.view(next);assert.match(body.props.children,/No times open/);assert.equal(error,null)
})
