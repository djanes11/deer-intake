import { shopDate } from '@/lib/dateFormat';

export type ActivityRow = {
  id: string; tag: string | null; customer_name: string | null; phone: string | null;
  dropoff_date: string | null; processing_finished_at: string | null; status: string | null;
  process_type: string | null; specialty_products: boolean | null; webbs_order: boolean | null;
  requires_tag: boolean | null; price_processing: number | null; price_specialty: number | null;
  paid_processing: boolean | null; paid_specialty: boolean | null;
  amount_paid_processing: number | null; amount_paid_specialty: number | null;
};
export function validReportDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
export function shiftReportDate(day: string, days: number) {
  const date = new Date(day + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
export function reportRange(params: Record<string, string | string[] | undefined>, today = shopDate()) {
  const start = typeof params.start === 'string' ? params.start : params.period === 'today' ? today : shiftReportDate(today, -6);
  const end = typeof params.end === 'string' ? params.end : today;
  if (!validReportDate(start) || !validReportDate(end) || start > end) throw new Error('Choose valid dates with the start on or before the end.');
  if ((Date.parse(end) - Date.parse(start)) / 86400000 > 365) throw new Error('Choose a range of 366 days or less.');
  return { start, end };
}
export function activitySummary(rows: ActivityRow[], start: string, end: string) {
  const days: Array<{ date: string; dropoffs: number; completions: number }> = [];
  for (let date = start; date <= end; date = shiftReportDate(date, 1)) days.push({ date, dropoffs: 0, completions: 0 });
  const byDay = new Map(days.map(day => [day.date, day]));
  const dropoffs: ActivityRow[] = [], completions: ActivityRow[] = [];
  // One deer counts once per report, even if it was scanned repeatedly.
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    const dropDay = row.dropoff_date ? byDay.get(row.dropoff_date) : undefined;
    if (dropDay) { dropDay.dropoffs++; dropoffs.push(row); }
    const finishDay = row.processing_finished_at ? byDay.get(shopDate(row.processing_finished_at)) : undefined;
    if (finishDay) { finishDay.completions++; completions.push(row); }
  }
  dropoffs.sort((a,b) => String(b.dropoff_date).localeCompare(String(a.dropoff_date)) || String(a.customer_name).localeCompare(String(b.customer_name)));
  completions.sort((a,b) => Date.parse(b.processing_finished_at!) - Date.parse(a.processing_finished_at!));
  return { days, dropoffs, completions };
}
