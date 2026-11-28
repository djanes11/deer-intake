// Match the shop timezone already used by the state forms, on server and client.
export const SHOP_TIME_ZONE = 'America/New_York';
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export function shopDate(value: string | Date = new Date()): string {
  if (typeof value === 'string' && DATE_ONLY.test(value)) return value;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: SHOP_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const part = (name: string) => parts.find(p => p.type === name)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function shopSeasonStart(value: string | Date = new Date()) {
  const [year, month] = shopDate(value).split('-').map(Number);
  return `${month >= 7 ? year : year - 1}-07-01`;
}

export function shopDayStartIso(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  const midnight = Date.UTC(year, month - 1, date);
  let instant = midnight;
  const formatter = new Intl.DateTimeFormat('en-US', { timeZone: SHOP_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  for (let i = 0; i < 3; i++) {
    const parts = formatter.formatToParts(new Date(instant));
    const part = (type: string) => Number(parts.find(p => p.type === type)?.value);
    const localAsUtc = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second'));
    instant = midnight - (localAsUtc - instant);
  }
  return new Date(instant).toISOString();
}

export function formatDisplayDate(value: string | null | undefined) {
  if (!value) return '-';
  if (DATE_ONLY.test(value)) return `${value.slice(5, 7)}/${value.slice(8, 10)}/${value.slice(2, 4)}`;
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) return String(value);
  return new Intl.DateTimeFormat('en-US', {
    timeZone: SHOP_TIME_ZONE,
    month: '2-digit',
    day: '2-digit',
    year: '2-digit',
  }).format(d);
}

export function formatDisplayDateTime(value: string | null | undefined) {
  if (!value) return '-';
  if (DATE_ONLY.test(value)) return formatDisplayDate(value);
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) return String(value);
  return new Intl.DateTimeFormat('en-US', {
    timeZone: SHOP_TIME_ZONE,
    month: '2-digit',
    day: '2-digit',
    year: '2-digit',
    hour: 'numeric',
    minute: '2-digit',
  }).format(d);
}
