'use client';
import { useMemo, useState } from 'react';
import { Icon } from '@/components/sode/icons';

// Admin → Reports: one click for the whole system — members, meetings, goals,
// devotion, forms, messages, points, finance… — for any time frame, as a
// Word document or a PDF (built by /api/admin/reports/full).

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fmt = (s: string) => new Date(s + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

type Preset = { k: string; l: string; range: () => [Date, Date] };
const today = () => new Date();
const PRESETS: Preset[] = [
  { k: 'this_month', l: 'This month', range: () => { const t = today(); return [new Date(t.getFullYear(), t.getMonth(), 1), t]; } },
  { k: 'last_month', l: 'Last month', range: () => { const t = today(); return [new Date(t.getFullYear(), t.getMonth() - 1, 1), new Date(t.getFullYear(), t.getMonth(), 0)]; } },
  { k: '3m', l: 'Last 3 months', range: () => { const t = today(); return [new Date(t.getFullYear(), t.getMonth() - 3, t.getDate() + 1), t]; } },
  { k: '6m', l: 'Last 6 months', range: () => { const t = today(); return [new Date(t.getFullYear(), t.getMonth() - 6, t.getDate() + 1), t]; } },
  { k: 'this_year', l: 'This year', range: () => { const t = today(); return [new Date(t.getFullYear(), 0, 1), t]; } },
  { k: '12m', l: 'Last 12 months', range: () => { const t = today(); return [new Date(t.getFullYear() - 1, t.getMonth(), t.getDate() + 1), t]; } },
  { k: '2y', l: 'Last 2 years', range: () => { const t = today(); return [new Date(t.getFullYear() - 2, t.getMonth(), t.getDate() + 1), t]; } },
  { k: 'all', l: 'All time', range: () => [new Date(2024, 0, 1), today()] },
];

const SECTIONS = ['Members & growth', 'Meetings & attendance', 'Goals & milestones', 'Wins', 'Devotion', 'Learning', 'Mentorship', 'Cells', 'Forms & feedback', 'Communication', 'Points (top 3)', 'Advocacy & invites', 'Finance'];

export default function FullReportCard() {
  const [preset, setPreset] = useState('this_month');
  const [custom, setCustom] = useState<{ from: string; to: string }>(() => { const [a, b] = PRESETS[0].range(); return { from: ymd(a), to: ymd(b) }; });
  const [format, setFormat] = useState<'pdf' | 'docx'>('pdf');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { from, to, label } = useMemo(() => {
    if (preset === 'custom') return { ...custom, label: `${fmt(custom.from)} – ${fmt(custom.to)}` };
    const p = PRESETS.find(x => x.k === preset)!;
    const [a, b] = p.range();
    return { from: ymd(a), to: ymd(b), label: p.l === 'This month' || p.l === 'Last month' ? a.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : p.l };
  }, [preset, custom]);

  const invalid = !from || !to || from > to;

  const download = async () => {
    if (invalid) return;
    setBusy(true); setError(null);
    try {
      const res = await fetch(`/api/admin/reports/full?${new URLSearchParams({ from, to, format, label })}`);
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error || 'Could not build the report.'); }
      const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? `SODE-Full-Report.${format}`;
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a'); a.href = url; a.download = name; a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const chip = (on: boolean): React.CSSProperties => ({
    padding: '7px 12px', borderRadius: 999, fontSize: 12.5, fontWeight: 700, cursor: 'pointer',
    background: on ? 'var(--navy)' : 'var(--surface)', color: on ? '#fff' : 'var(--ink-2)', border: on ? '1px solid var(--navy)' : '1px solid var(--line-2)',
  });

  return (
    <div className="card" style={{ padding: 20, borderTop: '5px solid var(--navy)' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14, flexWrap: 'wrap' }}>
        <div style={{ width: 46, height: 46, borderRadius: 13, background: 'var(--navy)', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
          <Icon name="list" size={22} color="#fff" />
        </div>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div style={{ fontSize: 17, fontWeight: 800 }}>Full report</div>
          <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 2, lineHeight: 1.5 }}>
            Everything in one document: {SECTIONS.join(' · ')}.
          </div>
        </div>
      </div>

      <div style={{ fontSize: 13, fontWeight: 700, margin: '18px 0 8px' }}>Time frame</div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {PRESETS.map(p => <button key={p.k} onClick={() => setPreset(p.k)} style={chip(preset === p.k)}>{p.l}</button>)}
        <button onClick={() => { if (preset !== 'custom') setCustom({ from, to }); setPreset('custom'); }} style={chip(preset === 'custom')}>Custom dates…</button>
      </div>
      {preset === 'custom' && (
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 10, flexWrap: 'wrap' }}>
          <label style={{ fontSize: 12.5, fontWeight: 600 }}>From <input type="date" className="input" value={custom.from} max={custom.to || undefined} onChange={e => setCustom(c => ({ ...c, from: e.target.value }))} style={{ height: 38, marginLeft: 6 }} /></label>
          <label style={{ fontSize: 12.5, fontWeight: 600 }}>To <input type="date" className="input" value={custom.to} min={custom.from || undefined} max={ymd(today())} onChange={e => setCustom(c => ({ ...c, to: e.target.value }))} style={{ height: 38, marginLeft: 6 }} /></label>
        </div>
      )}
      <div style={{ fontSize: 12.5, color: invalid ? '#c0392b' : 'var(--muted)', marginTop: 8 }}>
        {invalid ? 'The start date must be on or before the end date.' : <>Covers <strong style={{ color: 'var(--ink)' }}>{fmt(from)} – {fmt(to)}</strong></>}
      </div>

      <div style={{ fontSize: 13, fontWeight: 700, margin: '16px 0 8px' }}>Format</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {([['pdf', 'PDF', 'Best for sharing and printing'], ['docx', 'Word', 'Edit or add notes before sharing']] as const).map(([k, l, d]) => (
          <button key={k} onClick={() => setFormat(k)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderRadius: 12, cursor: 'pointer', textAlign: 'left', minWidth: 190, flex: '1 1 190px', maxWidth: 280, background: format === k ? 'var(--navy-tint)' : 'var(--surface)', border: format === k ? '1.5px solid var(--navy)' : '1px solid var(--line-2)' }}>
            <span style={{ width: 18, height: 18, borderRadius: '50%', flex: 'none', border: format === k ? '6px solid var(--navy)' : '2px solid var(--line-2)', background: '#fff' }} />
            <span><span style={{ display: 'block', fontSize: 13.5, fontWeight: 800 }}>{l}</span><span style={{ display: 'block', fontSize: 11.5, color: 'var(--muted)' }}>{d}</span></span>
          </button>
        ))}
      </div>

      <button onClick={download} disabled={busy || invalid} className="btn btn-primary btn-lg" style={{ marginTop: 18, width: '100%', maxWidth: 420 }}>
        <Icon name="download" size={18} color="#fff" /> {busy ? 'Building your report… (up to a minute)' : `Download full report (${format === 'pdf' ? 'PDF' : 'Word'})`}
      </button>
      {error && <div role="alert" style={{ marginTop: 10, fontSize: 13, color: '#c0392b', fontWeight: 600 }}>{error}</div>}
    </div>
  );
}
