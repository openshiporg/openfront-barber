const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fileName = 'features/storefront/HomePage.tsx';
const { outputText } = ts.transpileModule(require('node:fs').readFileSync(fileName, 'utf8'), {
  fileName, compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
});
async function page(response) {
  const modules = {
    'react/jsx-runtime': require('react/jsx-runtime'), 'next/link': { default: 'a' },
    '@/features/dashboard/components/Logo': { Logo: 'span' },
    '@/features/dashboard/lib/keystoneClient': { keystoneClient: async () => response },
    './BusinessHeader': { BusinessHeader: 'header', HoursList: 'dl' }, './ServiceList': { ServiceList: 'ul' },
  };
  const out = {};
  Function('exports', 'require', outputText)(out, key => modules[key]);
  const links = [], lists = [];
  function visit(node) {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node?.props) return;
    if (node.props.href) links.push(node.props.href);
    if (node.type === 'ul') lists.push(node.props.services);
    visit(node.props.children);
  }
  const tree = await out.default();
  visit(tree);
  return { links, lists, body: JSON.stringify(tree) };
}
const failure = { success: false, error: 'private diagnostic' };
test('a failed public catalog read never advertises a vacant shop', async () => {
  const { links, body } = await page(failure);
  assert.ok(!links.includes('/dashboard/signup'));
  assert.doesNotMatch(body, /private diagnostic|Run your own chair/);
});
test('a failed read offers a fresh home request and barber sign-in', async () => {
  const { links } = await page(failure);
  assert.deepEqual(links, ['/', '/dashboard']);
});
test('confirmed empty installation still offers signup', async () => {
  const { links } = await page({ success: true, data: { homeBusiness: null } });
  assert.ok(links.includes('/dashboard/signup'));
});
test('published service list and shop link survive a successful read', async () => {
  const services = [{ id: 'cut' }];
  const { lists, links } = await page({ success: true, data: { homeBusiness: { slug: 'shop', services } } });
  assert.deepEqual(lists, [services]);
  assert.ok(links.includes('/book/shop#book'));
});
