// app/scan/page.tsx - scan-only (Supabase via /api/v2/jobs)
'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import ButcherOverlay from '@/app/components/ButcherOverlay';
import { normalizeCutOptionSettings, type CutOptionSettings } from '@/lib/cutOptions';
import { useScanner } from '@/lib/useScanner';
import { printProcessingCrates } from '@/lib/processingCrates';

type AnyRec = Record<string, any>;

export default function ScanPage() {
  const [lastTag, setLastTag] = useState('');
  const [crateWarnings, setCrateWarnings] = useState<string[]>([]);
  const pendingTags = React.useRef(new Set<string>());
  const [status, setStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [manualTag, setManualTag] = useState('');
  const [manualBusy, setManualBusy] = useState(false);
  const [webbsEnabled, setWebbsEnabled] = useState(true);
  const [scanEnabled, setScanEnabled] = useState(true);
  const [capeScanEnabled, setCapeScanEnabled] = useState(true);
  const [cutOptions, setCutOptions] = useState<CutOptionSettings>(normalizeCutOptionSettings({}));

  const [overlayOn, setOverlayOn] = useState(false);
  const [overlayJob, setOverlayJob] = useState<AnyRec | null>(null);
  const scanStateLabel = !scanEnabled ? 'Manual workflow' : lastTag ? `Last tag ${lastTag}` : 'Ready for next scan';

  const requestScanFullscreen = React.useCallback(() => {
    try {
      if (document.fullscreenElement) return;
      void document.documentElement.requestFullscreen?.();
      // @ts-ignore
      if (navigator.wakeLock?.request) {
        // @ts-ignore
        void navigator.wakeLock.request('screen').catch(() => {});
      }
    } catch {}
  }, []);

  React.useEffect(() => {
    const loadSettings = async () => {
      try {
        const res = await fetch('/api/staff/site-settings', { cache: 'no-store' });
        const json = await res.json().catch(() => ({}));
        if (json?.ok) {
          setWebbsEnabled(json?.settings?.features?.webbsEnabled !== false);
          setScanEnabled(json?.settings?.features?.scanEnabled !== false);
          setCapeScanEnabled(json?.settings?.features?.scanEnabled !== false && json?.settings?.features?.capeScanEnabled !== false);
          setCutOptions(normalizeCutOptionSettings(json?.settings?.cutOptions));
        }
      } catch {
        setWebbsEnabled(true);
        setScanEnabled(true);
        setCapeScanEnabled(true);
        setCutOptions(normalizeCutOptionSettings({}));
      }
    };
    void loadSettings();
  }, []);

  const isProcessingLike = (s: any) => String(s ?? '').toLowerCase().includes('processing');
  const isFinishedLike = (s: any) => {
    const v = String(s ?? '').toLowerCase();
    return v.includes('finished') || v.includes('ready');
  };
  const nextScanGuide = capeScanEnabled
    ? [
        'Cape orders: first scan finishes cape work, second starts processing, third finishes processing.',
        'Non-cape orders: first scan starts processing, second finishes processing.',
        'If the scanner misses a tag, type it manually below and submit one scan.',
      ]
    : [
        'All deer use the same scan flow: first scan starts processing, second finishes processing.',
        'Cape status can still be updated manually from Intake or Search when needed.',
        'If the scanner misses a tag, type it manually below and submit one scan.',
      ];

  // ===== Canon headers (kept so overlay can stay dumb) =====
  const HEADERS = [
    'Tag',
    'Confirmation #',
    'Customer',
    'Phone',
    'Email',
    'Address',
    'City',
    'State',
    'Zip',
    'County Killed',
    'Sex',
    'Process Type',
    'Drop-off Date',
    'Status',
    'Caping Status',
    'Webbs Status',
    'Burger Size',
    'Steaks per Package',
    'Beef Fat',
    'Hind Roast Count',
    'Front Roast Count',
    'Backstrap Prep',
    'Notes',
    'Webbs Order',
    'Webbs Order Form Number',
    'Webbs Pounds',
    'Price',
    'Paid',
    'Specialty Products',
    'Specialty Pounds',
    'Original Summer Sausage (lb)',
    'Summer Sausage + Cheese (lb)',
    'Jalapeno Summer Sausage + Cheddar (lb)',
    'Original Snack Stix (lb)',
    'Original Snack Stix + Cheddar (lb)',
    'Jalapeno Snack Stix + Cheddar (lb)',
    'Hind - Steak',
    'Hind - Roast',
    'Hind - Grind',
    'Hind - None',
    'Front - Steak',
    'Front - Roast',
    'Front - Grind',
    'Front - None',
    'Notified Ready At',
    'Public Token',
    'Public Link Sent At',
    'Drop-off Email Sent At',
    'Processing Price',
    'Specialty Price',
    'Paid Processing',
    'Paid Processing At',
    'Paid Specialty',
    'Paid Specialty At',
    'Picked Up - Processing',
    'Picked Up - Processing At',
    'Picked Up - Cape',
    'Picked Up - Cape At',
    'Picked Up - Webbs',
    'Picked Up - Webbs At',
    'Call Attempts',
    'Last Called At',
    'Last Called By',
    'Last Call Outcome',
    'Last Call At',
    'Call Notes',
    'Meat Attempts',
    'Cape Attempts',
    'Webbs Attempts',
    'Requires Tag',
    'Phone Last4',
  ];

  // === Toggle normalization (overlay expects booleans, not "x"/"TRUE"/etc) ===
  const truthy = (v: any) => {
    if (typeof v === 'boolean') return v;
    const s = String(v ?? '').trim().toLowerCase();
    if (!s || ['0', 'false', 'no', 'off', 'none', 'n/a', 'na'].includes(s)) return false;
    if (['true', 'yes', 'y', 'x', '1', '\u2713', '\u2714', 'on'].includes(s)) return true;
    const n = Number(s);
    return Number.isFinite(n) ? n > 0 : !!s;
  };

  function normalizeToggles(o: AnyRec) {
    const keys = [
      'Hind - Steak',
      'Hind - Roast',
      'Hind - Grind',
      'Hind - None',
      'Front - Steak',
      'Front - Roast',
      'Front - Grind',
      'Front - None',
      'Beef Fat',
      'Webbs Order',
      'Specialty Products',
      'Paid',
      'Paid Processing',
      'Paid Specialty',
      'Picked Up - Processing',
      'Picked Up - Cape',
      'Picked Up - Webbs',
      'Requires Tag',
    ];
    for (const k of keys) if (k in o) o[k] = truthy(o[k]);
    return o;
  }

  // ===== Supabase API (Next route) =====
  const JOBS_API = '/api/v2/jobs';
  async function jobsGET(params: Record<string, string>) {
    const url = new URL(JOBS_API, window.location.origin);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const r = await fetch(url.toString(), { method: 'GET', cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.error || `GET ${params.action || ''} failed`);
    return j;
  }

  async function jobsPOST(body: any) {
    const r = await fetch(JOBS_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.error || `POST ${body?.action || ''} failed`);
    return j;
  }

  // ===== Map Supabase Job (camelCase) -> overlay row (sheet-like headers) =====
  function jobToCanon(job: AnyRec, tagFallback: string): AnyRec {
    const j = job || {};
    const out: AnyRec = {
      Tag: j.tag ?? tagFallback,

      'Confirmation #': j.confirmation ?? '',
      Customer: j.customer ?? '',
      Phone: j.phone ?? '',
      Email: j.email ?? '',
      Address: j.address ?? '',
      City: j.city ?? '',
      State: j.state ?? '',
      Zip: j.zip ?? '',

      'County Killed': j.county ?? '',
      Sex: j.sex ?? '',
      'Process Type': j.processType ?? '',
      'Drop-off Date': j.dropoff ?? '',

      Status: j.status ?? '',
      'Caping Status': j.capingStatus ?? '',
      'Webbs Status': j.webbsStatus ?? '',

      'Burger Size': j.burgerSize ?? '',
      'Steaks per Package': j.steaksPerPackage ?? '',
      'Beef Fat': j.beefFat ?? false,
      addOnItems: j.addOnItems ?? [],

      'Hind Roast Count': j.hindRoastCount ?? '',
      'Front Roast Count': j.frontRoastCount ?? '',

      'Backstrap Prep': j.backstrapPrep ?? '',

      Notes: j.notes ?? '',

      'Webbs Order': j.webbsOrder ?? false,
      'Webbs Order Form Number': j.webbsOrderFormNumber ?? '',
      'Webbs Pounds': j.webbsPounds ?? '',
      'Webbs Items': JSON.stringify(j.webbsItems ?? []),

      'Processing Price': j.priceProcessing ?? '',
      'Specialty Price': j.priceSpecialty ?? '',
      Price: j.price ?? '',

      Paid: j.paid ?? false,
      'Paid Processing': j.paidProcessing ?? false,
      'Paid Processing At': j.paidProcessingAt ?? '',
      'Paid Specialty': j.paidSpecialty ?? false,
      'Paid Specialty At': j.paidSpecialtyAt ?? '',

      'Specialty Products': j.specialtyProducts ?? false,
      specialtyItems: j.specialtyItems ?? [],
      'Specialty Pounds': j.specialtyPounds ?? '',
      'Original Summer Sausage (lb)': j.originalSummerSausageLbs ?? '',
      'Summer Sausage + Cheese (lb)': j.summerSausageCheeseLbs ?? '',
      'Jalapeno Summer Sausage + Cheddar (lb)': j.jalapenoSummerSausageCheeseLbs ?? '',
      'Original Snack Stix (lb)': j.originalSnackSticksLbs ?? '',
      'Original Snack Stix + Cheddar (lb)': j.originalSnackSticksCheeseLbs ?? '',
      'Jalapeno Snack Stix + Cheddar (lb)': j.jalapenoSnackSticksCheeseLbs ?? '',

      'Public Token': j.publicToken ?? '',
      'Public Link Sent At': j.publicLinkSentAt ?? '',
      'Drop-off Email Sent At': j.dropoffEmailSentAt ?? '',

      'Picked Up - Processing': j.pickedUpProcessing ?? false,
      'Picked Up - Processing At': j.pickedUpProcessingAt ?? '',
      'Picked Up - Cape': j.pickedUpCape ?? false,
      'Picked Up - Cape At': j.pickedUpCapeAt ?? '',
      'Picked Up - Webbs': j.pickedUpWebbs ?? false,
      'Picked Up - Webbs At': j.pickedUpWebbsAt ?? '',

      'Call Attempts': j.callAttempts ?? 0,
      'Meat Attempts': j.meatAttempts ?? 0,
      'Cape Attempts': j.capeAttempts ?? 0,
      'Webbs Attempts': j.webbsAttempts ?? 0,

      'Last Called At': j.lastCallAt ?? '',
      'Last Called By': j.lastCalledBy ?? '',
      'Last Call Outcome': j.lastCallOutcome ?? '',
      'Last Call At': j.lastCallAt ?? '',
      'Call Notes': j.callNotes ?? '',

      'Requires Tag': j.requiresTag ?? false,
    };

    // Hind/front toggles
    out['Hind - Steak'] = j.hind?.['Hind - Steak'] ?? false;
    out['Hind - Roast'] = j.hind?.['Hind - Roast'] ?? false;
    out['Hind - Grind'] = j.hind?.['Hind - Grind'] ?? false;
    out['Hind - None'] = j.hind?.['Hind - None'] ?? false;

    out['Front - Steak'] = j.front?.['Front - Steak'] ?? false;
    out['Front - Roast'] = j.front?.['Front - Roast'] ?? false;
    out['Front - Grind'] = j.front?.['Front - Grind'] ?? false;
    out['Front - None'] = j.front?.['Front - None'] ?? false;

    // Guarantee all known headers exist (keeps overlay tolerant)
    for (const h of HEADERS) if (!(h in out)) out[h] = '';
    return out;
  }

  async function fetchFullRow(tag: string): Promise<AnyRec> {
    const t = String(tag).trim();
    try {
      const res: any = await jobsGET({ action: 'get', tag: t });
      const job = res?.job;
      if (job) return normalizeToggles(jobToCanon(job, t));
      return { Tag: t };
    } catch {
      return { Tag: t };
    }
  }

  async function handleScan(code: string) {
    if (!scanEnabled) {
      setStatus({ kind: 'err', text: 'Scan workflow is turned off for this processor.' });
      return;
    }
    const tag = String(code || '').trim();
    if (!tag || pendingTags.current.has(tag)) return;
    pendingTags.current.add(tag);
    requestScanFullscreen();
    setLastTag(tag);

    let next = '';
    let progressedJob: AnyRec | null = null;
    let progressedField = '';

    try {
      const res: any = await jobsPOST({ action: 'progress', tag });
      next = String(res?.nextStatus || res?.next || '').trim();
      progressedField = String(res?.progressedField || '').trim();
      progressedJob = res?.job ?? null; // progressJob may return updated job
      printProcessingCrates(tag, res)?.catch(() => {
        setCrateWarnings(previous => previous.includes(tag) ? previous : [...previous, tag]);
      });
    } catch {
      setStatus({ kind: 'err', text: `Tag ${tag}: progress failed.` });
      return;
    } finally {
      pendingTags.current.delete(tag);
    }

    const overlayFromProgress = progressedJob ? normalizeToggles(jobToCanon(progressedJob, tag)) : null;

    if (progressedField === 'caping_status' && String(next).toLowerCase().includes('cape')) {
      setStatus({ kind: 'ok', text: `Tag ${tag}: Cape -> Caped.` });
      setOverlayOn(false);
      setOverlayJob(null);
      return;
    }

    if (isProcessingLike(next)) {
      setStatus({ kind: 'ok', text: `Tag ${tag}: Dropped Off -> Processing.` });
      setOverlayOn(true);

      const job = overlayFromProgress ?? (await fetchFullRow(tag));
      setOverlayJob(job);

      try {
        new BroadcastChannel('butcher').postMessage({ type: 'SHOW', job });
      } catch {}
      return;
    }

    if (isFinishedLike(next)) {
      setStatus({ kind: 'ok', text: `Tag ${tag}: Processing complete.` });
      setOverlayOn(false);
      setOverlayJob(null);
      return;
    }

    // If progress returns something odd, trust the actual job status from DB
    const job = overlayFromProgress ?? (await fetchFullRow(tag));
    const liveStatus = String(job?.['Status'] ?? job?.status ?? '').trim();

    if (isProcessingLike(liveStatus)) {
      setStatus({ kind: 'ok', text: `Tag ${tag}: moved to Processing.` });
      setOverlayOn(true);
      setOverlayJob(job);
      return;
    }

    if (isFinishedLike(liveStatus)) {
      setStatus({ kind: 'ok', text: `Tag ${tag}: Processing complete.` });
      setOverlayOn(false);
      setOverlayJob(null);
      return;
    }

    const liveCapeStatus = String(job?.['Cape Status'] ?? job?.capingStatus ?? job?.caping_status ?? '').trim();
    if (progressedField === 'caping_status' && String(liveCapeStatus).toLowerCase().includes('cape')) {
      setStatus({ kind: 'ok', text: `Tag ${tag}: Cape finished.` });
      setOverlayOn(false);
      setOverlayJob(null);
      return;
    }

    setStatus({ kind: 'err', text: `Tag ${tag}: unexpected transition (${next || 'unknown'}).` });
  }

  const handleManualSubmit = async () => {
    const tag = manualTag.trim();
    if (!tag) return;
    setManualBusy(true);
    try {
      await handleScan(tag);
      setManualTag('');
    } finally {
      setManualBusy(false);
    }
  };

  useScanner((code) => {
    void handleScan(code);
  }, { resetMs: 150 });

  return (
    <main className="app-frame" style={{ maxWidth: 980 }}>
      {crateWarnings.length > 0 && (
        <div role="alert" style={{ position: 'fixed', bottom: 12, right: 12, zIndex: 1100, maxWidth: 'min(480px, 94vw)', padding: 14, borderRadius: 10, background: '#fff0be', color: '#432800', boxShadow: '0 2px 12px #0005' }}>
          <strong>Check crate labels for tag {crateWarnings[0]}.</strong> Processing started, but printing was not confirmed.
          Check the 550 and print queue before reprinting missing labels manually. Do not rescan to print.
          <button type="button" className="btn" style={{ marginLeft: 8 }} onClick={() => setCrateWarnings(previous => previous.slice(1))}>Dismiss</button>
        </div>
      )}
      <section className="app-hero">
        <div className="app-hero-grid">
          <div style={{ display: 'grid', gap: 10 }}>
            <div className="app-kicker">Production Floor</div>
            <h1 className="app-title">Processing Scanner</h1>
            <p className="app-copy">
              Scan the same deer tag to move a deer through cape work and meat processing in the right order. This screen is meant to stay simple while someone is actively cutting.
            </p>
          </div>
          <div className="app-side-note">
            <div style={{ fontWeight: 900, color: '#fff7e8' }}>How scans progress</div>
            {nextScanGuide.map((item) => (
              <div key={item} style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: 10, alignItems: 'start', color: 'rgba(248,250,252,.92)', lineHeight: 1.5 }}>
                <span style={{ width: 10, height: 10, borderRadius: 999, background: '#c88a3d', marginTop: 6 }} />
                <span>{item}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {!scanEnabled ? (
        <section className="app-surface-light" style={{ padding: 16, display: 'grid', gap: 12 }}>
          <div style={{ fontWeight: 900, color: '#0f172a' }}>Manual workflow is active for this processor</div>
          <div style={{ color: '#334155', lineHeight: 1.55 }}>
            This shop is not using scan-based progression right now. Intake and Search are the main places to move deer forward, check balances, and review instructions.
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Link href="/intake" className="btn" style={{ textDecoration: 'none' }}>Open Intake</Link>
            <Link href="/search" className="btn secondary" style={{ textDecoration: 'none' }}>Open Search</Link>
            <Link href="/reports/calls" className="btn secondary" style={{ textDecoration: 'none' }}>Open Call Queue</Link>
          </div>
        </section>
      ) : null}

      <section className="app-surface-light scan-fallback-card" style={{ padding: 16, display: 'grid', gap: 8 }}>
        <div style={{ fontWeight: 900, color: '#0f172a' }}>Backup plan if hardware gives you trouble</div>
        <div style={{ color: '#334155', lineHeight: 1.5 }}>
          No scanner or thermal printer is required to keep working. You can update statuses from Search or Intake, print the intake, and keep the floor moving even if the scan station is having a bad moment.
        </div>
      </section>

      <div
        className="app-surface scan-status-bar"
        style={{
          padding: '14px 16px',
          color: '#e5e7eb',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          backdropFilter: 'blur(6px)',
        }}
      >
        <div style={{ display: 'grid', gap: 4 }}>
          <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: '.06em', textTransform: 'uppercase', opacity: 0.72 }}>Scan Status</div>
          <div style={{ fontSize: 18, fontWeight: 800 }}>{scanEnabled ? 'Scanner ready' : 'Scanner disabled'}</div>
        </div>
        <div className="scan-status-chip">{scanStateLabel}</div>
      </div>

      <div
        className="app-surface-light"
        style={{
          padding: 18,
          display: 'grid',
          gap: 10,
        }}
      >
        <div className="app-section-head">
          <div className="app-section-title">Manual Tag Entry</div>
          <div className="app-section-copy">
            If the scanner misses a tag or you need to retry by hand, enter it here and submit one scan.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <input
            value={manualTag}
            onChange={(e) => setManualTag(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleManualSubmit();
              }
            }}
            placeholder="Enter deer tag"
            aria-label="Enter deer tag"
            disabled={!scanEnabled}
            style={{ flex: '1 1 280px', minWidth: 240 }}
          />
          <button
            type="button"
            className="btn"
            onClick={() => void handleManualSubmit()}
            disabled={!scanEnabled || manualBusy || !manualTag.trim()}
          >
            {manualBusy ? 'Submitting...' : 'Submit Tag'}
          </button>
        </div>
      </div>

      {status && (
        <div
          role="status"
          className={status.kind === 'ok' ? 'app-surface' : 'app-surface-light'}
          style={{
            padding: '12px 14px',
            border: '1px solid',
            borderColor: status.kind === 'ok' ? '#10b981' : '#ef4444',
            background: status.kind === 'ok' ? 'rgba(16,185,129,0.08)' : 'rgba(239,68,68,0.08)',
            color: status.kind === 'ok' ? '#d1fae5' : '#fee2e2',
          }}
        >
          {status.text}
        </div>
      )}

        <ButcherOverlay
          job={overlayJob ?? undefined}
          visible={overlayOn}
        manualTag={manualTag}
        manualBusy={manualBusy}
        webbsEnabled={webbsEnabled}
        cutOptions={cutOptions}
          onManualTagChange={setManualTag}
          onManualSubmit={() => void handleManualSubmit()}
        />

      <style jsx>{`
        .scan-status-bar {
          gap: 12px;
          flex-wrap: wrap;
        }
        .scan-status-chip {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          padding: 8px 12px;
          border-radius: 999px;
          border: 1px solid rgba(200,138,61,.34);
          background: rgba(255,255,255,.06);
          color: #fff7e8;
          font-weight: 800;
          text-align: center;
        }
        .scan-fallback-card {
          border: 1px solid #dbe4ee;
        }
        @media (max-width: 760px) {
          .scan-status-bar {
            display: grid !important;
            justify-content: stretch !important;
          }
          .scan-status-chip {
            width: 100%;
          }
        }
      `}</style>
    </main>
  );
}



