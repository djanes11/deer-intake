import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

const jsx = { jsx: (type: any, props: any) => ({ type, props }), jsxs: (type: any, props: any) => ({ type, props }) };
function elements(node: any): any[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  return node?.props ? [node, ...elements(node.props.children)] : [];
}
function text(node: any): string {
  if (Array.isArray(node)) return node.map(text).join('');
  return node?.props ? text(node.props.children) : node == null ? '' : String(node);
}
function compile(source: string) {
  return ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
}

export async function run() {
  // Exercise actual rendered links and payment handlers without contacting a live service.
  const source = fs.readFileSync('app/reports/webbs-payments/page.tsx', 'utf8');
  for (const scenario of ['staff', 'readonly', 'failure', 'price-review', 'pending']) {
    const states: any[] = [];
    let index = 0;
    const effects: Array<() => void> = [];
    let mounted = false;
    const requests: any[] = [];
    const row = { id: 'sample', tag: scenario === 'pending' ? 'PENDING-123' : '0370992', customer: 'Sample Customer', processingDue: 165, priceProcessing: 165, requiresTag: scenario === 'pending', needsPriceReview: scenario === 'price-review' };
    const mockFetch = async (url: string, options?: any) => {
      requests.push({ url, options });
      const ok = !(scenario === 'failure' && options?.method === 'POST');
      return { ok, status: ok ? 200 : 409, text: async () => JSON.stringify(options?.method === 'POST' ? { ok, error: ok ? undefined : 'Payment could not be saved' } : { ok, rows: [row], canUpdate: scenario !== 'readonly' }) };
    };
    const react = {
      useState(initial: any) {
        const i = index++;
        if (!(i in states)) states[i] = initial;
        return [states[i], (value: any) => { states[i] = typeof value === 'function' ? value(states[i]) : value; }];
      },
      useMemo: (fn: any) => fn(),
      useEffect: (fn: any) => { if (!mounted) effects.push(fn); },
    };
    const module = { exports: {} as any };
    new Function('require', 'exports', 'fetch', 'window', compile(source))((id: string) => {
      if (id === 'react') return react;
      if (id === 'react/jsx-runtime') return jsx;
      if (id === 'next/link') return 'a';
      if (id === '@/lib/dateFormat') return { formatDisplayDate: () => '-' };
      throw new Error(`Unexpected import ${id}`);
    }, module.exports, mockFetch, { confirm: () => true });
    const render = () => { index = 0; return module.exports.default(); };
    render(); mounted = true;
    effects.forEach(fn => fn());
    await new Promise(resolve => setImmediate(resolve));
    let tree = render();
    const links = elements(tree).filter(node => node.type === 'a');
    assert.equal(links[0].props.href, scenario === 'pending' ? '/overnight/review' : scenario === 'readonly' ? '/intake/0370992' : '/intake?tag=0370992');
    assert.equal(links[1].props.href, `/search?q=${row.tag}`);
    const paid = elements(tree).find(node => node.type === 'button' && text(node) === 'Paid Cash');
    assert.equal(paid.props.disabled, scenario === 'readonly' || scenario === 'price-review');
    if (paid.props.disabled) continue;
    await paid.props.onClick();
    const post = requests.find(request => request.options?.method === 'POST');
    assert.equal(post.url, '/api/v2/reports/webbs-payment-needed');
    assert.deepEqual(JSON.parse(post.options.body), { tag: row.tag, method: 'cash' });
    tree = render();
    if (scenario === 'failure') {
      assert.match(text(tree), /Payment could not be saved/);
      assert.ok(elements(tree).some(node => node.type === 'button' && text(node) === 'Paid Cash'), 'Failed payments must remain available for review');
    } else {
      assert.match(text(tree), /Marked Sample Customer paid by Cash/);
      assert.ok(!elements(tree).some(node => node.type === 'button' && text(node) === 'Paid Cash'));
    }
  }

  const cape = ts.createSourceFile('cape.tsx', fs.readFileSync('app/reports/cape-watch/page.tsx', 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const functions = cape.statements.filter(n => ts.isFunctionDeclaration(n) && n.name?.text !== 'CapeWatchPage').map(n => n.getText(cape)).join('\n');
  const section = new Function('require', 'exports', 'Link', 'formatDisplayDate', 'formatDisplayDateTime', compile(functions) + '\nreturn CapeSection;')(() => jsx, {}, 'a', () => '-', () => '-');
  for (const canUpdate of [true, false]) {
    const tree = section({ rows: [{ id: 'sample', tag: '0370992', caping_status: 'Caped' }], dateForRow: () => null, canUpdate, showContactAction: true, showPickupAction: true });
    const links = elements(tree).filter(node => node.type === 'a');
    assert.deepEqual(links.map(node => node.props.href), [
      canUpdate ? '/intake?tag=0370992' : '/intake/0370992',
      '/reports/contact-watch?track=cape&tag=0370992',
      '/reports/called?track=cape&tag=0370992',
    ]);
  }

  // Follow the generated URLs through the destination's actual URL effects.
  const searchFile = ts.createSourceFile('search.tsx', fs.readFileSync('app/search/page.tsx', 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const searchContent = searchFile.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'SearchContent') as ts.FunctionDeclaration;
  const searchSetup = searchContent.body!.statements.slice(0, 3).map(n => n.getText(searchFile)).join('\n');
  let query = '';
  new Function('useSearchParams', 'useEffect', 'setQ', compile(searchSetup))(() => new URLSearchParams('q=0370992'), (fn: any) => fn(), (value: string) => { query = value; });
  assert.equal(query, '0370992', 'Search links must populate the search field without losing leading zeros');

  const pickupFile = ts.createSourceFile('pickup.tsx', fs.readFileSync('app/reports/called/page.tsx', 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const pickupContent = pickupFile.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'CalledPickupContent') as ts.FunctionDeclaration;
  const beforeSummary = pickupContent.body!.statements.findIndex(n => n.getText(pickupFile).startsWith('const summary'));
  const pickupSetup = pickupContent.body!.statements.slice(0, beforeSummary).map(n => n.getText(pickupFile)).join('\n');
  const values: any[] = [];
  let hook = 0;
  const useState = (initial: any) => {
    const i = hook++;
    if (!(i in values)) values[i] = initial;
    return [values[i], (value: any) => { values[i] = value; }];
  };
  const initializePickup = new Function('useSearchParams', 'useEffect', 'useState', compile(pickupSetup) + '\nreturn { search, trackFilter, selectedKey };');
  for (const track of ['cape', 'webbs']) {
    const params = new URLSearchParams(`track=${track}&tag=0370992`);
    hook = 0; initializePickup(() => params, (fn: any) => fn(), useState);
    hook = 0;
    assert.deepEqual(initializePickup(() => params, (fn: any) => fn(), useState), { search: '0370992', trackFilter: track, selectedKey: `0370992|${track}` });
  }
}
