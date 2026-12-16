'use client';

import { useEffect, useRef, useState } from 'react';
import { getJob } from '@/lib/api';
import {
  buildSmallLabelSet, crateNameLines, connectSmallLabelPrinter, defaultSmallLabelSettings, readSmallLabelSettings,
  saveSmallLabelSettings, sendSmallLabelSet, smallLabelData, smallLabelPrinters, UncertainLabelPrintError,
  type LabelPrinter, type SmallLabelData, type SmallLabelSettings,
} from '@/lib/smallLabelPrinting';

const SAMPLE: SmallLabelData = { customer: 'Sample Customer', tag: 'TEST-10001', phone: '(555) 555-0100' };

export default function LabelPrintingTestPage() {
  const [settings, setSettings] = useState<SmallLabelSettings>({ ...defaultSmallLabelSettings });
  const [printers, setPrinters] = useState<LabelPrinter[]>([]);
  const [tag, setTag] = useState('');
  const [data, setData] = useState<SmallLabelData>(SAMPLE);
  const [sample, setSample] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const working = useRef(false);
  useEffect(() => { setSettings(readSmallLabelSettings()); }, []);

  async function authorize() {
    const response = await fetch('/api/staff/session', { cache: 'no-store', signal: AbortSignal.timeout(10000) });
    if (response.status === 401) {
      window.location.replace('/staff/login?next=%2Fstaff%2Flabel-printing');
      throw new Error('Your session expired. Sign in before printing.');
    }
    if (!response.ok) throw new Error('Unable to verify your staff session. Nothing further will be sent.');
  }
  async function run(action: () => Promise<void>) {
    if (working.current) return;
    working.current = true; setBusy(true); setMessage('');
    try { await authorize(); await action(); }
    catch (error) {
      if (error instanceof UncertainLabelPrintError) setUncertain(true);
      setMessage(error instanceof Error ? error.message : 'The operation could not be completed.');
    } finally { working.current = false; setBusy(false); }
  }
  function updateSettings(change: Partial<SmallLabelSettings>) {
    const next = { ...settings, ...change };
    setSettings(next);
    try { saveSmallLabelSettings(next); }
    catch { setMessage('This browser could not save your printer preferences. They will last only until you leave this page.'); }
  }
  async function findPrinters() {
    const found = await smallLabelPrinters(await connectSmallLabelPrinter());
    setPrinters(found);
    if (!found.length) throw new Error('No connected Twin Turbo or DYMO 550 found. Check the USB connection and DYMO service on this computer.');
    const twin = found.find(p => p.isTwinTurbo);
    if (!settings.printer && twin) updateSettings({ printer: twin.name });
    setMessage('Printers found. Select the Twin Turbo or a DYMO 550 crate printer, then print one sample label.');
  }
  async function loadJob() {
    // Clear any previous customer first so failed searches cannot print stale data.
    setData(SAMPLE); setSample(true);
    const result = await getJob(tag.trim());
    if (!result.job) throw new Error('No deer found for that tag.');
    const next = smallLabelData(result.job);
    buildSmallLabelSet(next, settings.packages);
    setData(next); setSample(false);
    setMessage('Deer loaded. Review the name and tag number below.');
  }
  async function print(mode: 'test' | 'package') {
    if (uncertain) return;
    let current = mode === 'test' ? SAMPLE : data;
    if (mode !== 'test' && !sample) {
      const result = await getJob(data.tag);
      if (!result.job) throw new Error('This deer could not be refreshed. Load the record again.');
      current = smallLabelData(result.job);
      if (JSON.stringify(current) !== JSON.stringify(data)) {
        setData(current);
        throw new Error('The deer details changed. Review the updated preview before printing.');
      }
    }
    const labels = buildSmallLabelSet(current, settings.packages);
    const selected = [labels[1]];
    const count = await sendSmallLabelSet(await connectSmallLabelPrinter(), settings, selected, authorize);
    setMessage(`${count} label request(s) accepted by DYMO. Check the physical labels before using them. No deer status was changed.`);
  }
  return (
    <main className="label-lab">
      <h1>Printer Setup</h1>
      <p>Save this computer’s Twin Turbo and small-label roll here. In the staff toolbar, Crate Labels (2) prints two crate labels. Antler tags use the opposite roll. The test buttons below print one label at a time.</p>
      <p className="notice">Small labels: DYMO 30336. Check one sample label after changing the printer or roll. Crate labels have blank spaces for staff to write the crate count after cutting.</p>
      <fieldset disabled={busy}>
        <legend>Printer setup — saved on this computer</legend>
        <button type="button" onClick={() => void run(findPrinters)}>Find printers</button>
        <label>Printer<select value={settings.printer} onChange={event => updateSettings({ printer: event.target.value })}>
          <option value="">Select printer</option>
          {settings.printer && !printers.some(p => p.name === settings.printer) ? <option value={settings.printer}>{settings.printer} (saved; connection not checked)</option> : null}
          {printers.filter(p => p.isTwinTurbo).map(p => <option key={p.name} value={p.name}>{p.name}</option>)}
        </select></label>
        <div className="options">
          <label>Small-label roll<select value={settings.roll} onChange={event => updateSettings({ roll: event.target.value as 'Left' | 'Right' })}><option>Left</option><option>Right</option></select></label>
        </div>
        <label>Crate printer (DYMO 550)<select value={settings.cratePrinter || ''} onChange={event => updateSettings({ cratePrinter: event.target.value, autoPrintCrates: false })}>
          <option value="">Use normal Twin Turbo</option>
          {settings.cratePrinter && !printers.some(p => p.name === settings.cratePrinter) ? <option value={settings.cratePrinter}>{settings.cratePrinter} (saved; connection not checked)</option> : null}
          {printers.filter(p => !p.isTwinTurbo).map(p => <option key={p.name} value={p.name}>{p.name}</option>)}
        </select></label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <input type="checkbox" style={{ width: 20, height: 20 }} disabled={!settings.cratePrinter}
            checked={!!settings.autoPrintCrates} onChange={event => updateSettings({ autoPrintCrates: event.target.checked })} />
          Automatically print 2 crate labels when a scan starts Processing
        </label>
        <p>Select a 550 to enable automatic printing in this browser. Changing the crate printer turns it off. Manual crate labels also use the selected 550. Antler tags stay on the Twin Turbo.</p>
        <button type="button" disabled={(!settings.printer && !settings.cratePrinter) || uncertain} onClick={() => void run(() => print('test'))}>Print 1 sample crate label</button>
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Choose a deer</legend>
        <form onSubmit={event => { event.preventDefault(); void run(loadJob); }} className="options">
          <label>Deer tag number<input value={tag} onChange={event => setTag(event.target.value)} placeholder="Enter assigned tag" /></label>
          <button type="submit" disabled={!tag.trim()}>Load deer</button>
          <button type="button" onClick={() => { setData(SAMPLE); setSample(true); setTag(''); setMessage('Showing sample details.'); }}>Use sample details</button>
        </form>
        <p>{sample ? 'Sample details — no customer record selected.' : `Loaded deer: ${data.tag}`}</p>
        <div className="previews">
          {(['CRATE LABEL'] as const).map(heading => (
            <div key={heading}>
              <div className="label-preview crate">
                <div className="customer">{crateNameLines(data.customer).map((line, i) => <div key={i} style={{ fontSize: Math.min(32, 420 / Math.max(1, line.length)) }}>{line}</div>)}</div>
                <span className="tag" style={{ fontSize: Math.min(28, 420 / Math.max(1, data.tag.length)) }}>{data.tag}</span>
                <div className="crate-count">CRATE ____ OF ____</div>
              </div>
              <p>1 copy</p>
            </div>
          ))}
        </div>
        <p className="muted">Layout preview. Actual fit and print quality must be checked on your labels.</p>
        <div className="options">
          <button type="button" disabled={(!settings.printer && !settings.cratePrinter) || uncertain} onClick={() => void run(() => print('package'))}>1 crate label only</button>
        </div>
      </fieldset>
      <div role="status" aria-live="polite" className="notice">{busy ? 'Working…' : message || 'Use Find printers to check this computer’s connection.'}</div>
      {uncertain ? <button disabled={busy} type="button" onClick={() => { setUncertain(false); setMessage('Use the individual buttons to print only missing labels.'); }}>I checked the labels and print queue — unlock printing</button> : null}
      <details><summary>If the printer connection fails</summary><p>This must run on the computer attached to the Twin Turbo. DYMO Connect’s local service must be running. If you see the earlier SSL or framework error, the connection still needs repair on that computer; this page does not bypass it. No browser print dialog is used.</p><a href="https://github.com/dymosoftware/dymo-connect-framework" target="_blank" rel="noreferrer">Official DYMO connection support</a></details>
      <style jsx>{`
        .label-lab{max-width:900px;margin:24px auto;padding:0 16px 32px}h1{font-size:26px}p{line-height:1.5}
        fieldset{min-width:0;margin:20px 0;border:1px solid #777;border-radius:12px;padding:16px}legend{font-weight:700;padding:0 8px}
        label{display:grid;gap:6px;margin:12px 0;min-width:0}select,input{width:100%;max-width:100%;padding:10px;border-radius:6px;font:inherit}
        button{padding:10px 14px;cursor:pointer;border-radius:7px;font:inherit}button:disabled{opacity:.5;cursor:default}
        .options{display:flex;flex-wrap:wrap;gap:12px;align-items:end}.options label{flex:1;min-width:160px}
        .previews{display:flex;gap:24px;flex-wrap:wrap;margin-top:16px}.previews p{margin:6px 0}
        .label-preview{box-sizing:border-box;width:288px;height:144px;padding:7px 12px;background:white;color:black;border:1px solid #aaa;border-radius:5px;display:grid;grid-template-rows:26px 40px 32px 25px;font-family:Arial,sans-serif;overflow:hidden}
        .customer{font-weight:700;line-height:1.05;display:flex;flex-direction:column;justify-content:center;white-space:nowrap}.tag{font-size:10px;white-space:nowrap;align-self:center}
        .crate{grid-template-rows:1fr 32px 20px}.crate .tag{font-weight:700;line-height:1}.crate-count{font-size:14px;font-weight:700;align-self:end}
        .notice{padding:12px;border:1px solid #b98532;border-radius:8px;margin:16px 0;overflow-wrap:anywhere}.muted{font-size:13px;opacity:.8}details{margin-top:20px}
      `}</style>
    </main>
  );
}
