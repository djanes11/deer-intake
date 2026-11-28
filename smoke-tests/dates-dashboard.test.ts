import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { shopDate, shopSeasonStart, shopDayStartIso, formatDisplayDate, formatDisplayDateTime } from '../lib/dateFormat.ts';
import { dashboardRows } from '../lib/dashboardRows.ts';
import { publicOrderPayment } from '../lib/publicOrderPayment.ts';

export async function run() {
  for (const zone of ['UTC', 'America/Los_Angeles', 'America/New_York']) {
    const previous = process.env.TZ;
    process.env.TZ = zone;
    try {
      assert.equal(formatDisplayDate('2026-11-28'), '11/28/26');
      assert.equal(formatDisplayDateTime('2026-11-28'), '11/28/26');
      assert.equal(shopDate('2026-11-29T00:30:00Z'), '2026-11-28');
      assert.equal(shopDate('2026-11-29T05:00:00Z'), '2026-11-29');
      assert.equal(shopDate('2026-07-02T03:59:59Z'), '2026-07-01');
      assert.equal(shopDate('2026-07-02T04:00:00Z'), '2026-07-02');
      assert.equal(shopDate('2026-03-08T06:59:59Z'), '2026-03-08');
      assert.equal(shopDate('2026-03-08T07:00:00Z'), '2026-03-08');
      assert.equal(shopDate('2026-11-01T05:30:00Z'), '2026-11-01');
      assert.equal(shopDate('2026-11-01T06:30:00Z'), '2026-11-01');
      assert.equal(shopSeasonStart('2026-07-01T03:59:59Z'), '2025-07-01');
      assert.equal(shopSeasonStart('2026-07-01T04:00:00Z'), '2026-07-01');
      assert.equal(formatDisplayDate('2026-11-29T00:30:00Z'), '11/28/26');
      assert.match(formatDisplayDateTime('2026-11-29T00:30:00Z'), /7:30 PM/);
    } finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; }
  }
  assert.equal(shopDayStartIso('2026-11-28'), '2026-11-28T05:00:00.000Z');
  assert.equal(shopDayStartIso('2026-07-01'), '2026-07-01T04:00:00.000Z');
  assert.equal(shopDayStartIso('2026-03-08'), '2026-03-08T05:00:00.000Z');
  assert.equal(shopDayStartIso('2026-11-01'), '2026-11-01T04:00:00.000Z');
  const rows = Array.from({ length: 1201 }, (_, i) => ({ id: String(i), status: 'Finished', price_processing: 145, price_specialty: 0, paid_processing: true, paid_specialty: true }));
  rows[0].status = 'Called';
  Object.assign(rows[1200], { paid_processing: false, amount_paid_processing: 40, price_specialty: 30, paid_specialty: false, specialty_status: 'Processing' });
  const calls: any[] = [];
  const supabase = { from(table: string) {
    const query: any = {
      select(columns: string) { calls.push(['select', table, columns]); return query; },
      eq(key: string, value: any) { calls.push(['eq', key, value]); return query; },
      is() { return query; }, not() { return query; }, neq() { return query; }, or() { return query; }, gte() { return query; },
      order() { return query; },
      range(start: number, end: number) { return Promise.resolve({ data: rows.slice(start, end + 1), error: null }); },
      then(resolve: any) { return Promise.resolve({ count: 7, error: null }).then(resolve); },
    };
    return query;
  } };
  const source = ts.createSourceFile('jobsSupabase.ts', fs.readFileSync('lib/jobsSupabase.ts', 'utf8'), ts.ScriptTarget.Latest, true);
  const fn = source.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'getDashboardSummary')!;
  const code = ts.transpileModule(fn.getText(source).replace('export ', ''), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  const deps = {
    getSupabaseServer: () => supabase, getDefaultProcessorContext: async () => ({ id: 'shop' }),
    withProcessorFilter: (q: any, id: string) => q.eq('processor_id', id),
    shopDate: () => shopDate('2026-11-29T00:30:00Z'), currentSeasonStartIso: () => '2026-07-01',
    dashboardRows, publicOrderPayment, shopDayStartIso,
    isCalled: (s: string) => s === 'Called', meatReady: (s: string) => s === 'Finished', capeReady: () => false,
    specialtyReady: (s: string) => s === 'Finished', webbsReady: () => false,
    trackNeedsContact: () => false, processTypeNeedsCapeWorkflow: () => false,
    firstDateValue: () => null, diffDays: () => null, diffHours: () => null, nowIso: () => '2026-11-29T00:30:00Z',
  };
  const summary = await new Function(...Object.keys(deps), code + '\nreturn getDashboardSummary();')(...Object.values(deps));
  assert.equal(summary.readyForPickup, 1201, 'Include rows past the response cap');
  assert.equal(summary.openProcessingAmount, 105, 'Paid flags clear legacy balances; partial payment is deducted');
  assert.equal(summary.openSpecialtyAmount, 30);
  assert.equal(summary.readyUnpaidAmount, 105, 'Do not include unfinished specialty in ready balance');
  assert.equal(summary.unpaidProcessing, 1);
  assert.equal(summary.unpaidSpecialty, 1);
  assert.ok(calls.some(c => c[0] === 'eq' && c[1] === 'dropoff_date' && c[2] === '2026-11-28'));
  assert.ok(calls.some(c => c[0] === 'eq' && c[1] === 'processor_id' && c[2] === 'shop'));
  let page = 0;
  const failed = await dashboardRows(() => ({ order() { return this; }, async range() { return page++ ? { error: 'failed' } : { data: rows.slice(0, 500) }; } }));
  assert.equal(failed.error, 'failed');
  assert.deepEqual(failed.data, [], 'Do not return a partial dashboard when a later page fails');
}
