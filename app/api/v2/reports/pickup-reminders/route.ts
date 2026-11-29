import 'server-only';
import { NextResponse } from 'next/server';
import { requireProcessorPermission } from '@/lib/staffPermissions';
import { getSupabaseServer } from '@/lib/supabaseClient';
import { getPublicSiteSettings } from '@/lib/siteSettings';
import { loadPickupRows, pickupPreviews } from '@/lib/pickupReminderServer';
import { dashboardRows } from '@/lib/dashboardRows';
import { shopDate } from '@/lib/dateFormat';
import { deliverPickupReminder } from '@/lib/pickupReminderDelivery';
import { sendEmail } from '@/lib/email';
import { sendSms } from '@/lib/sms';
import { writeAuditEntry } from '@/lib/auditLog';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;
const json = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
export async function GET(req: Request) {
  const { denied, context } = await requireProcessorPermission(req, 'view');
  if (denied) return denied;
  try {
    const db = getSupabaseServer(), today = shopDate();
    const [rows, settings, attempts, history] = await Promise.all([
      loadPickupRows(db, context!.id!), getPublicSiteSettings(null, context),
      dashboardRows(() => db.from('pickup_reminder_delivery').select('id,recipient_key,state,attempted_at').eq('processor_id', context!.id!).eq('reminder_day', today)),
      db.from('pickup_reminder_delivery').select('id,channel,destination,state,attempted_at,error,message').eq('processor_id', context!.id!).order('attempted_at', { ascending: false }).limit(100),
    ]);
    const setupNeeded = !!attempts.error || !!history.error;
    const groups = pickupPreviews(rows, settings, today).map(group => {
      const attempt = attempts.data.find((row: any) => row.recipient_key === group.key);
      return { ...group, attempt: attempt ? { state: attempt.state, attempted_at: attempt.attempted_at } : null,
        blocked: setupNeeded ? 'Reminder history is unavailable. Apply the pickup-reminder SQL setup or refresh.' : attempt ? `Reminder already attempted today (${attempt.state}).` : group.blocked };
    });
    return json({ ok: true, groups, history: history.error ? [] : history.data, setupNeeded, canSend: context!.role === 'admin', today });
  } catch { return json({ ok: false, error: 'Could not load pickup reminders. Nothing was sent.' }, 500); }
}
export async function POST(req: Request) {
  const { denied, context } = await requireProcessorPermission(req, 'manage_notifications');
  if (denied) return denied;
  try {
    const body = await req.json();
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!Array.isArray(body.ids) || !body.ids.length || body.ids.length > 100 || body.ids.some((id: unknown) => typeof id !== 'string' || !uuid.test(id)) || !uuid.test(String(body.batchId)) || !/^[a-f0-9]{64}$/.test(String(body.key)) || !/^[a-f0-9]{64}$/.test(String(body.hash))) return json({ ok: false, error: 'Invalid reminder request.' }, 400);
    const db = getSupabaseServer(), settings = await getPublicSiteSettings(null, context), today = shopDate();
    const current = async () => pickupPreviews(await loadPickupRows(db, context!.id!, body.ids), settings, today).find(group => group.key === body.key);
    const group = await current();
    if (!group || group.hash !== body.hash || group.blocked || !['sms','email'].includes(group.channel)) return json({ ok: false, state: 'skipped', error: group?.blocked || 'The order or contact details changed. Refresh and review.' }, 409);
    const result = await deliverPickupReminder(db, {
      processor_id: context!.id, recipient_key: group.key, reminder_day: today, batch_id: body.batchId,
      job_ids: group.items.map(item => item.id), channel: group.channel, destination: group.destination, message: group.message,
    }, async () => { const fresh = await current(); return !!fresh && fresh.hash === group.hash && !fresh.blocked; }, async () => {
      if (group.channel === 'sms') {
        const sent = await sendSms({ to: group.destination, body: group.message });
        return sent.ok ? { ok: true, id: sent.sid } : { ok: false, error: sent.error };
      }
      const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const sent = await sendEmail({ to: group.destination, subject: `${settings.branding.name}: pickup reminder`, text: group.message, html: `<p>${escape(group.message)}</p>` });
      return { ok: true, id: sent.id };
    });
    try { await writeAuditEntry({ req, processorId: context!.id, action: 'pickup.reminder', targetType: 'customer', targetLabel: group.customer, summary: `Pickup reminder ${result.state} via ${group.channel}`, details: { batchId: body.batchId, jobIds: group.items.map(item => item.id), state: result.state } }); } catch (error) { console.error('Pickup reminder audit failed', error); }
    return json({ ok: true, ...result });
  } catch { return json({ ok: false, state: 'uncertain', error: 'The reminder could not be confirmed. Refresh send history before trying again.' }, 500); }
}
