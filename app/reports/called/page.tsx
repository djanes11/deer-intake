'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { searchJobs, patchJob } from '@/lib/api';
import { PICKUP_SORT_COLUMNS, sortPickupRows, processingPaymentLabel, type PickupSortKey } from '@/lib/pickupQueueSort';
import { formatDisplayDateTime, shopDate } from '@/lib/dateFormat';

export const dynamic = 'force-dynamic';

type Track = 'meat' | 'cape' | 'webbs';

type Row = {
  processType: string;
  webbsOrder: boolean;
  updatedAt?: string;
  tag: string;
  confirmation: string;
  customer: string;
  phone: string;
  track: Track;
  queueAt?: string;
  calledAt?: string;
  readyAt?: string;
  priceProc: number;
  priceSpec: number;
  totalDue: number;
  amountPaidProc: number;
  amountPaidSpec: number;
  procDue: number;
  specDue: number;
  paymentMethodProc?: 'cash' | 'card' | 'check' | 'other' | null;
  paymentMethodSpec?: 'cash' | 'card' | 'check' | 'other' | null;
  paidProcessing?: boolean;
  paidSpecialty?: boolean;
  paidProcessingAt?: string;
  paidSpecialtyAt?: string;
  pickedUp?: boolean;
  pickedUpAt?: string;
  pickedUpBy?: string;
  pickupNotes?: string;
};

function money(value: number | null | undefined) {
  return `$${Number(value || 0).toFixed(2)}`;
}

function remaining(price: number, paid: number) {
  return Math.max(0, (Number(price || 0) || 0) - (Number(paid || 0) || 0));
}

function isCalled(value?: string) {
  return String(value || '').trim().toLowerCase() === 'called';
}

function isReadyLike(value?: string) {
  const v = String(value || '').trim().toLowerCase();
  if (!v || v === 'called' || v === 'picked up') return false;
  return /finish|ready|complete|completed|done|caped|delivered/.test(v);
}

function ageSince(value?: string) {
  if (!value) return '-';
  const when = new Date(value);
  if (Number.isNaN(when.getTime())) return '-';
  const ms = Date.now() - when.getTime();
  if (ms < 0) return '-';
  const hours = Math.floor(ms / (1000 * 60 * 60));
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days}d`;
}

async function fetchCalled(): Promise<Row[]> {
  const res = await searchJobs('@recall');
  const rows = (Array.isArray(res?.rows) ? res.rows : []) as any[];
  const out: Row[] = [];

  for (const r of rows) {
    const tag = String(r?.tag ?? r?.Tag ?? '').trim();
    if (!tag) continue;

    const customer = String(r?.customer ?? r?.Customer ?? r?.['Customer Name'] ?? '').trim();
    const phone = String(r?.phone ?? r?.Phone ?? '').trim();
    const confirmation = String(r?.confirmation ?? r?.Confirmation ?? '').trim();

    const status = String(r?.status ?? r?.Status ?? '').trim();
    const capingStatus = String(r?.capingStatus ?? r?.['Caping Status'] ?? '').trim();
    const webbsStatus = String(r?.webbsStatus ?? r?.['Webbs Status'] ?? '').trim();

    const calledAt =
      String(r?.lastCallAt ?? r?.lastCalledAt ?? r?.['Last Call At'] ?? r?.calledAt ?? '').trim() || undefined;
    const meatFinishedSmsSentAt = String(r?.meatFinishedSmsSentAt ?? r?.meat_finished_sms_sent_at ?? '').trim() || undefined;
    const meatFinishedEmailSentAt = String(r?.meatFinishedEmailSentAt ?? r?.finished_email_sent_at ?? '').trim() || undefined;
    const capeFinishedSmsSentAt = String(r?.capeFinishedSmsSentAt ?? r?.cape_finished_sms_sent_at ?? '').trim() || undefined;
    const capeFinishedEmailSentAt = String(r?.capeFinishedEmailSentAt ?? r?.cape_finished_email_sent_at ?? '').trim() || undefined;
    const webbsDeliveredSmsSentAt = String(r?.webbsDeliveredSmsSentAt ?? r?.webbs_delivered_sms_sent_at ?? '').trim() || undefined;
    const webbsDeliveredEmailSentAt = String(r?.webbsDeliveredEmailSentAt ?? r?.webbs_delivered_email_sent_at ?? '').trim() || undefined;

    const savedProc = Number(
      r?.priceProcessing ??
      r?.price_processing ??
      r?.processingPrice ??
      r?.['Processing Price'] ??
      0
    ) || 0;
    const savedSpec = Number(
      r?.priceSpecialty ??
      r?.price_specialty ??
      r?.specialtyPrice ??
      r?.['Specialty Price'] ??
      0
    ) || 0;

    // Saved prices are authoritative, including deliberate zero-price overrides.
    const priceProc = savedProc;
    const priceSpec = savedSpec;
    const processType = String(r?.processType ?? r?.process_type ?? r?.['Process Type'] ?? '').trim();
    const webbsOrder = !!(r?.webbsOrder ?? r?.webbs_order ?? r?.['Webbs Order']);

    const paidProcessing = !!(r?.paidProcessing ?? r?.paid_processing ?? r?.['Paid Processing']);
    const paidSpecialty = !!(r?.paidSpecialty ?? r?.paid_specialty ?? r?.['Paid Specialty']);
    const amountPaidProc = Number(r?.amountPaidProcessing ?? r?.amount_paid_processing ?? 0) || 0;
    const amountPaidSpec = Number(r?.amountPaidSpecialty ?? r?.amount_paid_specialty ?? 0) || 0;
    const paymentMethodProc = String(r?.paymentMethodProcessing ?? r?.payment_method_processing ?? '').trim().toLowerCase() || null;
    const paymentMethodSpec = String(r?.paymentMethodSpecialty ?? r?.payment_method_specialty ?? '').trim().toLowerCase() || null;
    const paidProcessingAt = String(r?.paidProcessingAt ?? r?.paid_processing_at ?? '').trim() || undefined;
    const paidSpecialtyAt = String(r?.paidSpecialtyAt ?? r?.paid_specialty_at ?? '').trim() || undefined;
    const procDue = remaining(priceProc, amountPaidProc);
    const specDue = remaining(priceSpec, amountPaidSpec);
    const pickedUpProcessing = !!(r?.pickedUpProcessing ?? r?.picked_up_processing ?? r?.['Picked Up - Processing']);
    const pickedUpCape = !!(r?.pickedUpCape ?? r?.picked_up_cape ?? r?.['Picked Up - Cape']);
    const pickedUpWebbs = !!(r?.pickedUpWebbs ?? r?.picked_up_webbs ?? r?.['Picked Up - Webbs']);

    const pickedUpProcessingAt = String(r?.pickedUpProcessingAt ?? r?.picked_up_processing_at ?? '').trim() || undefined;
    const pickedUpCapeAt = String(r?.pickedUpCapeAt ?? r?.picked_up_cape_at ?? '').trim() || undefined;
    const pickedUpWebbsAt = String(r?.pickedUpWebbsAt ?? r?.picked_up_webbs_at ?? '').trim() || undefined;
    const pickedUpBy = String(r?.pickedUpBy ?? r?.picked_up_by ?? '').trim() || undefined;
    const pickupNotes = String(r?.pickupNotes ?? r?.pickup_notes ?? '').trim() || undefined;

    const processingFinishedAt = String(r?.processingFinishedAt ?? r?.processing_finished_at ?? '').trim() || undefined;

    const meatReadyAt = processingFinishedAt || meatFinishedSmsSentAt || meatFinishedEmailSentAt || calledAt;
    const capeReadyAt = capeFinishedSmsSentAt || capeFinishedEmailSentAt || calledAt;
    const webbsReadyAt = webbsDeliveredSmsSentAt || webbsDeliveredEmailSentAt || calledAt;

    if (isCalled(status) || isReadyLike(status)) {
      out.push({
        processType, webbsOrder,
        updatedAt: r.updatedAt || r.updated_at,
        tag,
        confirmation,
        customer,
        phone,
        track: 'meat',
        queueAt: calledAt || meatReadyAt,
        calledAt,
        readyAt: meatReadyAt,
        priceProc,
        priceSpec,
        amountPaidProc,
        amountPaidSpec,
        procDue,
        specDue,
        paymentMethodProc: paymentMethodProc as any,
        paymentMethodSpec: paymentMethodSpec as any,
        totalDue: procDue + specDue,
        paidProcessing,
        paidSpecialty,
        paidProcessingAt,
        paidSpecialtyAt,
        pickedUp: pickedUpProcessing,
        pickedUpAt: pickedUpProcessingAt,
        pickedUpBy,
        pickupNotes,
      });
    }
    if (isCalled(capingStatus) || isReadyLike(capingStatus)) {
      out.push({
        processType, webbsOrder,
        updatedAt: r.updatedAt || r.updated_at,
        tag,
        confirmation,
        customer,
        phone,
        track: 'cape',
        queueAt: calledAt || capeReadyAt,
        calledAt,
        readyAt: capeReadyAt,
        priceProc,
        priceSpec,
        amountPaidProc,
        amountPaidSpec,
        procDue,
        specDue,
        paymentMethodProc: paymentMethodProc as any,
        paymentMethodSpec: paymentMethodSpec as any,
        totalDue: 0,
        paidProcessing,
        paidSpecialty,
        paidProcessingAt,
        paidSpecialtyAt,
        pickedUp: pickedUpCape,
        pickedUpAt: pickedUpCapeAt,
        pickedUpBy,
        pickupNotes,
      });
    }
    if (isCalled(webbsStatus) || isReadyLike(webbsStatus)) {
      out.push({
        processType, webbsOrder,
        updatedAt: r.updatedAt || r.updated_at,
        tag,
        confirmation,
        customer,
        phone,
        track: 'webbs',
        queueAt: calledAt || webbsReadyAt,
        calledAt,
        readyAt: webbsReadyAt,
        priceProc,
        priceSpec,
        amountPaidProc,
        amountPaidSpec,
        procDue,
        specDue,
        paymentMethodProc: paymentMethodProc as any,
        paymentMethodSpec: paymentMethodSpec as any,
        totalDue: 0,
        paidProcessing,
        paidSpecialty,
        paidProcessingAt,
        paidSpecialtyAt,
        pickedUp: pickedUpWebbs,
        pickedUpAt: pickedUpWebbsAt,
        pickedUpBy,
        pickupNotes,
      });
    }
  }

  const order: Record<Track, number> = { meat: 0, cape: 1, webbs: 2 };
  out.sort((a, b) => {
    const at = (a.queueAt || a.calledAt || a.readyAt || '').localeCompare(b.queueAt || b.calledAt || b.readyAt || '');
    if (at !== 0) return -at;
    return order[a.track] - order[b.track];
  });

  return out;
}

async function recordPayment(
  tag: string,
  kind: 'processing' | 'specialty',
  amount: number,
  method: 'cash' | 'card' | 'check' | 'other' | null,
  updatedAt?: string,
) {
  return patchJob(
    kind === 'specialty'
      ? ({ tag, updatedAt, amountPaidSpecialty: amount, paymentMethodSpecialty: method } as any)
      : ({ tag, updatedAt, amountPaidProcessing: amount, paymentMethodProcessing: method } as any),
  );
}

function mergePaymentUpdate(row: Row, job: any): Row {
  const priceProc = Number(job?.priceProcessing ?? job?.price_processing ?? row.priceProc ?? 0) || 0;
  const priceSpec = Number(job?.priceSpecialty ?? job?.price_specialty ?? row.priceSpec ?? 0) || 0;
  const amountPaidProc = Number(job?.amountPaidProcessing ?? job?.amount_paid_processing ?? row.amountPaidProc ?? 0) || 0;
  const amountPaidSpec = Number(job?.amountPaidSpecialty ?? job?.amount_paid_specialty ?? row.amountPaidSpec ?? 0) || 0;
  const procDue = remaining(priceProc, amountPaidProc);
  const specDue = remaining(priceSpec, amountPaidSpec);

  return {
    ...row,
    updatedAt: job?.updatedAt ?? row.updatedAt,
    priceProc,
    priceSpec,
    amountPaidProc,
    amountPaidSpec,
    procDue,
    specDue,
    totalDue: row.track === 'meat' ? procDue + specDue : row.totalDue,
    paymentMethodProc: (String(job?.paymentMethodProcessing ?? job?.payment_method_processing ?? row.paymentMethodProc ?? '').trim().toLowerCase() || null) as any,
    paymentMethodSpec: (String(job?.paymentMethodSpecialty ?? job?.payment_method_specialty ?? row.paymentMethodSpec ?? '').trim().toLowerCase() || null) as any,
    paidProcessing: Boolean(job?.paidProcessing ?? job?.paid_processing ?? row.paidProcessing),
    paidSpecialty: Boolean(job?.paidSpecialty ?? job?.paid_specialty ?? row.paidSpecialty),
    paidProcessingAt: String(job?.paidProcessingAt ?? job?.paid_processing_at ?? row.paidProcessingAt ?? '').trim() || undefined,
    paidSpecialtyAt: String(job?.paidSpecialtyAt ?? job?.paid_specialty_at ?? row.paidSpecialtyAt ?? '').trim() || undefined,
  };
}

async function markPickedUp(tag: string, track: Track, pickedUpBy?: string, pickupNotes?: string) {
  const now = new Date().toISOString();
  const shared = {
    pickedUpBy: String(pickedUpBy || '').trim() || null,
    pickupNotes: String(pickupNotes || '').trim() || null,
  };

  if (track === 'meat') {
    return patchJob({ tag, status: 'Picked Up', pickedUpProcessing: true, pickedUpProcessingAt: now, ...shared } as any);
  }
  if (track === 'cape') {
    return patchJob({ tag, capingStatus: 'Picked Up', pickedUpCape: true, pickedUpCapeAt: now, ...shared } as any);
  }
  return patchJob({ tag, webbsStatus: 'Picked Up', pickedUpWebbs: true, pickedUpWebbsAt: now, ...shared } as any);
}

function TrackBadge({ track }: { track: Track | string }) {
  const t = String(track || '').toLowerCase();
  const label = t === 'webbs' ? 'Webbs' : t === 'cape' ? 'Cape' : 'Meat';
  const styles: React.CSSProperties =
    t === 'webbs'
      ? { background: '#5f7f57', color: '#fff' }
      : t === 'cape'
      ? { background: '#406c4d', color: '#fff' }
      : { background: '#235532', color: '#fff' };

  return (
    <span
      style={{
        display: 'inline-block',
        padding: '6px 12px',
        borderRadius: 999,
        fontWeight: 800,
        fontSize: 14,
        letterSpacing: 0.3,
        lineHeight: 1,
        textTransform: 'capitalize',
        ...styles,
      }}
    >
      {label}
    </span>
  );
}

function PaymentBadge({ row }: { row: Row }) {
  if (row.track !== 'meat') {
    return <span className="badge neutral">Included</span>;
  }
  if (row.totalDue > 0) {
    return <span className="badge warn">{row.totalDue < row.priceProc + row.priceSpec ? `${money(row.totalDue)} due` : 'Unpaid'}</span>;
  }
  return <span className="badge ok">Paid</span>;
}

export default function CalledPickupQueue() {
  return <Suspense fallback={<main className="app-frame">Loading pickup queue...</main>}><CalledPickupContent /></Suspense>;
}

function CalledPickupContent() {
  const params = useSearchParams();
  const linkedTrack = params.get('track');
  const linkedTag = params.get('tag')?.trim() || '';
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState<string>('');
  const [selectedKey, setSelectedKey] = useState<string>('');
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<PickupSortKey>('called');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  function changeSort(key: PickupSortKey) {
    if (key === sortKey) setSortDirection(value => value === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDirection('asc'); }
  }
  const [trackFilter, setTrackFilter] = useState<'all' | Track>('all');
  const [showPickedUp, setShowPickedUp] = useState(false);
  const [showUnpaidOnly, setShowUnpaidOnly] = useState(false);
  const [staffRole, setStaffRole] = useState<'admin' | 'staff' | 'readonly' | null>(null);
  const [webbsEnabled, setWebbsEnabled] = useState(true);
  const [pickedUpByInput, setPickedUpByInput] = useState('');
  const [pickupNotesInput, setPickupNotesInput] = useState('');
  const [processingPaymentInput, setProcessingPaymentInput] = useState('');
  const [specialtyPaymentInput, setSpecialtyPaymentInput] = useState('');
  const [processingPaymentMethod, setProcessingPaymentMethod] = useState<'cash' | 'card' | 'check' | 'other'>('cash');
  const [specialtyPaymentMethod, setSpecialtyPaymentMethod] = useState<'cash' | 'card' | 'check' | 'other'>('cash');

  useEffect(() => {
    const track = linkedTrack;
    if (track === 'meat' || track === 'cape' || track === 'webbs') {
      setTrackFilter(track);
      setSelectedKey(linkedTag ? `${linkedTag}|${track}` : '');
    } else {
      setTrackFilter('all');
      setSelectedKey('');
    }
    setSearch(linkedTag);
  }, [linkedTrack, linkedTag]);

  const summary = useMemo(() => {
    const openRows = rows.filter((row) => !row.pickedUp);
    const readyUnpaid = openRows.filter((row) => row.track === 'meat' && row.totalDue > 0);
    const pickedUpRows = rows.filter((row) => row.pickedUp);
    return {
      openCount: openRows.length,
      readyUnpaidCount: readyUnpaid.length,
      readyUnpaidTotal: readyUnpaid.reduce((sum, row) => sum + row.totalDue, 0),
      pickedUpTodayCount: pickedUpRows.filter((row) => {
        if (!row.pickedUpAt) return false;
        return shopDate(row.pickedUpAt) === shopDate();
      }).length,
    };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sortPickupRows(rows.filter((row) => {
      if (!showPickedUp && row.pickedUp) return false;
      if (trackFilter !== 'all' && row.track !== trackFilter) return false;
      if (showUnpaidOnly && !(row.track === 'meat' && row.totalDue > 0)) return false;
      if (!q) return true;
      return [row.tag, row.customer, row.confirmation, row.phone, row.track, row.processType].some((value) =>
        String(value || '').toLowerCase().includes(q)
      );
    }), sortKey, sortDirection);
  }, [rows, search, trackFilter, showPickedUp, showUnpaidOnly, sortKey, sortDirection]);

  const selected = useMemo(
    () => filteredRows.find((r) => `${r.tag}|${r.track}` === selectedKey) || rows.find((r) => `${r.tag}|${r.track}` === selectedKey),
    [filteredRows, rows, selectedKey]
  );

  useEffect(() => {
    setPickedUpByInput(selected?.pickedUpBy || '');
    setPickupNotesInput(selected?.pickupNotes || '');
    setProcessingPaymentInput(selected?.procDue ? String(selected.procDue.toFixed(2)) : '');
    setSpecialtyPaymentInput(selected?.specDue ? String(selected.specDue.toFixed(2)) : '');
    setProcessingPaymentMethod((selected?.paymentMethodProc as any) || 'cash');
    setSpecialtyPaymentMethod((selected?.paymentMethodSpec as any) || 'cash');
  }, [selected?.tag, selected?.track, selected?.pickedUpBy, selected?.pickupNotes, selected?.procDue, selected?.specDue]);

  async function load() {
    setLoading(true);
    setErr(undefined);
    try {
      const list = await fetchCalled();
      const filtered = webbsEnabled ? list : list.filter((row) => row.track !== 'webbs');
      setRows(filtered);
      if (selectedKey && !filtered.some((r) => `${r.tag}|${r.track}` === selectedKey)) {
        setSelectedKey('');
      }
    } catch (e: any) {
      setErr(String(e?.message || e));
      setRows([]);
      setSelectedKey('');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, [webbsEnabled]);

  useEffect(() => {
    fetch('/api/staff/site-settings', { cache: 'no-store' })
      .then((r) => r.json())
      .then((json) => {
        if (!json?.ok) return;
        setWebbsEnabled(json?.settings?.features?.webbsEnabled !== false);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetch('/api/admin/staff-context', { cache: 'no-store' })
      .then((r) => r.json())
      .then((json) => {
        if (!json?.ok) return;
        setStaffRole((json?.processor?.role as 'admin' | 'staff' | 'readonly' | null) || null);
      })
      .catch(() => {});
  }, []);

  const canUpdate = staffRole === 'admin' || staffRole === 'staff';
  const gridCols = '80px minmax(180px, 1.5fr) 85px 140px 70px 125px 155px 140px 115px 75px 85px';

  return (
    <main className="app-frame">
      <section className="app-hero">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 420px' }}>
            <div className="app-kicker">
              Pickup Workflow
            </div>
            <h1 className="app-title" style={{ fontSize: 'clamp(28px, 4vw, 34px)' }}>Called Pickup Queue</h1>
            <div className="app-copy">
              Use this page when a customer is coming to pick up. See what is owed, record who picked it up, and finish the handoff without guessing.
            </div>
          </div>
          <button onClick={load} className="btn small">{loading ? 'Refreshing...' : 'Refresh'}</button>
        </div>
      </section>

      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
        <div className="metric-card">
          <div className="metric-label">Open Pickup Items</div>
          <div className="metric-value">{summary.openCount}</div>
        </div>
        <div className="metric-card">
          <div className="metric-label">Ready for Pickup & Unpaid</div>
          <div className="metric-value">{summary.readyUnpaidCount}</div>
          <div className="metric-sub">{money(summary.readyUnpaidTotal)} still open</div>
        </div>
        <div className="metric-card">
          <div className="metric-label">Picked Up Today</div>
          <div className="metric-value">{summary.pickedUpTodayCount}</div>
        </div>
      </section>

      <section
        className="pickup-filters"
        style={{
          border: '1px solid rgba(154, 116, 60, 0.18)',
          borderRadius: 16,
          padding: 16,
          background: 'rgba(14, 13, 12, 0.88)',
          display: 'grid',
          gap: 12,
          gridTemplateColumns: 'minmax(260px, 1.2fr) minmax(160px, .6fr) auto auto auto',
          alignItems: 'end',
        }}
      >
        <label style={{ display: 'grid', gap: 6 }}>
          <span className="metric-label">Find a customer</span>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tag, customer name, confirmation #, or phone"
          />
        </label>

        <label style={{ display: 'grid', gap: 6 }}>
          <span className="metric-label">Track</span>
          <select value={trackFilter} onChange={(e) => setTrackFilter(e.target.value as 'all' | Track)}>
            <option value="all">All Tracks</option>
            <option value="meat">Meat</option>
            <option value="cape">Cape</option>
            {webbsEnabled ? <option value="webbs">Webbs</option> : null}
          </select>
        </label>

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 42 }}>
          <input type="checkbox" checked={showUnpaidOnly} onChange={(e) => setShowUnpaidOnly(e.target.checked)} />
          <span>Only show unpaid</span>
        </label>

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 42 }}>
          <input type="checkbox" checked={showPickedUp} onChange={(e) => setShowPickedUp(e.target.checked)} />
          <span>Include picked up</span>
        </label>

        <div style={{ color: '#b7a98d', fontWeight: 800, textAlign: 'right' }}>{filteredRows.length} shown</div>
      </section>

      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', margin: '12px 0' }}>
        <label>Sort by <select aria-label="Sort pickup queue by" value={sortKey} onChange={e => { setSortKey(e.target.value as PickupSortKey); setSortDirection('asc'); }}>{PICKUP_SORT_COLUMNS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <button type="button" className="btn secondary small" onClick={() => setSortDirection(value => value === 'asc' ? 'desc' : 'asc')}>{sortDirection === 'asc' ? 'Ascending ↑' : 'Descending ↓'}</button>
      </div>
      {err && <div className="err">{err}</div>}
      {!canUpdate && (
        <div className="card readonly-banner">
          Read-only access: you can review this queue and open printable intake details, but only Staff or Admin can mark processing paid or complete pickup actions.
        </div>
      )}

      {selected ? (
        <section className="selected-card">
          <div className="selected-top">
            <div>
              <div className="selected-eyebrow">Ready for Pickup</div>
              <div className="selected-title">
                {selected.customer || 'Unknown customer'}
                <span className="selected-tag">Tag {selected.tag}</span>
              </div>
              <div className="selected-meta">
                <span>Confirmation {selected.confirmation || '-'}</span>
                <span>{selected.phone || 'No phone'}</span>
                <span>
                  {selected.calledAt
                    ? `Called ${formatDisplayDateTime(selected.calledAt)}`
                    : selected.readyAt
                      ? `Ready ${formatDisplayDateTime(selected.readyAt)}`
                      : 'Not stamped yet'}
                </span>
              </div>
            </div>
            <TrackBadge track={selected.track} />
          </div>

          <div className="selected-grid">
            <div className="fact">
              <div className="fact-label">Balance</div>
              <div className="fact-value">{selected.track === 'meat' ? money(selected.totalDue) : 'Included'}</div>
              <div className="fact-sub">
                {selected.track === 'meat'
                  ? `Processing ${money(selected.procDue)} | Specialty ${money(selected.specDue)}`
                  : 'No pickup balance on this track'}
              </div>
            </div>
            <div className="fact">
              <div className="fact-label">Payment</div>
              <div className="fact-value">
                {selected.track === 'meat'
                  ? selected.totalDue > 0 ? 'Collect at pickup' : 'Paid in full'
                  : 'Not required'}
              </div>
              <div className="fact-sub">
                {selected.track === 'meat'
                  ? selected.totalDue > 0
                    ? `Record what was paid today and how it was paid before or during the handoff.${selected.paymentMethodProc || selected.paymentMethodSpec ? ` Last method: ${[selected.paymentMethodProc ? `processing ${selected.paymentMethodProc}` : null, selected.paymentMethodSpec ? `specialty ${selected.paymentMethodSpec}` : null].filter(Boolean).join(' | ')}.` : ''}`
                    : `This track is clear to hand off.${selected.paymentMethodProc || selected.paymentMethodSpec ? ` Last method: ${[selected.paymentMethodProc ? `processing ${selected.paymentMethodProc}` : null, selected.paymentMethodSpec ? `specialty ${selected.paymentMethodSpec}` : null].filter(Boolean).join(' | ')}.` : ''}`
                  : 'Cape and Webbs tracks do not carry a separate balance here.'}
              </div>
            </div>
            <div className="fact">
              <div className="fact-label">Paid At</div>
              <div className="fact-value">
                {selected.track === 'meat'
                  ? selected.paidProcessingAt || selected.paidSpecialtyAt
                    ? 'Payment recorded'
                    : 'Not fully paid'
                  : 'Included'}
              </div>
              <div className="fact-sub">
                {selected.track === 'meat'
                  ? [
                      selected.paidProcessingAt ? `Processing ${formatDisplayDateTime(selected.paidProcessingAt)}` : null,
                      selected.paidSpecialtyAt ? `Specialty ${formatDisplayDateTime(selected.paidSpecialtyAt)}` : null,
                    ].filter(Boolean).join(' | ') || 'Processing and specialty will show here once they are fully paid.'
                  : 'Cape and Webbs tracks do not record a separate payment timestamp here.'}
              </div>
            </div>
            <div className="fact">
              <div className="fact-label">Waiting</div>
              <div className="fact-value">{ageSince(selected.queueAt || selected.calledAt || selected.readyAt)}</div>
              <div className="fact-sub">
                {selected.queueAt || selected.calledAt || selected.readyAt
                  ? formatDisplayDateTime(selected.queueAt || selected.calledAt || selected.readyAt)
                  : 'No ready timestamp'}
              </div>
            </div>
            <div className="fact">
              <div className="fact-label">Pickup Status</div>
              <div className="fact-value">{selected.pickedUp ? 'Picked up' : 'Ready for pickup'}</div>
              <div className="fact-sub">
                {selected.pickedUpAt ? formatDisplayDateTime(selected.pickedUpAt) : 'Still in pickup queue'}
              </div>
            </div>
            <div className="fact fact-wide">
              <div className="fact-label">Pickup Details</div>
              <div className="fact-value">{selected.pickedUpBy || 'Not recorded yet'}</div>
              <div className="fact-sub">
                {selected.pickupNotes
                  ? selected.pickupNotes
                  : 'Use the fields below to record who picked it up, how they paid, and any quick handoff notes.'}
              </div>
            </div>
          </div>

          {canUpdate ? (
            <div className="pickup-edit-grid">
              {selected?.track === 'meat' ? (
                <>
                  <label className="pickup-field">
                    <span className="pickup-label">Processing payment received</span>
                    <input
                      value={processingPaymentInput}
                      onChange={(e) => setProcessingPaymentInput(e.target.value)}
                      inputMode="decimal"
                      placeholder={selected.procDue ? selected.procDue.toFixed(2) : '0.00'}
                    />
                  </label>
                  <label className="pickup-field">
                    <span className="pickup-label">Processing payment type</span>
                    <select value={processingPaymentMethod} onChange={(e) => setProcessingPaymentMethod(e.target.value as any)}>
                      <option value="cash">Cash</option>
                      <option value="card">Card</option>
                      <option value="check">Check</option>
                      <option value="other">Other</option>
                    </select>
                  </label>
                  {selected.priceSpec > 0 ? (
                    <>
                      <label className="pickup-field">
                        <span className="pickup-label">Specialty payment received</span>
                        <input
                          value={specialtyPaymentInput}
                          onChange={(e) => setSpecialtyPaymentInput(e.target.value)}
                          inputMode="decimal"
                          placeholder={selected.specDue ? selected.specDue.toFixed(2) : '0.00'}
                        />
                      </label>
                      <label className="pickup-field">
                        <span className="pickup-label">Specialty payment type</span>
                        <select value={specialtyPaymentMethod} onChange={(e) => setSpecialtyPaymentMethod(e.target.value as any)}>
                          <option value="cash">Cash</option>
                          <option value="card">Card</option>
                          <option value="check">Check</option>
                          <option value="other">Other</option>
                        </select>
                      </label>
                    </>
                  ) : null}
                </>
              ) : null}
              <label className="pickup-field">
                <span className="pickup-label">Picked up by</span>
                <input
                  value={pickedUpByInput}
                  onChange={(e) => setPickedUpByInput(e.target.value)}
                  placeholder="Customer, spouse, friend, etc."
                />
              </label>
              <label className="pickup-field">
                <span className="pickup-label">Pickup notes</span>
                <textarea
                  value={pickupNotesInput}
                  onChange={(e) => setPickupNotesInput(e.target.value)}
                  rows={3}
                  placeholder="Cash collected, freezer bags returned, special handoff note, or anything worth recording."
                />
              </label>
            </div>
          ) : null}
        </section>
      ) : null}

      {loading ? (
        <div className="empty">Loading...</div>
      ) : filteredRows.length === 0 ? (
        <div className="empty">
          <div className="empty-title">Nobody is waiting in the pickup queue right now.</div>
          <div className="empty-copy">
            Orders will show here after staff marks them called from the ready-to-contact workflow. If you expected someone here, check whether they are still in Search, Call Report, or already marked picked up.
          </div>
        </div>
      ) : (
        <>
          <div className="mobile-called-list">
            {filteredRows.map((r) => {
              const key = `${r.tag}|${r.track}`;
              const isSel = key === selectedKey;
              return (
                <button
                  type="button"
                  key={`mobile:${r.tag}:${r.track}:${r.calledAt || ''}`}
                  className={`mobile-called-card ${isSel ? 'selected' : ''}`}
                  onClick={() => setSelectedKey(key)}
                >
                  <div className="mobile-called-top">
                    <div>
                      <div className="mobile-called-name">{r.customer || 'Unknown customer'}</div>
                      <div className="mobile-called-sub">Tag {r.tag || '-'} | Confirmation {r.confirmation || '-'}</div>
                    </div>
                    <TrackBadge track={r.track} />
                  </div>
                  <div className="mobile-called-meta">
                    <span>{r.phone || 'No phone'}</span>
                    <span>
                      {r.calledAt
                        ? `Called ${ageSince(r.calledAt)} ago`
                        : r.readyAt
                          ? `Ready ${ageSince(r.queueAt || r.readyAt)} ago`
                          : 'Not stamped yet'}
                    </span>
                    <span>{r.pickedUp ? 'Picked up' : 'Ready for pickup'}</span>
                  </div>
                  <div className="mobile-called-meta"><span>{r.processType || 'Processing type not recorded'}</span><span>Webb’s: {r.webbsOrder ? 'Yes' : 'No'}</span><span>Processing: {processingPaymentLabel(r)}{r.procDue > 0 ? ' — ' + money(r.procDue) + ' due' : ''}</span></div>
                  <div className="mobile-called-balance">
                    <div className="mobile-called-balance-main">{r.track === 'meat' ? money(r.totalDue) : 'Included'}</div>
                    <div className="mobile-called-balance-sub">
                      {r.track === 'meat'
                        ? (r.totalDue > 0 ? 'Next: collect payment and mark picked up.' : 'Next: confirm pickup and mark it complete.')
                        : 'Next: confirm pickup and mark it complete.'}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="table-wrap">
            <div className="thead" style={{ gridTemplateColumns: gridCols }}>
              {PICKUP_SORT_COLUMNS.map(([key, label]) => (
                <div key={key} role="columnheader" aria-sort={sortKey === key ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}>
                  <button type="button" className="sort-heading" onClick={() => changeSort(key)}>{label}{sortKey === key ? (sortDirection === 'asc' ? ' ↑' : ' ↓') : ' ↕'}</button>
                </div>
              ))}
            </div>

            {filteredRows.map((r, i) => {
              const key = `${r.tag}|${r.track}`;
              const isSel = key === selectedKey;
              return (
                <div
                  key={`${r.tag}:${r.track}:${r.calledAt || ''}`}
                  className={`trow ${isSel ? 'selected' : ''} ${i % 2 ? 'odd' : ''}`}
                  onClick={() => setSelectedKey(key)}
                  style={{ gridTemplateColumns: gridCols }}
                  title="Click to select"
                >
                  <div>
                    <a
                      href={canUpdate ? `/intake?tag=${encodeURIComponent(r.tag)}` : `/intake/${encodeURIComponent(r.tag)}`}
                      target="_blank"
                      rel="noopener"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {r.tag || '-'}
                    </a>
                  </div>
                  <div className="customer-cell">
                    <div className="customer-name">{r.customer || '-'}</div>
                    <div className="customer-sub">
                      Confirmation {r.confirmation || '-'}
                      {r.phone ? ` | ${r.phone}` : ''}
                    </div>
                  </div>
                  <div><TrackBadge track={r.track} /></div>
                  <div>{r.processType || '-'}</div>
                  <div>{r.webbsOrder ? <span className="badge ready">Yes</span> : 'No'}</div>
                  <div><span className={r.procDue > 0 ? 'badge warn' : 'badge ok'}>{processingPaymentLabel(r)}</span>{r.procDue > 0 ? <div className="balance-sub">{money(r.procDue)} due</div> : null}</div>
                  <div>{r.calledAt ? formatDisplayDateTime(r.calledAt) : r.readyAt ? `Ready ${formatDisplayDateTime(r.readyAt)}` : '-'}</div>
                  <div className="balance-cell">
                    <div className="balance-main">{r.track === 'meat' ? money(r.totalDue) : 'Included'}</div>
                    {r.track === 'meat' ? (
                      <div className="balance-sub">
                        Proc {money(r.procDue)} | Spec {money(r.specDue)}
                      </div>
                    ) : (
                      <div className="balance-sub">No charge on this track</div>
                    )}
                  </div>
                  <div><PaymentBadge row={r} /></div>
                  <div>{ageSince(r.queueAt || r.calledAt || r.readyAt)}</div>
                  <div>{r.pickedUp ? <span className="badge ok">Done</span> : <span className="badge ready">Ready</span>}</div>
                </div>
              );
            })}
          </div>
        </>
      )}

      <div className="toolbar">
        <div className="toolbar-inner">
          <div className="sel">
            {selected ? (
              <>
                <span className="pill">#{selected.tag}</span>{' '}
                <span className="pill small">{selected.track === 'meat' ? 'Meat' : selected.track === 'cape' ? 'Cape' : 'Webbs'}</span>{' '}
                <span className="muted">{selected.customer || '-'}</span>{' '}
                <span className="muted">| Due {selected.track === 'meat' ? money(selected.totalDue) : 'Included'}</span>
              </>
            ) : (
              <span className="muted">Select a row to take action</span>
            )}
          </div>

          <div className="toolbar-actions">
            <button
              className="btn secondary small"
              disabled={!canUpdate || !selected || !!busy || selected?.track !== 'meat' || selected?.procDue <= 0}
              title={!canUpdate ? 'Only Staff or Admin can record processing payments.' : undefined}
              onClick={async () => {
                if (!selected) return;
                const amount = Number(processingPaymentInput || 0);
                if (!Number.isFinite(amount) || amount <= 0) return;
                setBusy(`paid:${selected.tag}:processing`);
                try {
                  const res = await recordPayment(
                    selected.tag,
                    'processing',
                    Math.min(selected.amountPaidProc + amount, selected.priceProc),
                    processingPaymentMethod,
                    selected.updatedAt,
                  );
                  if (res?.job) {
                    setRows((prev) => prev.map((row) => (row.tag === selected.tag ? mergePaymentUpdate(row, res.job) : row)));
                  }
                  await load();
                } catch (error: any) {
                  setErr(error?.message || 'Payment could not be saved. Reload this queue.');
                } finally {
                  setBusy('');
                }
              }}
            >
              {busy === `paid:${selected?.tag}:processing` ? 'Saving...' : `Record Processing Payment`}
            </button>

            <button
              className="btn secondary small"
              disabled={!canUpdate || !selected || !!busy || selected?.track !== 'meat' || selected?.specDue <= 0}
              title={!canUpdate ? 'Only Staff or Admin can record specialty payments.' : undefined}
              onClick={async () => {
                if (!selected) return;
                const amount = Number(specialtyPaymentInput || 0);
                if (!Number.isFinite(amount) || amount <= 0) return;
                setBusy(`paid:${selected.tag}:specialty`);
                try {
                  const res = await recordPayment(
                    selected.tag,
                    'specialty',
                    Math.min(selected.amountPaidSpec + amount, selected.priceSpec),
                    specialtyPaymentMethod,
                    selected.updatedAt,
                  );
                  if (res?.job) {
                    setRows((prev) => prev.map((row) => (row.tag === selected.tag ? mergePaymentUpdate(row, res.job) : row)));
                  }
                  await load();
                } catch (error: any) {
                  setErr(error?.message || 'Payment could not be saved. Reload this queue.');
                } finally {
                  setBusy('');
                }
              }}
            >
              {busy === `paid:${selected?.tag}:specialty` ? 'Saving...' : `Record Specialty Payment`}
            </button>

            <button
              className="btn small"
              disabled={!canUpdate || !selected || !!busy || !!selected?.pickedUp}
              title={!canUpdate ? 'Only Staff or Admin can mark items picked up.' : undefined}
              onClick={async () => {
                if (!selected) return;
                setBusy(`pu:${selected.tag}:${selected.track}`);
                try {
                  await markPickedUp(selected.tag, selected.track, pickedUpByInput, pickupNotesInput);
                  await load();
                } catch (error: any) {
                  setErr(error?.message || 'Pickup could not be saved. Reload this queue and try again.');
                } finally {
                  setBusy('');
                }
              }}
            >
              {busy === `pu:${selected?.tag}:${selected?.track}` ? 'Saving...' : selected?.pickedUp ? 'Picked Up' : 'Mark Picked Up'}
            </button>
          </div>
        </div>
      </div>

      <style jsx>{`
        .metric-card {
          border: 1px solid rgba(154, 116, 60, 0.18);
          border-radius: 16px;
          padding: 16px;
          background: rgba(14, 13, 12, 0.88);
          color: #f8fafc;
        }
        .metric-label {
          font-size: 12px;
          font-weight: 800;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          color: #b7a98d;
        }
        .metric-value {
          font-size: 28px;
          font-weight: 950;
          margin-top: 8px;
        }
        .metric-sub {
          margin-top: 4px;
          color: #b7a98d;
          font-size: 13px;
          font-weight: 700;
        }
        .pickup-filters input,
        .pickup-filters select {
          width: 100%;
        }
        .readonly-banner {
          background: #eef2ff;
          border-color: #c7d2fe;
          color: #3730a3;
          font-weight: 700;
        }
        .selected-card {
          border: 1px solid #304336;
          border-radius: 18px;
          background: linear-gradient(180deg, rgba(14, 17, 15, 0.96) 0%, rgba(10, 12, 11, 0.98) 100%);
          color: #f8fafc;
          padding: 18px;
          display: grid;
          gap: 16px;
        }
        .selected-top {
          display: flex;
          justify-content: space-between;
          gap: 16px;
          align-items: flex-start;
          flex-wrap: wrap;
        }
        .selected-eyebrow {
          font-size: 12px;
          font-weight: 800;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          color: #b7a98d;
        }
        .selected-title {
          margin-top: 6px;
          font-size: 28px;
          font-weight: 950;
          line-height: 1.05;
        }
        .selected-tag {
          margin-left: 10px;
          font-size: 14px;
          color: #cbd5e1;
          font-weight: 800;
        }
        .selected-meta {
          margin-top: 8px;
          display: flex;
          gap: 12px;
          flex-wrap: wrap;
          color: rgba(248, 250, 252, 0.8);
          font-size: 14px;
        }
        .selected-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
          gap: 12px;
        }
        .fact-wide {
          grid-column: 1 / -1;
        }
        .fact {
          border: 1px solid rgba(154, 116, 60, 0.16);
          border-radius: 14px;
          padding: 14px;
          background: rgba(255, 255, 255, 0.03);
        }
        .fact-label {
          font-size: 12px;
          font-weight: 800;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          color: #b7a98d;
        }
        .fact-value {
          margin-top: 8px;
          font-size: 22px;
          font-weight: 900;
        }
        .fact-sub {
          margin-top: 6px;
          color: #cbd5e1;
          font-size: 13px;
          line-height: 1.4;
        }
        .pickup-edit-grid {
          display: grid;
          grid-template-columns: minmax(220px, 0.7fr) minmax(260px, 1fr);
          gap: 12px;
        }
        .pickup-field {
          display: grid;
          gap: 6px;
        }
        .pickup-label {
          font-size: 12px;
          font-weight: 800;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          color: #b7a98d;
        }
        .pickup-field input,
        .pickup-field textarea,
        .pickup-field select {
          width: 100%;
          border-radius: 12px;
          border: 1px solid rgba(191, 210, 194, 0.35);
          background: rgba(255, 255, 255, 0.05);
          color: #f8fafc;
          padding: 11px 12px;
        }
        .pickup-field textarea {
          resize: vertical;
          min-height: 92px;
        }
        .table-wrap {
          min-width: 0;
          max-width: 100%;
          background: #101715;
          border: 1px solid #1f2c24;
          border-radius: 12px;
          overflow-x: auto;
          color: #e5e7eb;
        }
        .sort-heading { background: transparent; border: 0; color: inherit; font: inherit; text-align: left; cursor: pointer; padding: 0; }
        .sort-heading:focus-visible { outline: 2px solid currentColor; outline-offset: 3px; }
        .thead, .trow { min-width: 1380px; }
        .thead {
          display: grid;
          gap: 8px;
          font-weight: 800;
          padding: 12px 12px;
          border-bottom: 1px solid #1f2c24;
          background: #0c120f;
          font-size: 15px;
        }
        .trow {
          display: grid;
          gap: 8px;
          align-items: center;
          padding: 12px 12px;
          border-bottom: 1px solid #152019;
          background: #101715;
          cursor: pointer;
        }
        .trow.odd { background: #122019; }
        .trow.selected { outline: 2px solid #1f6f3e; outline-offset: -2px; background: #062d25 !important; }
        a { color: #9fe3b4; font-weight: 800; text-decoration: underline; }
        .customer-cell { display: grid; gap: 4px; }
        .customer-name { font-weight: 850; }
        .customer-sub, .balance-sub { color: #9ca3af; font-size: 13px; }
        .balance-main { font-weight: 900; }
        .badge {
          display: inline-block;
          padding: 3px 9px;
          border-radius: 999px;
          background: #1f2937;
          color: #fff;
          font-weight: 800;
          font-size: 12px;
        }
        .badge.ok { background: #235532; }
        .badge.warn { background: #9a3412; }
        .badge.neutral { background: #374151; }
        .badge.ready { background: #1d4ed8; }
        .muted { color: #9ca3af; }
        .empty {
          background: #101715;
          border: 1px solid #1f2c24;
          color: #e5e7eb;
          border-radius: 12px;
          padding: 12px;
        }
        .empty-title {
          font-weight: 900;
          font-size: 18px;
        }
        .empty-copy {
          margin-top: 6px;
          color: #cbd5e1;
          line-height: 1.45;
        }
        .err {
          background: #fff1f2;
          border: 1px solid #fecdd3;
          color: #be123c;
          border-radius: 12px;
          padding: 12px;
          font-weight: 800;
        }
        .btn {
          padding: 8px 12px;
          border: 1px solid #235532;
          border-radius: 10px;
          background: #2f6f3f;
          color: #fff;
          font-weight: 800;
          cursor: pointer;
        }
        .btn.secondary { background: #101715; color: #e5e7eb; border-color: #304336; }
        .btn.small { padding: 6px 10px; font-size: 14px; }
        .btn:disabled { opacity: .6; cursor: not-allowed; }
        .mobile-called-list { display: none; }
        .mobile-called-card {
          width: 100%;
          display: grid;
          gap: 10px;
          text-align: left;
          padding: 14px;
          border: 1px solid #1f2c24;
          border-radius: 16px;
          background: #101715;
          color: #f8fafc;
          appearance: none;
          cursor: pointer;
        }
        .mobile-called-card.selected {
          border-color: #1f6f3e;
          background: #062d25;
          box-shadow: inset 0 0 0 1px rgba(49, 148, 87, 0.22);
        }
        .mobile-called-top {
          display: flex;
          justify-content: space-between;
          gap: 12px;
          align-items: flex-start;
        }
        .mobile-called-name {
          font-size: 18px;
          font-weight: 900;
          line-height: 1.1;
        }
        .mobile-called-sub {
          margin-top: 4px;
          color: #cbd5e1;
          font-size: 13px;
        }
        .mobile-called-meta {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }
        .mobile-called-meta span {
          padding: 6px 10px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.07);
          font-size: 13px;
        }
        .mobile-called-balance {
          display: grid;
          gap: 4px;
        }
        .mobile-called-balance-main {
          font-size: 20px;
          font-weight: 900;
        }
        .mobile-called-balance-sub {
          color: #f3d38a;
          font-size: 13px;
          font-weight: 800;
          line-height: 1.4;
        }
        @media (max-width: 960px) {
          .pickup-filters {
            grid-template-columns: 1fr !important;
          }
          .pickup-edit-grid {
            grid-template-columns: 1fr;
          }
        }
        .toolbar {
          position: sticky;
          bottom: 0;
          z-index: 15;
          margin-top: 10px;
          background: #0b0f12;
          border-top: 1px solid #111827;
          box-shadow: 0 -8px 30px rgba(0,0,0,.25);
        }
        .toolbar-inner {
          max-width: 1190px;
          margin: 0 auto;
          padding: 10px 12px;
          display: flex;
          gap: 10px;
          align-items: center;
          justify-content: space-between;
          color: #e5e7eb;
          flex-wrap: wrap;
        }
        .pill {
          display: inline-block;
          padding: 2px 8px;
          border-radius: 999px;
          background: #111827;
          color: #e5e7eb;
          font-weight: 800;
        }
        .pill.small { padding: 2px 8px; }
        .toolbar-actions {
          display: flex;
          gap: 8px;
          align-items: center;
          flex-wrap: wrap;
        }
        @media (max-width: 820px) {
          .selected-card {
            padding: 14px;
            border-radius: 16px;
          }
          .selected-title { font-size: 22px; }
          .selected-tag {
            display: block;
            margin-left: 0;
            margin-top: 6px;
          }
          .selected-grid {
            grid-template-columns: 1fr;
          }
          .fact {
            padding: 12px;
          }
          .mobile-called-list {
            display: grid;
            gap: 12px;
          }
          .mobile-called-card {
            padding: 12px;
            border-radius: 14px;
          }
          .mobile-called-balance {
            padding: 10px 12px;
            border-radius: 12px;
            background: rgba(255, 255, 255, 0.04);
          }
          .table-wrap {
            display: none;
          }
          .toolbar-inner {
            align-items: stretch;
          }
          .sel {
            width: 100%;
          }
          .toolbar-actions {
            width: 100%;
          }
          .toolbar-actions > * {
            flex: 1 1 100%;
          }
          .btn,
          .btn.secondary,
          .btn.small {
            width: 100%;
            justify-content: center;
          }
        }
      `}</style>
    </main>
  );
}
