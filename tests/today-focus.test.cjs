// Closing a visit on Today removes its card, with the button that was just pressed. Keyboard staff must keep their place in the list.
// The real page and controls over a small stand-in page that drops focus the way a browser does. Commands are stand-ins; no visit is changed.
const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const ts = require('typescript')

function load(file, ports, globals = {}) {
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
    fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  })
  const out = {}
  Function('exports', 'require', ...Object.keys(globals), outputText)(out, id => {
    assert.ok(Object.hasOwn(ports, id), id)
    return ports[id]
  }, ...Object.values(globals))
  return out
}
const jsx = (type, props, key) => ({ type, props, key })
const text = node => Array.isArray(node) ? node.map(text).join('') : node?.props ? text(node.props.children) : typeof node === 'string' ? node : ''
/** Whose card it is, read from what it says. */
const who = node => text(node).match(/Ana|Ben|Cal|Dee|New/)[0]
const settle = () => new Promise(setImmediate)

async function today(...names) {
  const body = {}, document = { body, activeElement: body, getElementById: id => [...page.values()].find(element => element.id === id) ?? null }, window = { location: { href: '/today' }, confirm: () => true }
  const mounted = new Map(), page = new Map(), replies = []
  let hooks, index
  const changed = (before, deps) => !before || deps.some((value, i) => value !== before[i])
  const react = {
    useRef: value => hooks.slots[index++] ??= { current: value },
    useState(value) { const slot = hooks.slots[index++] ??= { value }; return [slot.value, next => { slot.value = typeof next === 'function' ? next(slot.value) : next }] },
    useTransition() { const slot = hooks.slots[index++] ??= { pending: false }; return [slot.pending, run => { slot.pending = true; run().finally(() => { slot.pending = false }) }] },
    useEffect(run, deps) { const slot = hooks.slots[index++] ??= {}; if (changed(slot.deps, deps)) { slot.deps = deps; hooks.due.push(() => { slot.stop?.(); slot.stop = run() }) } },
  }
  const command = () => new Promise(resolve => replies.push(resolve))
  const { TodayControls } = load('features/platform/today/TodayControls.tsx', {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx }, 'next/navigation': { useRouter: () => ({ refresh() {} }) },
    '../lib/ui': { Btn: 'button', Field: 'label', Notice: 'p' }, './actions': { noShow: command, cancelAppointment: command, checkOut: command },
  }, { document, window, FormData: class {} })
  const data = { barberProfiles: [{ slug: 'north', timezone: 'UTC' }], completed: [], products: [] }
  const { default: TodayPage } = load('features/platform/today/TodayPage.tsx', {
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' }, '@/features/dashboard/components/PageContainer': { PageContainer: 'main' },
    '@/features/shared/business-time': { businessDateParts: () => ({}) }, '../lib/ui': { money: String }, './TodayControls': { TodayControls }, './RefundControls': {}, 'next/link': { default: 'a' },
    '@/features/dashboard/lib/keystoneClient': { keystoneClient: async () => ({ success: true, data: { ...data, appointments: names.map(id => ({ id, startsAt: '2026-01-01T10:00:00Z', client: { fullName: id } })) } }) },
  })
  const put = (key, node, card, list) => {
    const element = page.get(key) ?? { focus() { document.activeElement = element }, matches: () => true, closest: () => element.card }
    return Object.assign(element, { key, id: node.props.id, node, card: card ?? element, parentElement: list, disabled: Boolean(node.props.disabled) })
  }
  async function draw() {
    const next = new Map(), live = new Set(), list = { children: [] }
    const walk = (node, card) => {
      if (Array.isArray(node)) return node.forEach(child => walk(child, card))
      if (!node?.props) return
      if (node.type === TodayControls) {
        const id = node.props.id
        live.add(id)
        hooks = mounted.get(id) ?? { slots: [], due: [] }
        mounted.set(id, hooks)
        index = 0
        return walk(TodayControls(node.props), card)
      }
      let own = card
      if (node.type === 'li') { own = put(who(node), node, null, list); list.children.push(own); next.set(own.key, own) }
      else if (node.type === 'button') { const key = `${card.key} ${text(node)}`; next.set(key, put(key, node, card)) }
      else if (node.type === 'h1') next.set('heading', put('heading', node))
      walk(node.props.children, own)
    }
    walk(await TodayPage({}))
    page.clear()
    next.forEach((element, key) => page.set(key, element))
    const own = document.activeElement
    if (own !== body && (page.get(own.key) !== own || own.disabled)) document.activeElement = body
    for (const [id, state] of mounted) {
      if (live.has(id)) state.due.splice(0).forEach(run => run())
      else { mounted.delete(id); state.slots.forEach(slot => slot.stop?.()) }
    }
  }
  await draw()
  return {
    async press(name, label) { const button = page.get(`${name} ${label}`); button.focus(); button.node.props.onClick(); await draw() },
    /** The answer arrives first; the refreshed list only once `list` is called. */
    async answer(result = { success: true }) { replies.shift()(result); await settle(); await draw() },
    async list(...next) { names = next; await draw() },
    go(id) { page.get(id).focus() },
    open(href) { window.location.href = href },
    focus: () => document.activeElement === body ? 'lost' : document.activeElement.key,
  }
}

for (const label of ['No-show', 'Cancel']) {
  test(`${label}: once the visit leaves the list, focus goes to the next card, then the previous, then the heading`, async () => {
    const page = await today('Ana', 'Ben', 'Cal')
    for (const [name, left, next] of [['Ben', ['Ana', 'Cal'], 'Cal'], ['Cal', ['Ana'], 'Ana'], ['Ana', [], 'heading']]) {
      await page.press(name, label)
      await page.answer()
      assert.equal(page.focus(), 'lost')
      await page.list(...left)
      assert.equal(page.focus(), next)
    }
  })
}

test('the nearest card is one the refreshed list still has', async () => {
  const page = await today('Ana', 'Ben', 'Cal')
  await page.press('Ben', 'No-show')
  await page.answer()
  await page.list('Ana', 'New')
  assert.equal(page.focus(), 'Ana')
})

test('a refused action gives focus back to its button, and a later refresh does not move it', async () => {
  const page = await today('Ana', 'Ben')
  await page.press('Ana', 'No-show')
  assert.equal(page.focus(), 'lost')
  await page.answer({ success: false, error: 'Not allowed.' })
  assert.equal(page.focus(), 'Ana No-show')
  page.go('Ben Cancel')
  await page.list('Ben')
  assert.equal(page.focus(), 'Ben Cancel')
})

test('staff who have moved to another visit or another page are not pulled back', async () => {
  const page = await today('Ana', 'Ben', 'Cal')
  await page.press('Ana', 'No-show')
  page.go('Cal No-show')
  await page.answer()
  await page.list('Ben', 'Cal')
  assert.equal(page.focus(), 'Cal No-show')

  await page.press('Ben', 'No-show')
  await page.answer()
  page.open('/today?open=2')
  await page.list('Dee')
  assert.equal(page.focus(), 'lost')
})
