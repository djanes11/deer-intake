import 'server-only';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getStaffProcessorContext } from '@/lib/staffContext';
import { hasProcessorPermission } from '@/lib/staffPermissions';
import { getSupabaseServer } from '@/lib/supabaseClient';
import { dashboardRows } from '@/lib/dashboardRows';
import { shopDate, shopDayStartIso, formatDisplayDate, formatDisplayDateTime } from '@/lib/dateFormat';
import { activitySummary, reportRange, shiftReportDate, type ActivityRow } from '@/lib/activityReports';
import { publicOrderPayment } from '@/lib/publicOrderPayment';
import DashboardRefresh from '@/app/components/DashboardRefresh';
import styles from './reports.module.css';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
const money = (value: number | undefined) => value === undefined ? 'Not set' : `$${value.toFixed(2)}`;
const href = (start: string, end: string, view: string) => `/reports?${new URLSearchParams({ start, end, view })}#records`;

export default async function Reports({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const processor = await getStaffProcessorContext();
  if (processor.authType === 'none') redirect('/staff/login?next=%2Freports');
  if (!processor.id || !hasProcessorPermission(processor, 'view')) return <main className={styles.page}><p className={styles.error}>Staff access to a processor is required to view reports.</p></main>;
  const params = await searchParams;
  const today = shopDate(), weekStart = shiftReportDate(today, -6);
  let range: { start: string; end: string };
  try { range = reportRange(params, today); }
  catch (error) { return <main className={styles.page}><h1>Reports</h1><p className={styles.error}>{(error as Error).message}</p><Link href="/reports">Return to this week</Link></main>; }
  const view = params.view === 'completions' ? 'completions' : 'dropoffs';
  const queryStart = range.start < weekStart ? range.start : weekStart;
  const queryEnd = shiftReportDate(range.end > today ? range.end : today, 1);
  const supabase = getSupabaseServer();
  let rows: ActivityRow[];
  try {
    const result = await dashboardRows(() => supabase.from('jobs')
      .select('id,tag,customer_name,phone,dropoff_date,processing_finished_at,status,process_type,specialty_products,webbs_order,requires_tag,price_processing,price_specialty,paid_processing,paid_specialty,amount_paid_processing,amount_paid_specialty')
      .eq('processor_id', processor.id).is('pending_deleted_at', null)
      .or(`and(dropoff_date.gte.${queryStart},dropoff_date.lt.${queryEnd}),and(processing_finished_at.gte.${shopDayStartIso(queryStart)},processing_finished_at.lt.${shopDayStartIso(queryEnd)})`));
    if (result.error) throw result.error;
    rows = result.data;
  } catch { return <main className={styles.page}><h1>Reports</h1><p className={styles.error}>The report could not be loaded. No partial totals are shown. Please refresh to try again.</p><DashboardRefresh /></main>; }
  const week = activitySummary(rows, weekStart, today), daily = activitySummary(rows, today, today);
  const selected = activitySummary(rows, range.start, range.end);
  const records = selected[view];
  return <main className={styles.page}>
    <header className={styles.header}><div><h1>Reports</h1><p>Shop activity through {formatDisplayDate(today)} · Eastern Time</p></div><DashboardRefresh /></header>
    <div className={styles.cards}>{[
      { label: 'Drop-offs today', count: daily.dropoffs.length, start: today, view: 'dropoffs' },
      { label: 'Drop-offs · last 7 days', count: week.dropoffs.length, start: weekStart, view: 'dropoffs' },
      { label: 'Recorded completions today', count: daily.completions.length, start: today, view: 'completions' },
      { label: 'Recorded completions · last 7 days', count: week.completions.length, start: weekStart, view: 'completions' },
    ].map(card => <Link key={card.label} href={href(card.start, today, card.view)} className={styles.card}>{card.label}<strong>{card.count}</strong></Link>)}</div>
    <section className={styles.panel}><h2>Daily activity · last 7 days</h2><p className={styles.muted}>{formatDisplayDate(weekStart)}–{formatDisplayDate(today)}. Today plus the previous six calendar days.</p>
      <div className={styles.scroll}><table className={styles.table}><thead><tr><th>Date</th><th className={styles.number}>Dropped off</th><th className={styles.number}>Recorded completions</th></tr></thead><tbody>{[...week.days].reverse().map(day => <tr key={day.date}><td>{formatDisplayDate(day.date)}</td><td className={styles.number}><Link href={href(day.date, day.date, 'dropoffs')}>{day.dropoffs}</Link></td><td className={styles.number}><Link href={href(day.date, day.date, 'completions')}>{day.completions}</Link></td></tr>)}</tbody></table></div>
      <p className={styles.muted}>Completions use the saved processing-finished timestamp, including deer later picked up. Each deer counts once. Missing or inconsistent scans can understate actual work; completion dates are not estimated from current status or pickup dates.</p>
    </section>
    <section className={styles.panel} id="records"><h2>{view === 'dropoffs' ? 'Drop-offs' : 'Recorded completions'} · {records.length}</h2>
      <form key={`${view}-${range.start}-${range.end}`} action="/reports#records" method="get" className={styles.filters}><label>Report<select name="view" defaultValue={view}><option value="dropoffs">Drop-offs</option><option value="completions">Recorded completions</option></select></label><label>From<input type="date" name="start" required defaultValue={range.start} /></label><label>Through<input type="date" name="end" required defaultValue={range.end} /></label><button type="submit">Show report</button></form>
      <p className={styles.muted}>{formatDisplayDate(range.start)}–{formatDisplayDate(range.end)}, inclusive. Drop-offs include pending tag assignments and exclude removed intakes. Charges are saved processing and in-house specialty charges, not payments collected or separate Webb’s product charges.</p>
      <div className={styles.recordsScroll}><table className={`${styles.table} ${styles.recordsTable}`}><thead><tr><th>Customer / tag</th><th>{view === 'dropoffs' ? 'Drop-off date' : 'Completed'}</th><th>Processing / products</th><th>Current status</th><th className={styles.number}>Charges</th><th className={styles.number}>Balance</th></tr></thead><tbody>{records.map(row => {
        const payment = publicOrderPayment(row);
        const pending = row.requires_tag || !row.tag || /^pending/i.test(row.tag);
        return <tr key={row.id}><td><Link href={pending ? '/overnight/review' : `/intake?tag=${encodeURIComponent(row.tag!)}`}>{row.customer_name || 'Name not entered'}</Link><small>{pending ? 'Needs tag' : `Tag ${row.tag}`}{row.phone ? ` · ${row.phone}` : ''}</small></td><td>{view === 'dropoffs' ? formatDisplayDate(row.dropoff_date) : formatDisplayDateTime(row.processing_finished_at)}</td><td>{row.process_type || 'Not set'}<small>{[row.specialty_products ? 'In-house specialty' : '', row.webbs_order ? 'Webb’s' : ''].filter(Boolean).join(' · ') || 'No specialty / Webb’s'}</small></td><td>{row.status || 'Not set'}</td><td className={styles.number}>{money(payment.priceTotal)}</td><td className={styles.number}>{money(payment.owedTotal)}{payment.paidOverall ? <small>Paid / no balance</small> : null}</td></tr>;
      })}</tbody></table></div>{!records.length ? <p>No {view === 'dropoffs' ? 'drop-offs' : 'recorded completions'} in this date range.</p> : null}
    </section>
    <section className={styles.panel}><h2>More reports</h2><div className={styles.links}><Link href="/reports/ready-pickup">Ready for pickup / reminders</Link><Link href="/reports/called">Pickup queue</Link><Link href="/reports/contact-watch">Needs contact</Link><Link href="/reports/specialty">Specialty</Link>{processor.role === 'admin' ? <><Link href="/reports/balances">Outstanding balances</Link><Link href="/reports/owner-insights">Owner insights</Link></> : null}</div></section>
  </main>;
}
