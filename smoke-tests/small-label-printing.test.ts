import assert from 'node:assert/strict';
import { buildSmallLabelSet, smallLabelXml, smallLabelData, sendSmallLabelSet, UncertainLabelPrintError, type SmallLabelFramework } from '../lib/smallLabelPrinting.ts';
import { isProtectedStaffPath } from '../lib/staffRouteAccess.ts';
import { printProcessingCrates } from '../lib/processingCrates.ts';

export async function run() {
  const data = smallLabelData({ customer_name: 'Anne & O\'Connor <Jr>', tag: '10001', phone: '(555) 555-0100' });
  for (const count of [2, 3] as const) {
    const labels = buildSmallLabelSet(data, count);
    assert.equal(labels.length, count + 1);
    assert.equal(labels[0].heading, 'MEAT TAG');
    assert.equal(labels.filter(l => l.heading === 'CRATE LABEL').length, count);
    const xml = smallLabelXml(labels[0]);
    assert.equal(xml.startsWith('<?xml'), true, 'Web-service XML must start with the declaration, not a BOM or whitespace');
    assert.equal(xml.charCodeAt(0), 60);
    assert.match(xml, /Anne &amp; O&apos;Connor &lt;Jr&gt;/);
    assert.match(xml, /<DYMOLabel Version="4">/);
    assert.match(xml, /<LabelName>Small30336<\/LabelName>/);
    assert.match(xml, /<Orientation>Landscape<\/Orientation>/);
    assert.match(xml, /<Width>1.9766666<\/Width><Height>0.90333337<\/Height>/);
    assert.match(xml, /<HasFixedLength>False<\/HasFixedLength>/);
    assert.doesNotMatch(xml, /<LabelName>Custom<\/LabelName>|TextObject1/);
    assert.equal((xml.match(/<TextObject>/g) || []).length, 5);
    assert.match(xml, /TAG 10001/);
    assert.doesNotMatch(xml, /CRATE_COUNT/);
    const crateXml = smallLabelXml(labels[1]);
    assert.match(crateXml, /CRATE ____ OF ____/);
    assert.equal((crateXml.match(/<TextObject>/g) || []).length, 4);
    assert.doesNotMatch(crateXml, /CRATE LABEL|TAG 10001|PHONE|555-0100/);
    assert.match(crateXml, /<Text>10001<\/Text>/);
    assert.match(crateXml, /<FontSize>28<\/FontSize>/);
    assert.match(crateXml, /Anne &amp;/);
    assert.match(crateXml, /O&apos;Connor &lt;Jr&gt;/);
  }
  assert.throws(() => buildSmallLabelSet({ ...data, tag: 'PENDING-1' }, 2));
  assert.throws(() => buildSmallLabelSet({ ...data, customer: '' }, 2));
  assert.throws(() => buildSmallLabelSet(data, 20 as 2));
  assert.equal(isProtectedStaffPath('/staff/label-printing', true), true);
  const originals = ['window', 'localStorage', 'fetch'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  try {
    const settings = { printer: 'Twin', cratePrinter: 'Floor', packages: 3, autoPrintCrates: false };
    const printed: string[] = [];
    let connected = true;
    const sdk: SmallLabelFramework = {
      init: cb => cb(),
      getPrintersAsync: async () => [
        { name: 'Floor', modelName: 'DYMO LabelWriter 550', isConnected: connected, isLocal: true, isTwinTurbo: false },
        { name: 'Twin', isConnected: true, isLocal: true, isTwinTurbo: true },
      ],
      renderLabelAsync: async () => 'png',
      createLabelWriterPrintParamsXml: params => { assert.equal(params.copies, 1); return ''; },
      printLabelAsync: async (printer, _, xml) => {
        assert.equal(printer, 'Floor'); assert.match(xml, /CRATE_COUNT/);
        printed.push(xml.includes('<Text>0370992</Text>') ? '0370992' : '10001');
      },
    };
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => JSON.stringify(settings) } });
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { dymo: { label: { framework: sdk } } } });
    globalThis.fetch = async () => new Response('{}');
    const start = { ok: true, progressedField: 'status', nextStatus: 'Processing', job: data };
    assert.equal(printProcessingCrates(data.tag, start), undefined);
    settings.autoPrintCrates = true;
    for (const change of [{ ok: false }, { nextStatus: null }, { nextStatus: 'Finished' }, { progressedField: 'caping_status', nextStatus: 'Caped' }]) {
      assert.equal(printProcessingCrates(data.tag, { ...start, ...change }), undefined);
    }
    await assert.rejects(printProcessingCrates('wrong', start)!, /verify/);
    connected = false;
    await assert.rejects(printProcessingCrates(data.tag, start)!, /not connected/);
    connected = true;
    await Promise.all([printProcessingCrates(data.tag, start), printProcessingCrates('0370992', { ...start, job: { ...data, tag: '0370992' } })]);
    assert.deepEqual(printed, ['10001','10001','0370992','0370992']);
  } finally {
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
  // A temporary crate printer must not alter the saved Twin Turbo or roll.
  for (const temporary of [true, false]) {
    let sent = 0;
    const expected = temporary ? 'Catch-up printer' : 'Twin';
    const sdk: SmallLabelFramework = {
      init: cb => cb(),
      getPrintersAsync: async () => [
        { name: 'Catch-up printer', modelName: 'DYMO LabelWriter 550', isConnected: true, isLocal: true, isTwinTurbo: false },
        { name: 'Twin', isConnected: !temporary, isLocal: true, isTwinTurbo: true },
      ],
      renderLabelAsync: async (_xml, _params, printer) => { assert.equal(printer, expected); return 'png'; },
      createLabelWriterPrintParamsXml: params => { assert.equal('twinTurboRoll' in params, !temporary); if (!temporary) assert.equal(params.twinTurboRoll, 'Right'); return ''; },
      printLabelAsync: async printer => { assert.equal(printer, expected); sent++; },
    };
    const settings = { printer: 'Twin', roll: 'Right' as const, packages: 2 as const, cratePrinter: temporary ? 'Catch-up printer' : '' };
    assert.equal(await sendSmallLabelSet(sdk, settings, buildSmallLabelSet(data, 2).slice(1), async () => {}), 2);
    assert.equal(sent, 2);
    assert.equal(settings.printer, 'Twin'); assert.equal(settings.roll, 'Right');
  }
  for (const scenario of ['ok', 'render-failure', 'print-failure', 'disconnected', 'unauthorized', 'expired-mid-set']) {
    const calls: string[] = [];
    let sends = 0, checks = 0;
    const sdk: SmallLabelFramework = {
      init: cb => cb(),
      getPrintersAsync: async () => [{ name: 'Twin', isConnected: scenario !== 'disconnected', isTwinTurbo: true, isLocal: true }],
      renderLabelAsync: async xml => { calls.push('render'); if (scenario === 'render-failure' && xml.includes('CRATE_COUNT')) throw Error('render'); return 'png'; },
      createLabelWriterPrintParamsXml: params => { assert.equal(params.twinTurboRoll, 'Right'); assert.equal(params.copies, 1); return ''; },
      printLabelAsync: async () => { calls.push('print'); sends++; if (scenario === 'print-failure' && sends === 2) throw Error('lost response'); return undefined; },
    };
    const send = () => sendSmallLabelSet(sdk, { printer: 'Twin', roll: 'Right', packages: 3 }, buildSmallLabelSet(data, 3), async () => {
      checks++;
      if (scenario === 'unauthorized' || (scenario === 'expired-mid-set' && checks === 3)) throw Error('session');
    });
    if (scenario === 'ok') {
      assert.equal(await send(), 4);
      assert.deepEqual(calls, ['render', 'render', 'render', 'render', 'print', 'print', 'print', 'print']);
    } else {
      await assert.rejects(send, scenario === 'print-failure' || scenario === 'expired-mid-set' ? UncertainLabelPrintError : Error);
      assert.equal(sends, scenario === 'print-failure' ? 2 : scenario === 'expired-mid-set' ? 1 : 0);
    }
  }
}
