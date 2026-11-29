'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { pickupTrackNames, type PickupPreview, type PickupTrack } from '@/lib/pickupReminders';
import { formatDisplayDateTime } from '@/lib/dateFormat';
import styles from '../reports.module.css';

const API = '/api/v2/reports/pickup-reminders';
type History = { id: string; channel: string; destination: string; state: string; attempted_at: string; error: string | null; message: string };
const channelName = (channel: string) => ({ sms: 'Text', email: 'Email', call: 'Phone call', none: 'Review needed' }[channel] || channel);
export default function PickupRemindersClient() {
  const [groups, setGroups] = useState<PickupPreview[]>([]), [history, setHistory] = useState<History[]>([]);
  const [canSend, setCanSend] = useState(false), [setupNeeded, setSetupNeeded] = useState(false);
  const [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [track, setTrack] = useState<'all' | PickupTrack>('all'), [method, setMethod] = useState('all');
  const [selected, setSelected] = useState<Set<string>>(new Set()), [review, setReview] = useState<PickupPreview[] | null>(null);
  const [busy, setBusy] = useState(false), [results, setResults] = useState<Record<string, string>>({});
  const running = useRef(false), stop = useRef(false);
  const login = () => { window.location.assign('/staff/login?next=%2Freports%2Fready-pickup'); };
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const response = await fetch(API, { cache: 'no-store', signal: AbortSignal.timeout(20000) });
      if (response.status === 401) { login(); return; }
      const data = await response.json();
      if (!response.ok || !data.ok) throw Error(data.error || 'Could not load pickup orders.');
      setGroups(data.groups); setHistory(data.history || []); setCanSend(data.canSend); setSetupNeeded(data.setupNeeded); setSelected(new Set());
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load pickup orders.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const prevent = (event: BeforeUnloadEvent) => { if (running.current) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', prevent);
    return () => window.removeEventListener('beforeunload', prevent);
  }, []);
  const visible = groups.filter(group => (track === 'all' || group.items.some(item => item.tracks.includes(track))) && (method === 'all' || group.channel === method));
  const eligible = (group: PickupPreview) => !group.blocked && ['sms','email'].includes(group.channel);
  const selectedGroups = groups.filter(group => selected.has(group.key) && eligible(group));
  function choose(key: string, checked: boolean) { setSelected(previous => { const next = new Set(previous); if (checked) next.add(key); else next.delete(key); return next; }); }
  async function sendReviewed() {
    if (running.current || !review?.length || !canSend || error) return;
    running.current = true; stop.current = false; setBusy(true); setResults({});
    const batchId = crypto.randomUUID(), queue = review;
    try {
      for (const group of queue) {
        if (stop.current) break;
        setResults(previous => ({ ...previous, [group.key]: 'Sending…' }));
        try {
          const response = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(45000), body: JSON.stringify({ ids: group.items.map(item => item.id), key: group.key, hash: group.hash, batchId }) });
          if (response.status === 401) { stop.current = true; login(); throw Error('Session expired. Remaining customers were not sent reminders.'); }
          const result = await response.json();
          const state = result.state || 'uncertain';
          setResults(previous => ({ ...previous, [group.key]: `${state}: ${result.message || result.error || 'Check send history.'}` }));
          if (state === 'uncertain' || response.status === 403 || response.status >= 500) stop.current = true;
        } catch {
          stop.current = true;
          setResults(previous => ({ ...previous, [group.key]: 'Unconfirmed — stopped the batch. Refresh history and check delivery before sending again.' }));
        }
      }
    } finally {
      running.current = false; setBusy(false); setReview(null); setSelected(new Set()); await load();
    }
  }
  const locked = busy || loading || !!review;
  return <main className={styles.page}>
    <header className={styles.header}><div><h1>Ready for Pickup</h1><p>Meat, capes, specialty, and Webb’s waiting to be collected.</p></div><Link className="btn secondary" href="/reports">Reports overview</Link></header>
    <section className={styles.panel}>
      <div className={styles.filters}><label>Ready items<select value={track} disabled={locked} onChange={e => { setTrack(e.target.value as typeof track); setSelected(new Set()); }}><option value="all">All ready items</option>{Object.entries(pickupTrackNames).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></label><label>Contact method<select value={method} disabled={locked} onChange={e => { setMethod(e.target.value); setSelected(new Set()); }}><option value="all">All methods</option><option value="sms">Text</option><option value="email">Email</option><option value="call">Phone call list</option><option value="none">Review needed</option></select></label><button type="button" disabled={locked} onClick={() => void load()}>Refresh list</button></div>
      <p className={styles.muted}>One row per customer, combining their ready deer. Filtering by an item still includes everything ready in that customer’s reminder. Customers who prefer calls stay in the call list. Missing or conflicting preferences require review.</p>
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      {setupNeeded ? <p className={styles.error}>Sending is disabled until reminder history is available. The pickup-reminder SQL setup must be applied before using bulk reminders.</p> : null}
      {!canSend && !loading ? <p className={styles.muted}>Only processor admins can send bulk reminders.</p> : null}
      {loading ? <p>Loading current pickup orders…</p> : <h2>{visible.length} customers · {visible.reduce((sum, group) => sum + group.items.length, 0)} deer</h2>}
      {canSend ? <div className={styles.filters}><button type="button" disabled={locked || !!error} onClick={() => setSelected(new Set(visible.filter(eligible).map(group => group.key)))}>Select eligible customers shown</button><button type="button" disabled={locked} onClick={() => setSelected(new Set())}>Clear selection</button><button type="button" disabled={locked || !!error || !selectedGroups.length} onClick={() => setReview(selectedGroups)}>Review {selectedGroups.length} reminders</button></div> : null}
      <p className={styles.muted}>No messages are sent until you review and confirm. One bulk reminder attempt per customer per day, using Eastern Time. Customers already contacted today are excluded.</p>
      <div className={styles.recordsScroll}><table className={`${styles.table} ${styles.recordsTable}`}><thead><tr><th>Customer</th><th>Ready items</th><th>Preferred method</th><th>Last contact / reminder</th></tr></thead><tbody>{visible.map(group => <tr key={group.key}><td>{canSend ? <input type="checkbox" aria-label={`Select ${group.customer}`} disabled={locked || !!error || !eligible(group)} checked={selected.has(group.key)} onChange={e => choose(group.key, e.target.checked)} /> : null} {group.customer}</td><td>{group.items.map(item => <div key={item.id}><Link href={`/intake?tag=${encodeURIComponent(item.tag)}`}>Tag {item.tag}</Link>: {item.tracks.map(t => pickupTrackNames[t]).join(', ')}</div>)}</td><td>{channelName(group.channel)}<small>{group.channel === 'call' ? <a href={`tel:${group.destination}`}>{group.destination}</a> : group.destination}</small>{group.blocked ? <small>{group.blocked}</small> : null}</td><td>{group.attempt ? `${group.attempt.state} · ${formatDisplayDateTime(group.attempt.attempted_at)}` : formatDisplayDateTime(group.lastContact)}</td></tr>)}</tbody></table></div>
      {!loading && !visible.length ? <p>No ready orders match these filters.</p> : null}
    </section>
    {review ? <section className={styles.panel} aria-label="Review reminders"><h2>Review {review.length} individual reminders</h2><p>Each customer receives a separate message through their saved preferred method. No group text or shared email recipient list.</p><p className={styles.muted}>Texts can use multiple billable segments. Current readiness, contact preferences, and consent are checked again before sending. Keep this page open until the batch finishes.</p>{review.map(group => <details key={group.key} open={review.length === 1}><summary>{group.customer} · {channelName(group.channel)} · {group.destination}</summary><p style={{ whiteSpace: 'pre-wrap' }}>{group.message}</p></details>)}<div className={styles.filters} style={{ marginTop: 16 }}><button type="button" disabled={busy} onClick={() => void sendReviewed()}>Send {review.length} pickup reminders</button><button type="button" disabled={busy} onClick={() => setReview(null)}>Back without sending</button>{busy ? <button type="button" onClick={() => { stop.current = true; }}>Stop after current customer</button> : null}</div></section> : null}
    {!!Object.keys(results).length ? <section className={styles.panel} aria-live="polite"><h2>{busy ? 'Sending reminders' : 'Batch results'}</h2>{Object.entries(results).map(([key,value]) => <p key={key}>{groups.find(group => group.key === key)?.customer || 'Customer'}: {value}</p>)}<p className={styles.muted}>Customers not listed here were not attempted. “Sent” means accepted by the provider, not confirmed read or delivered. Unconfirmed sends are not automatically retried.</p></section> : null}
    <section className={styles.panel}><h2>Recent reminder history</h2><div className={styles.recordsScroll}><table className={`${styles.table} ${styles.recordsTable}`}><thead><tr><th>Attempted</th><th>Method / recipient</th><th>Result</th><th>Message</th></tr></thead><tbody>{history.map(row => <tr key={row.id}><td>{formatDisplayDateTime(row.attempted_at)}</td><td>{channelName(row.channel)}<small>{row.destination}</small></td><td>{row.state}<small>{row.error}</small></td><td>{row.message}</td></tr>)}</tbody></table></div>{!history.length ? <p>No reminder history available.</p> : <p className={styles.muted}>Latest 100 attempts. A “sending” entry that persists may be unconfirmed; check provider delivery before contacting the customer again.</p>}</section>
  </main>;
}
