// node --test tests/profile-read.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fileName = 'features/storefront/BookPage.tsx';
const { outputText, diagnostics } = ts.transpileModule(require('node:fs').readFileSync(fileName, 'utf8'), {
  fileName, reportDiagnostics: true,
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
});
assert.deepEqual(diagnostics.map(d => d.code), []);
const missing = new Error('404');
const business = { slug: 'north', businessName: 'North', hours: [], services: [], bookingOpen: false };
const success = publicBusiness => ({ success: true, data: { publicBusiness } });
async function render(response, service) {
  const modules = {
    'react/jsx-runtime': require('react/jsx-runtime'), 'next/navigation': { notFound() { throw missing; } },
    '@/features/dashboard/lib/keystoneClient': { keystoneClient: async () => response },
    './BusinessHeader': { BusinessHeader: 'header', HoursList: 'hours' },
    './BookingFlow': { BookingFlow: 'flow' }, './ServiceList': { ServiceList: 'services' },
  };
  const out = {};
  Function('exports', 'require', outputText)(out, id => modules[id] || {});
  return out.default({ params: Promise.resolve({ slug: 'north' }), searchParams: Promise.resolve({ service }) });
}
function find(node, type) {
  if (Array.isArray(node)) return node.flatMap(child => find(child, type));
  if (!node?.props) return [];
  return node.type === type ? [node.props] : find(node.props.children, type);
}
test('failed public profile lookup is retryable, not a false 404', async () => {
  const page = await render({ success: false, error: 'internal diagnostic' }, 'cut & trim');
  assert.equal(find(page, 'a')[0].href, '/book/north?service=cut%20%26%20trim');
  assert.doesNotMatch(JSON.stringify(page), /internal diagnostic|signup/);
});
test('missing payload is unavailable rather than missing', async () => {
  for (const data of [null, {}, undefined]) {
    const page = await render({ success: true, data });
    assert.equal(find(page, 'a')[0].href, '/book/north');
  }
});
test('mismatched or incomplete profiles cannot display another shop or crash', async () => {
  for (const bad of [{ slug: 'south' }, { services: null }, { hours: null }, { businessName: null }]) {
    const page = await render(success({ ...business, ...bad }));
    assert.equal(find(page, 'header').length, 0);
    assert.equal(find(page, 'a')[0].href, '/book/north');
  }
});
test('confirmed missing shop still invokes notFound', async () => {
  await assert.rejects(render(success(null)), err => err === missing);
});
test('published closed profile with empty hours and services still renders', async () => {
  const page = await render(success(business));
  assert.equal(find(page, 'header')[0].b, business);
  assert.equal(find(page, 'hours')[0].hours, business.hours);
});
test('valid profile retains service props without invoking actions', async () => {
  const services = [{ id: 'cut', depositCents: 0 }];
  const page = await render(success({ ...business, bookingOpen: true, services }), 'cut');
  assert.equal(find(page, 'services')[0].services, services);
  assert.equal(find(page, 'flow')[0].initialServiceId, 'cut');
});
