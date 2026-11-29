import { processTypeNeedsCapeWorkflow } from '@/lib/processorCatalog';

export type PickupTrack = 'meat' | 'cape' | 'specialty' | 'webbs';
export type PickupChannel = 'sms' | 'email' | 'call' | 'none';
export type PickupGroup = {
  identity: string; customer: string; channel: PickupChannel; destination: string; reason: string;
  items: Array<{ id: string; tag: string; tracks: PickupTrack[] }>;
  lastContact: string | null;
};
export const pickupTrackNames: Record<PickupTrack, string> = { meat: 'Meat', cape: 'Cape', specialty: 'Specialty', webbs: 'Webb’s' };
const clean = (value: unknown) => String(value || '').trim();
function phone(value: unknown) {
  const digits = clean(value).replace(/\D/g, '');
  return digits.length === 10 ? `+1${digits}` : digits.length === 11 && digits.startsWith('1') ? `+${digits}` : '';
}
function ready(value: unknown, extra = '') {
  const status = clean(value).toLowerCase();
  return ['finished', 'ready', 'ready for pickup', 'complete', 'completed', 'done', 'called'].includes(status) || (!!extra && status === extra);
}
export function readyPickupTracks(row: Record<string, any>): PickupTrack[] {
  if (row.pending_deleted_at || row.requires_tag || !clean(row.tag) || /^pending/i.test(row.tag)) return [];
  const tracks: PickupTrack[] = [];
  if (!row.picked_up_processing && ready(row.status)) tracks.push('meat');
  if (!row.picked_up_cape && processTypeNeedsCapeWorkflow(row.process_type, undefined, row.process_type_requires_cape) && ready(row.caping_status, 'caped')) tracks.push('cape');
  if (row.specialty_products && ready(row.specialty_status)) tracks.push('specialty');
  if (row.webbs_order && !row.picked_up_webbs && ready(row.webbs_status, 'delivered')) tracks.push('webbs');
  return tracks;
}
function contact(row: Record<string, any>): { channel: PickupChannel; destination: string } {
  const number = phone(row.phone), email = clean(row.email).toLowerCase();
  if (row.pref_sms && row.sms_consent && number) return { channel: 'sms', destination: number };
  if (row.pref_email && /^\S+@\S+\.\S+$/.test(email)) return { channel: 'email', destination: email };
  if (row.pref_call && number) return { channel: 'call', destination: number };
  return { channel: 'none', destination: '' };
}
const contactFields: Record<PickupTrack, string[]> = {
  meat: ['finished_email_sent_at', 'meat_finished_sms_sent_at'],
  cape: ['cape_finished_email_sent_at', 'cape_finished_sms_sent_at'],
  specialty: ['specialty_finished_email_sent_at', 'specialty_finished_sms_sent_at'],
  webbs: ['webbs_delivered_email_sent_at', 'webbs_delivered_sms_sent_at'],
};
export function groupPickupReminders(rows: Record<string, any>[]): PickupGroup[] {
  const groups = new Map<string, PickupGroup>();
  for (const row of rows) {
    const tracks = readyPickupTracks(row);
    if (!tracks.length) continue;
    const customer = clean(row.customer_name).replace(/\s+/g, ' ');
    const identity = `${customer.toLowerCase()}|${phone(row.phone) || clean(row.email).toLowerCase() || row.id}`;
    const choice = contact(row);
    let group = groups.get(identity);
    if (!group) {
      group = { identity, customer: customer || 'Name missing', ...choice, reason: choice.channel === 'none' ? 'No usable preferred contact method / SMS consent' : '', items: [], lastContact: null };
      groups.set(identity, group);
    } else if (group.channel !== choice.channel || group.destination !== choice.destination) {
      group.channel = 'none'; group.destination = ''; group.reason = 'Contact preferences differ between this customer’s deer. Review before sending.';
    }
    if (!customer) { group.channel = 'none'; group.reason = 'Customer name is missing.'; }
    if (group.items.some(item => item.id === row.id)) continue;
    group.items.push({ id: String(row.id), tag: clean(row.tag), tracks });
    for (const field of [...tracks.flatMap(track => contactFields[track]), 'last_call_at']) {
      const value = clean(row[field]);
      if (value && Number.isFinite(Date.parse(value)) && (!group.lastContact || Date.parse(value) > Date.parse(group.lastContact))) group.lastContact = value;
    }
  }
  return [...groups.values()].map(group => ({ ...group, items: group.items.sort((a,b) => a.id.localeCompare(b.id)) })).sort((a,b) => a.customer.localeCompare(b.customer));
}
export function pickupReminderMessage(group: PickupGroup, business: string, contactPhone: string) {
  const items = group.items.map(item => `Tag ${item.tag}: ${item.tracks.map(track => pickupTrackNames[track]).join(', ')}`).join('; ');
  return `${business}: Pickup reminder for ${group.customer}. Ready for pickup: ${items}. Please arrange pickup within the next 48 hours during shop hours. Please disregard this reminder if you have already picked up.${contactPhone ? ` Questions? Call ${contactPhone}.` : ''}`;
}

export type PickupPreview = Omit<PickupGroup, 'identity'> & {
  key: string; hash: string; message: string; blocked: string;
  attempt: { state: string; attempted_at: string } | null;
};
