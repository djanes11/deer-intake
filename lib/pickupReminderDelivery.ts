/** At most one bulk reminder attempt per customer per shop day, across browsers/servers. */
export async function deliverPickupReminder(db: any, reservation: Record<string, any>, verify: () => Promise<boolean>, send: () => Promise<{ ok: boolean; id?: string; error?: string }>) {
  const { data, error } = await db.from('pickup_reminder_delivery').insert({ ...reservation, state: 'sending' }).select('id').single();
  if (error?.code === '23505') return { state: 'skipped', message: 'A reminder was already attempted for this customer today.' };
  if (error || !data?.id) throw new Error('Cannot reserve the reminder. Verify the pickup-reminder SQL setup; nothing was sent.');
  let state = 'uncertain', message = 'Result uncertain. Check delivery before contacting this customer again.', providerId: string | null = null;
  try {
    if (!await verify()) { state = 'skipped'; message = 'Ready items or contact details changed. Refresh and review.'; }
    else {
      const result = await send();
      if (result.ok) { state = 'sent'; message = 'Accepted by the messaging provider.'; providerId = result.id || null; }
      else { state = 'failed'; message = result.error || 'Provider did not accept the reminder.'; }
    }
  } catch { /* A provider may have accepted a send before the connection failed. Never retry automatically. */ }
  try {
    const result = await db.from('pickup_reminder_delivery').update({ state, provider_id: providerId, sent_at: state === 'sent' ? new Date().toISOString() : null, error: state === 'sent' ? null : message }).eq('id', data.id).eq('processor_id', reservation.processor_id);
    if (result.error) message += ' Send-history update failed; the reservation still prevents another attempt today.';
  } catch { message += ' Send-history update failed; the reservation still prevents another attempt today.'; }
  return { state, message };
}
