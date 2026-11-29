import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { PGlite } from '@electric-sql/pglite';
import { groupPickupReminders, readyPickupTracks, pickupReminderMessage } from '../lib/pickupReminders.ts';
import { deliverPickupReminder } from '../lib/pickupReminderDelivery.ts';

export async function run() {
  const row = { id: 'a', tag: '1001', customer_name: 'Sample Person', phone: '(555) 123-4567', email: 'sample@example.test', pref_sms: true, sms_consent: true, status: 'Called', process_type: 'Caped', process_type_requires_cape: true, caping_status: 'Finished', specialty_products: true, specialty_status: 'Finished', webbs_order: true, webbs_status: 'Delivered' };
  assert.deepEqual(readyPickupTracks(row), ['meat','cape','specialty','webbs']);
  assert.deepEqual(readyPickupTracks({ ...row, picked_up_processing: true, picked_up_cape: true, specialty_status: 'Picked Up', picked_up_webbs: true }), []);
  for (const status of ['Picked Up', 'Processing', 'Dropped Off', 'Not ready', 'Unfinished']) assert.deepEqual(readyPickupTracks({ id: 'x', tag: '1', status }), []);
  for (const extra of [{ requires_tag: true }, { pending_deleted_at: '2026-01-01' }, { tag: 'PENDING-1' }]) assert.deepEqual(readyPickupTracks({ ...row, ...extra }), []);
  const grouped = groupPickupReminders([row, row, { ...row, id: 'b', tag: '1002', phone: '+15551234567', customer_name: ' sample  person ' }]);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].items.length, 2);
  assert.equal(grouped[0].channel, 'sms');
  const message = pickupReminderMessage(grouped[0], 'Sample Shop', '555-123-0000');
  assert.ok(message.includes('Tag 1001: Meat, Cape, Specialty, Webb’s'));
  assert.ok(message.includes('Tag 1002:'));
  assert.equal(groupPickupReminders([row, { ...row, id: 'b', customer_name: 'Another Person' }]).length, 2, 'Shared household number does not combine different people');
  assert.equal(groupPickupReminders([row, { ...row, id: 'b', pref_sms: false, pref_email: true }])[0].channel, 'none');
  assert.equal(groupPickupReminders([{ ...row, sms_consent: false }])[0].channel, 'none');
  assert.equal(groupPickupReminders([{ ...row, sms_consent: false, pref_email: true }])[0].channel, 'email');
  assert.equal(groupPickupReminders([{ ...row, pref_sms: false, pref_call: true }])[0].channel, 'call');

  // Exercise the real unique constraint and send guard against isolated PostgreSQL.
  const pg = new PGlite();
  const processor = '00000000-0000-4000-8000-000000000001';
  try {
    await pg.exec(`create role anon; create role authenticated; create role service_role; create table processors(id uuid primary key); insert into processors values ('${processor}');`);
    const sql = fs.readFileSync('sql/2026-11-29-pickup-reminders.sql', 'utf8');
    await pg.exec(sql); await pg.exec(sql);
    let breakLog = false;
    const db = { from() { return {
      insert(value: any) { return { select() { return { async single() {
        try { const result = await pg.query(`insert into pickup_reminder_delivery(processor_id,recipient_key,reminder_day,batch_id,job_ids,channel,destination,message,state) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`, [value.processor_id,value.recipient_key,value.reminder_day,value.batch_id,value.job_ids,value.channel,value.destination,value.message,value.state]); return { data: result.rows[0] }; }
        catch (error) { return { error }; }
      } }; } }; },
      update(value: any) { let id: string; return { eq(key: string, v: string): any { if (key === 'id') { id = v; return this; } assert.equal(key, 'processor_id'); assert.equal(v, processor); return breakLog ? Promise.resolve({ error: 'log unavailable' }) : pg.query('update pickup_reminder_delivery set state=$1 where id=$2 and processor_id=$3', [value.state,id,v]).then(() => ({})); } }; },
    }; } };
    const reservation = { processor_id: processor, recipient_key: 'sample', reminder_day: '2026-11-29', batch_id: processor, job_ids: [processor], channel: 'sms', destination: '+15551234567', message: 'Sample reminder' };
    let sends = 0;
    const send = async () => { sends++; return { ok: true, id: 'mock-provider-id' }; };
    const results = await Promise.all([deliverPickupReminder(db, reservation, async () => true, send), deliverPickupReminder(db, reservation, async () => true, send)]);
    assert.equal(sends, 1); assert.deepEqual(results.map(r => r.state).sort(), ['sent','skipped']);
    assert.equal((await deliverPickupReminder(db, { ...reservation, recipient_key: 'changed' }, async () => false, send)).state, 'skipped'); assert.equal(sends, 1);
    assert.equal((await deliverPickupReminder(db, { ...reservation, recipient_key: 'uncertain' }, async () => true, async () => { throw Error('connection lost'); })).state, 'uncertain');
    assert.equal((await deliverPickupReminder(db, { ...reservation, recipient_key: 'uncertain' }, async () => true, send)).state, 'skipped'); assert.equal(sends, 1);
    assert.equal((await deliverPickupReminder(db, { ...reservation, recipient_key: 'failed' }, async () => true, async () => ({ ok: false, error: 'provider rejected' }))).state, 'failed');
    breakLog = true;
    assert.equal((await deliverPickupReminder(db, { ...reservation, recipient_key: 'log-failure' }, async () => true, send)).state, 'sent');
    assert.equal((await deliverPickupReminder(db, { ...reservation, recipient_key: 'log-failure' }, async () => true, send)).state, 'skipped');
    await pg.exec('set role authenticated');
    await assert.rejects(() => pg.query('select * from pickup_reminder_delivery'), /permission denied/);
  } finally { await pg.close(); }

  // Execute route with mocks; never import or contact a real messaging provider.
  const code = ts.transpileModule(fs.readFileSync('app/api/v2/reports/pickup-reminders/route.ts','utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  for (const scenario of ['denied','stale','changed','sent']) {
    let reads = 0, sends = 0, permission = '';
    const group = { key: 'a'.repeat(64), hash: 'b'.repeat(64), blocked: '', channel: 'sms', destination: '+15551234567', message: 'Server generated message', customer: 'Sample Person', items: [{ id: processor }] };
    const deps: Record<string, any> = {
      'server-only': {}, 'next/server': { NextResponse: { json: (body: any, options: any) => ({ body, status: options.status }) } },
      '@/lib/staffPermissions': { requireProcessorPermission: async (_: any, p: string) => { permission = p; return scenario === 'denied' ? { denied: { status: 403 } } : { context: { id: processor, role: 'admin' } }; } },
      '@/lib/supabaseClient': { getSupabaseServer: () => ({}) }, '@/lib/siteSettings': { getPublicSiteSettings: async () => ({ branding: { name: 'Sample Shop' } }) },
      '@/lib/pickupReminderServer': { loadPickupRows: async (_: any, id: string) => { assert.equal(id, processor); reads++; return []; }, pickupPreviews: () => scenario === 'stale' || (scenario === 'changed' && reads > 1) ? [] : [group] },
      '@/lib/dashboardRows': {}, '@/lib/dateFormat': { shopDate: () => '2026-11-29' },
      '@/lib/pickupReminderDelivery': { deliverPickupReminder: async (_: any, reservation: any, verify: any, send: any) => { assert.equal(reservation.destination, group.destination); assert.equal(reservation.message, group.message); if (!await verify()) return { state: 'skipped' }; await send(); return { state: 'sent' }; } },
      '@/lib/email': { sendEmail: () => { throw Error('Unexpected email'); } }, '@/lib/sms': { sendSms: async (value: any) => { sends++; assert.equal(value.to, group.destination); return { ok: true, sid: 'mock' }; } },
      '@/lib/auditLog': { writeAuditEntry: async () => {} },
    };
    const module = { exports: {} as any };
    new Function('require','module','exports',code)((key: string) => { assert.ok(key in deps, key); return deps[key]; }, module, module.exports);
    const result = await module.exports.POST({ json: async () => ({ ids: [processor], batchId: processor, key: group.key, hash: group.hash, destination: 'attacker', message: 'untrusted' }) });
    assert.equal(permission, 'manage_notifications');
    assert.equal(sends, scenario === 'sent' ? 1 : 0);
    if (scenario === 'denied') { assert.equal(reads, 0); assert.equal(result.status, 403); }
    if (scenario === 'stale') assert.equal(result.status, 409);
  }
}
