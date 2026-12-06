'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Icon } from '@/components/sode/icons';
import { AdminTopbar, AdminBody, Skeleton } from '@/components/admin/chrome';
import { EXPENSE_CATEGORIES, PAYMENT_METHODS, money, monthlyRunningCost, recurringItems, type Expense, type Recurring } from '@/lib/finance';

// Admin → Finance: record what SODE spends (running costs and one-offs).
// These figures feed the Finance section of the full report (Admin → Reports).

const PERIODS = [
  { k: 'month', l: 'This month' }, { k: '3m', l: 'Last 3 months' },
  { k: 'year', l: 'This year' }, { k: 'all', l: 'All time' },
] as const;
type PeriodKey = typeof PERIODS[number]['k'];

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function rangeFor(k: PeriodKey): { from?: string; to?: string } {
  const now = new Date();
  if (k === 'month') return { from: ymd(new Date(now.getFullYear(), now.getMonth(), 1)) };
  if (k === '3m') return { from: ymd(new Date(now.getFullYear(), now.getMonth() - 2, 1)) };
  if (k === 'year') return { from: ymd(new Date(now.getFullYear(), 0, 1)) };
  return {};
}
const fmtDay = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

const blank = (): Partial<Expense> => ({ spent_on: ymd(new Date()), category: 'Hosting & software', description: '', amount: undefined, currency: 'NGN', paid_to: '', payment_method: 'Bank transfer', recurring: 'none', notes: '' });

export default function FinancePage() {
  const [period, setPeriod] = useState<PeriodKey>('year');
  const [items, setItems] = useState<Expense[] | null>(null);
  const [allRecurring, setAllRecurring] = useState<Expense[]>([]);
  const [missing, setMissing] = useState(false);
  const [editing, setEditing] = useState<Partial<Expense> | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState<Expense | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [catFilter, setCatFilter] = useState<string>('all');

  const say = (m: string) => { setToast(m); setTimeout(() => setToast(t => t === m ? null : t), 3000); };

  const load = useCallback(async () => {
    const { from, to } = rangeFor(period);
    const qs = new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}) });
    const [r, all] = await Promise.all([fetch(`/api/admin/finance?${qs}`), fetch('/api/admin/finance')]);
    const j = await r.json().catch(() => ({})) as { expenses?: Expense[]; missing?: boolean };
    const ja = await all.json().catch(() => ({})) as { expenses?: Expense[] };
    if (!r.ok) { setMissing(!!j.missing); setItems([]); return; }
    setItems(j.expenses ?? []);
    setAllRecurring((ja.expenses ?? []).filter(e => e.recurring !== 'none'));
  }, [period]);
  useEffect(() => { setItems(null); load(); }, [load]);

  const ngn = useMemo(() => (items ?? []).filter(e => e.currency === 'NGN'), [items]);
  const total = ngn.reduce((s, e) => s + e.amount, 0);
  const running = monthlyRunningCost(allRecurring);
  const byCat = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of ngn) m.set(e.category, (m.get(e.category) ?? 0) + e.amount);
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  }, [ngn]);
  const shown = (items ?? []).filter(e => catFilter === 'all' || e.category === catFilter);
  const otherCurrencies = Array.from(new Set((items ?? []).filter(e => e.currency !== 'NGN').map(e => e.currency)));

  const save = async () => {
    if (!editing) return;
    setSaving(true); setError(null);
    const r = await fetch('/api/admin/finance', { method: editing.id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(editing) });
    const j = await r.json().catch(() => ({})) as { error?: string };
    setSaving(false);
    if (!r.ok) { setError(j.error ?? 'Could not save'); return; }
    say(editing.id ? 'Expense updated' : 'Expense added');
    setEditing(null);
    load();
  };

  const remove = async () => {
    if (!confirmDel) return;
    const r = await fetch('/api/admin/finance', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: confirmDel.id }) });
    setConfirmDel(null);
    if (!r.ok) { say('Could not delete'); return; }
    say('Expense deleted');
    load();
  };

  const field = (label: string, el: React.ReactNode, hint?: string) => (
    <label style={{ display: 'block' }}>
      <span style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>{label}</span>
      {el}
      {hint && <span style={{ display: 'block', fontSize: 11, color: 'var(--faint)', marginTop: 4 }}>{hint}</span>}
    </label>
  );

  return (
    <>
      <AdminTopbar title="Finance" subtitle="Running costs and spending"
        actions={<button onClick={() => { setError(null); setEditing(blank()); }} className="btn btn-primary btn-sm"><Icon name="plus" size={16} color="#fff" /> Add expense</button>} />
      <AdminBody>
        <style>{`.fin-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px}.fin-row{display:grid;grid-template-columns:110px minmax(0,1fr) 150px 130px 70px;gap:12px;align-items:center}@media (max-width:760px){.fin-row{grid-template-columns:minmax(0,1fr) auto}.fin-hide-sm{display:none}}`}</style>
        <div style={{ maxWidth: 1000, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
          {missing && (
            <div className="card" style={{ padding: 16, fontSize: 13, color: 'var(--muted)' }}>
              Finance isn’t set up yet — run <code>db/migrations/026_expenses.sql</code> in Supabase.
            </div>
          )}

          <div style={{ display: 'flex', gap: 4, padding: 3, borderRadius: 10, background: 'var(--surface)', border: '1px solid var(--line-2)', width: 'fit-content', flexWrap: 'wrap' }}>
            {PERIODS.map(p => (
              <button key={p.k} onClick={() => setPeriod(p.k)} style={{ padding: '6px 13px', borderRadius: 8, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', background: period === p.k ? 'var(--navy)' : 'transparent', color: period === p.k ? '#fff' : 'var(--ink-2)' }}>{p.l}</button>
            ))}
          </div>

          {items === null ? <Skeleton h={110} /> : (
            <div className="fin-kpis">
              {[
                { l: `Spent · ${PERIODS.find(p => p.k === period)!.l.toLowerCase()}`, v: money(total), s: `${ngn.length} entr${ngn.length === 1 ? 'y' : 'ies'}${otherCurrencies.length ? ` (+ ${otherCurrencies.join(', ')} not included)` : ''}` },
                { l: 'Monthly running cost', v: money(Math.round(running)), s: `${recurringItems(allRecurring).length} recurring item${recurringItems(allRecurring).length === 1 ? '' : 's'} · yearly ones ÷ 12` },
                { l: 'Biggest category', v: byCat[0]?.[0] ?? '—', s: byCat[0] ? money(byCat[0][1]) : 'Nothing recorded yet' },
              ].map(k => (
                <div key={k.l} className="card" style={{ padding: 16 }}>
                  <div style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>{k.l}</div>
                  <div className="tnum" style={{ fontSize: 24, fontWeight: 800, marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{k.v}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--faint)', marginTop: 4 }}>{k.s}</div>
                </div>
              ))}
            </div>
          )}

          {byCat.length > 0 && (
            <div className="card" style={{ padding: 16 }}>
              <div style={{ fontSize: 14, fontWeight: 800, marginBottom: 12 }}>By category</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {byCat.map(([c, v]) => (
                  <button key={c} onClick={() => setCatFilter(catFilter === c ? 'all' : c)} style={{ display: 'grid', gridTemplateColumns: 'minmax(110px, 190px) 1fr 120px', gap: 10, alignItems: 'center', fontSize: 12.5, background: 'none', cursor: 'pointer', textAlign: 'left', padding: 0, opacity: catFilter !== 'all' && catFilter !== c ? 0.45 : 1 }}>
                    <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c}</span>
                    <span style={{ height: 10, borderRadius: 999, background: 'var(--bg)', overflow: 'hidden' }}>
                      <span style={{ display: 'block', height: '100%', width: '100%', transformOrigin: 'left', transform: `scaleX(${total ? v / total : 0})`, background: 'var(--navy)', borderRadius: 999 }} />
                    </span>
                    <span className="tnum" style={{ textAlign: 'right', color: 'var(--ink-2)' }}>{money(v)} · {total ? Math.round((v / total) * 100) : 0}%</span>
                  </button>
                ))}
              </div>
              {catFilter !== 'all' && <button onClick={() => setCatFilter('all')} className="btn btn-ghost btn-sm" style={{ marginTop: 10 }}>Show all categories</button>}
            </div>
          )}

          <div className="card" style={{ overflow: 'hidden' }}>
            <div className="fin-row fin-hide-sm" style={{ padding: '10px 16px', fontSize: 11.5, fontWeight: 800, color: 'var(--muted)', borderBottom: '1px solid var(--line)', textTransform: 'uppercase', letterSpacing: '.04em' }}>
              <span>Date</span><span>What for</span><span>Category</span><span style={{ textAlign: 'right' }}>Amount</span><span />
            </div>
            {items === null ? <div style={{ padding: 16 }}><Skeleton h={60} /></div>
              : shown.length === 0 ? (
                <div style={{ padding: '32px 16px', textAlign: 'center', fontSize: 13.5, color: 'var(--muted)' }}>
                  Nothing recorded for this period. <button onClick={() => { setError(null); setEditing(blank()); }} style={{ color: 'var(--navy)', fontWeight: 700, background: 'none', cursor: 'pointer' }}>Add the first expense</button>
                </div>
              ) : shown.map(e => (
                <div key={e.id} className="fin-row" style={{ padding: '11px 16px', borderBottom: '1px solid var(--line)', fontSize: 13 }}>
                  <span className="fin-hide-sm" style={{ color: 'var(--muted)' }}>{fmtDay(e.spent_on)}</span>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: 'block', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.description}</span>
                    <span style={{ display: 'block', fontSize: 11.5, color: 'var(--muted)' }}>
                      {[fmtDay(e.spent_on), e.paid_to, e.recurring !== 'none' ? (e.recurring === 'monthly' ? 'Monthly' : 'Yearly') : null].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <span className="fin-hide-sm" style={{ color: 'var(--ink-2)' }}>{e.category}</span>
                  <span className="tnum" style={{ textAlign: 'right', fontWeight: 800 }}>{money(e.amount, e.currency)}</span>
                  <span style={{ display: 'flex', gap: 2, justifyContent: 'flex-end' }}>
                    <button onClick={() => { setError(null); setEditing({ ...e }); }} aria-label="Edit expense" style={{ width: 30, height: 30, borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'none', cursor: 'pointer' }}><Icon name="pencil" size={14} color="var(--muted)" /></button>
                    <button onClick={() => setConfirmDel(e)} aria-label="Delete expense" style={{ width: 30, height: 30, borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'none', cursor: 'pointer' }}><Icon name="trash" size={14} color="#dc2626" /></button>
                  </span>
                </div>
              ))}
          </div>
        </div>
      </AdminBody>

      {editing && (
        <div role="dialog" aria-modal="true" aria-label={editing.id ? 'Edit expense' : 'Add expense'} style={{ position: 'fixed', inset: 0, zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div onClick={() => !saving && setEditing(null)} style={{ position: 'absolute', inset: 0, background: 'rgba(17,20,28,.4)' }} />
          <div className="slim-scroll" style={{ position: 'relative', width: 'min(480px, 100%)', maxHeight: '92vh', overflowY: 'auto', background: 'var(--bg)', borderRadius: 18, padding: 22, boxShadow: 'var(--sh-pop)' }}>
            <div style={{ fontSize: 17, fontWeight: 800, marginBottom: 16 }}>{editing.id ? 'Edit expense' : 'Add expense'}</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
              {field('What was it for?', <input autoFocus className="input" value={editing.description ?? ''} onChange={e => setEditing(x => ({ ...x!, description: e.target.value }))} placeholder="e.g. Vercel hosting — December" style={{ width: '100%' }} />)}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                {field('Amount', (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <select className="input" value={editing.currency ?? 'NGN'} onChange={e => setEditing(x => ({ ...x!, currency: e.target.value }))} style={{ width: 78, flex: 'none', padding: '0 8px' }} aria-label="Currency">
                      {['NGN', 'USD', 'GBP', 'EUR'].map(c => <option key={c}>{c}</option>)}
                    </select>
                    <input className="input tnum" type="number" inputMode="decimal" min={0} step="0.01" value={editing.amount ?? ''} onChange={e => setEditing(x => ({ ...x!, amount: e.target.value === '' ? undefined : Number(e.target.value) }))} placeholder="0" style={{ flex: 1, minWidth: 0 }} />
                  </div>
                ))}
                {field('Date', <input className="input" type="date" value={editing.spent_on ?? ''} onChange={e => setEditing(x => ({ ...x!, spent_on: e.target.value }))} style={{ width: '100%' }} />)}
              </div>
              {field('Category', (
                <select className="input" value={editing.category ?? 'Other'} onChange={e => setEditing(x => ({ ...x!, category: e.target.value }))} style={{ width: '100%' }}>
                  {EXPENSE_CATEGORIES.map(c => <option key={c}>{c}</option>)}
                </select>
              ))}
              {field('Does it repeat?', (
                <div style={{ display: 'flex', gap: 6 }}>
                  {([['none', 'One-off'], ['monthly', 'Monthly'], ['yearly', 'Yearly']] as [Recurring, string][]).map(([k, l]) => (
                    <button key={k} type="button" onClick={() => setEditing(x => ({ ...x!, recurring: k }))} style={{ flex: 1, padding: '9px 0', borderRadius: 10, fontSize: 13, fontWeight: 700, cursor: 'pointer', background: editing.recurring === k ? 'var(--navy)' : 'var(--surface)', color: editing.recurring === k ? '#fff' : 'var(--ink)', border: editing.recurring === k ? '1px solid var(--navy)' : '1px solid var(--line-2)' }}>{l}</button>
                  ))}
                </div>
              ), 'Monthly and yearly costs make up the running cost.')}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                {field('Paid to', <input className="input" value={editing.paid_to ?? ''} onChange={e => setEditing(x => ({ ...x!, paid_to: e.target.value }))} placeholder="e.g. DigitalOcean" style={{ width: '100%' }} />)}
                {field('Paid by', (
                  <select className="input" value={editing.payment_method ?? ''} onChange={e => setEditing(x => ({ ...x!, payment_method: e.target.value }))} style={{ width: '100%' }}>
                    {PAYMENT_METHODS.map(m => <option key={m}>{m}</option>)}
                  </select>
                ))}
              </div>
              {field('Notes (optional)', <textarea className="input" value={editing.notes ?? ''} onChange={e => setEditing(x => ({ ...x!, notes: e.target.value }))} rows={2} placeholder="Receipt number, who approved it…" style={{ width: '100%', height: 'auto', padding: '10px 12px', resize: 'vertical' }} />)}
            </div>
            {error && <div style={{ marginTop: 12, fontSize: 12.5, color: '#c0392b', fontWeight: 600 }}>{error}</div>}
            <div style={{ display: 'flex', gap: 10, marginTop: 18 }}>
              <button onClick={() => setEditing(null)} disabled={saving} className="btn btn-ghost" style={{ flex: 1 }}>Cancel</button>
              <button onClick={save} disabled={saving} className="btn btn-primary" style={{ flex: 1 }}>{saving ? 'Saving…' : editing.id ? 'Save changes' : 'Add expense'}</button>
            </div>
          </div>
        </div>
      )}

      {confirmDel && (
        <div role="alertdialog" aria-modal="true" style={{ position: 'fixed', inset: 0, zIndex: 70, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div onClick={() => setConfirmDel(null)} style={{ position: 'absolute', inset: 0, background: 'rgba(17,20,28,.4)' }} />
          <div style={{ position: 'relative', width: 'min(380px, 100%)', background: 'var(--bg)', borderRadius: 18, padding: 22, boxShadow: 'var(--sh-pop)' }}>
            <div style={{ fontSize: 17, fontWeight: 800 }}>Delete this expense?</div>
            <div style={{ fontSize: 13.5, color: 'var(--muted)', marginTop: 8 }}>“{confirmDel.description}” — {money(confirmDel.amount, confirmDel.currency)}. This can’t be undone.</div>
            <div style={{ display: 'flex', gap: 10, marginTop: 18 }}>
              <button onClick={() => setConfirmDel(null)} className="btn btn-ghost" style={{ flex: 1 }}>Cancel</button>
              <button onClick={remove} className="btn btn-primary" style={{ flex: 1, background: '#dc2626', borderColor: '#dc2626' }}>Delete</button>
            </div>
          </div>
        </div>
      )}

      {toast && <div role="status" style={{ position: 'fixed', bottom: 22, left: '50%', transform: 'translateX(-50%)', zIndex: 80, padding: '10px 16px', borderRadius: 12, background: 'var(--ink)', color: '#fff', fontSize: 13, fontWeight: 600 }}>{toast}</div>}
    </>
  );
}
