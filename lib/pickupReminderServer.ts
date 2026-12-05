import 'server-only';
import { createHash } from 'node:crypto';
import { dashboardRows } from '@/lib/dashboardRows';
import { groupPickupReminders, pickupReminderMessage, type PickupPreview } from '@/lib/pickupReminders';
import { shopDate } from '@/lib/dateFormat';
import { canSendSmsTo } from '@/lib/sms';

export const PICKUP_SELECT = 'id,tag,customer_name,phone,email,status,caping_status,specialty_status,webbs_status,process_type,process_type_requires_cape,specialty_products,webbs_order,picked_up_processing,picked_up_cape,picked_up_webbs,requires_tag,pending_deleted_at,pref_sms,pref_email,pref_call,sms_consent,finished_email_sent_at,meat_finished_sms_sent_at,cape_finished_email_sent_at,cape_finished_sms_sent_at,specialty_finished_email_sent_at,specialty_finished_sms_sent_at,webbs_delivered_email_sent_at,webbs_delivered_sms_sent_at,last_call_at';
export async function loadPickupRows(db: any, processorId: string, ids?: string[]) {
  if (!processorId) throw new Error('Processor required');
  const result = await dashboardRows(() => {
    let q = db.from('jobs').select(PICKUP_SELECT).eq('processor_id', processorId).is('pending_deleted_at', null);
    if (ids) q = q.in('id', ids);
    return q;
  });
  if (result.error) throw new Error('Could not load the current pickup orders. Refresh before sending.');
  return result.data;
}
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export function pickupPreviews(rows: Record<string, any>[], settings: any, today = shopDate()): PickupPreview[] {
  return groupPickupReminders(rows).map(({ identity, ...group }) => {
    const message = pickupReminderMessage({ identity, ...group }, String(settings.branding.name), String(settings.branding.phoneDisplay || ''));
    let blocked = group.reason;
    if (group.channel === 'call') blocked = settings.features.phoneCallEnabled === false
      ? 'Saved phone-call preference. Contact this customer manually; calls are disabled for new intakes.'
      : 'Prefers a phone call — use the call list.';
    if (group.lastContact && shopDate(group.lastContact) >= today) blocked = 'Already contacted today. Check the existing notification before sending another.';
    if (group.channel === 'sms') {
      const gate = canSendSmsTo(group.destination);
      if (!settings.features.smsEnabled || !gate.ok) blocked = 'SMS is unavailable for this customer or processor. Check SMS settings or contact them manually.';
      if (message.length > 1200) blocked = 'Combined text is too long. Contact this customer individually.';
    }
    if (group.channel === 'email' && (!process.env.EMAIL_FROM || !process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS)) blocked = 'Email sending is not configured.';
    return { ...group, key: hash(identity), message, hash: hash(JSON.stringify({ group, message })), blocked, attempt: null };
  });
}
