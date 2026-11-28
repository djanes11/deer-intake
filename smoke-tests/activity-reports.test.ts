import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import * as dates from '../lib/dateFormat.ts';
import * as reports from '../lib/activityReports.ts';
import * as payments from '../lib/publicOrderPayment.ts';
import { dashboardRows } from '../lib/dashboardRows.ts';

export async function run() {
  assert.deepEqual(reports.reportRange({}, '2026-11-28'), { start: '2026-11-22', end: '2026-11-28' });
  assert.deepEqual(reports.reportRange({ period: 'today' }, '2026-11-28'), { start: '2026-11-28', end: '2026-11-28' });
  assert.equal(reports.shiftReportDate('2026-03-09', -1), '2026-03-08');
  assert.equal(reports.shiftReportDate('2026-01-01', -1), '2025-12-31');
  for (const params of [{ start: '2026-02-30' }, { start: 'invalid' }, { start: '2027-01-01', end: '2026-01-01' }, { start: '2020-01-01' }]) {
    assert.throws(() => reports.reportRange(params, '2026-11-28'));
  }
  const rows = [
    { id: '1', tag: '10001', customer_name: 'Sample Customer', dropoff_date: '2026-11-22', processing_finished_at: '2026-11-29T04:59:59Z', status: 'Picked Up', price_processing: 145, price_specialty: 0, paid_processing: true },
    { id: '2', dropoff_date: '2026-11-28', processing_finished_at: '2026-11-29T05:00:00Z', status: 'Finished', requires_tag: true },
    { id: '3', dropoff_date: '2026-11-28', processing_finished_at: null, status: 'Finished' },
  ] as reports.ActivityRow[];
  const summary = reports.activitySummary([...rows, rows[0]], '2026-11-22', '2026-11-28');
  assert.equal(summary.dropoffs.length, 3);
  assert.equal(summary.completions.length, 1, 'Count completion time, including picked-up deer; never guess from current status');
  assert.equal(summary.days.length, 7);
  assert.deepEqual(summary.days[1], { date: '2026-11-23', dropoffs: 0, completions: 0 });
  assert.equal(summary.days[6].completions, 1);
  assert.equal(reports.activitySummary(rows, '2026-11-28', '2026-11-28').dropoffs.length, 2);
  const source = fs.readFileSync('app/reports/page.tsx', 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  for (const scenario of ['staff', 'signed-out', 'no-processor', 'failure', 'invalid']) {
    const calls: any[] = [];
    const query: any = {
      select() { return query; }, eq(key: string, value: string) { calls.push(['eq', key, value]); return query; },
      is(key: string, value: any) { calls.push(['is', key, value]); return query; },
      or(value: string) { calls.push(['or', value]); return query; }, order() { return query; },
      async range() { return scenario === 'failure' ? { error: 'database failed' } : { data: rows }; },
    };
    const deps: Record<string, any> = {
      'server-only': {}, 'next/link': 'a', 'next/navigation': { redirect() { throw Error('login redirect'); } },
      'react/jsx-runtime': { jsx: (type: any, props: any) => ({ type, props }), jsxs: (type: any, props: any) => ({ type, props }) },
      '@/lib/staffContext': { getStaffProcessorContext: async () => ({ id: scenario === 'no-processor' ? null : 'shop-a', role: 'staff', authType: scenario === 'signed-out' ? 'none' : 'local' }) },
      '@/lib/staffPermissions': { hasProcessorPermission: () => true },
      '@/lib/supabaseClient': { getSupabaseServer: () => { calls.push(['database']); return { from: () => query }; } },
      '@/lib/dashboardRows': { dashboardRows }, '@/lib/dateFormat': { ...dates, shopDate: (value: any) => dates.shopDate(value ?? '2026-11-28T18:00:00Z') },
      '@/lib/activityReports': reports, '@/lib/publicOrderPayment': payments,
      '@/app/components/DashboardRefresh': 'button', './reports.module.css': {},
    };
    const module = { exports: {} as any };
    new Function('require', 'module', 'exports', code)((name: string) => { assert.ok(name in deps, name); return deps[name]; }, module, module.exports);
    const render = () => module.exports.default({ searchParams: Promise.resolve(scenario === 'invalid' ? { start: 'bad' } : {}) });
    if (scenario === 'signed-out') await assert.rejects(render, /login redirect/);
    else {
      const text = JSON.stringify(await render());
      if (scenario === 'staff') {
        assert.ok(text.includes('Sample Customer'));
        assert.ok(text.includes('/intake?tag=10001'));
        assert.ok(text.includes('/overnight/review'));
        assert.ok(!text.includes('/reports/balances'), 'Admin links stay restricted');
      }
      if (scenario === 'failure') assert.ok(text.includes('No partial totals'));
    }
    if (['signed-out', 'no-processor', 'invalid'].includes(scenario)) assert.equal(calls.length, 0);
    else {
      assert.ok(calls.some(c => c[0] === 'eq' && c[1] === 'processor_id' && c[2] === 'shop-a'));
      assert.ok(calls.some(c => c[0] === 'is' && c[1] === 'pending_deleted_at' && c[2] === null));
      assert.ok(calls.some(c => c[0] === 'or' && c[1].includes('processing_finished_at.lt.2026-11-29T05:00:00.000Z')));
    }
  }
}
