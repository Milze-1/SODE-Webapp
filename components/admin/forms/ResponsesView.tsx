'use client';
import { useState } from 'react';
import { Icon } from '@/components/sode/icons';
import { Avatar } from '@/components/sode/ui';
import { answerText, FIELD_TYPE_INFO, type FormField } from '@/lib/form-fields';

// Responses for one form: a quick summary per question, then each person's answers.

export interface ResponseRow {
  id: string; member_id: string; submitted_at: string;
  data: Record<string, unknown>; members: { name: string } | { name: string }[] | null;
}

const memberName = (r: ResponseRow) => (Array.isArray(r.members) ? r.members[0]?.name : r.members?.name) ?? 'Member';
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function Bar({ label, count, total }: { label: string; count: number; total: number }) {
  const pct = total ? Math.round((count / total) * 100) : 0;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(90px, 180px) 1fr 64px', alignItems: 'center', gap: 10, fontSize: 12.5 }}>
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }} title={label}>{label}</span>
      <span style={{ height: 10, borderRadius: 999, background: 'var(--bg)', overflow: 'hidden' }}>
        <span style={{ display: 'block', height: '100%', width: '100%', borderRadius: 999, background: 'var(--navy)', transformOrigin: 'left', transform: `scaleX(${pct / 100})`, transition: 'transform .3s' }} />
      </span>
      <span className="tnum" style={{ color: 'var(--muted)', textAlign: 'right' }}>{count} · {pct}%</span>
    </div>
  );
}

function Summary({ field, responses }: { field: FormField; responses: ResponseRow[] }) {
  const vals = responses.map(r => r.data?.[field.id]).filter(v => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length));
  const n = vals.length;
  if (!n) return <div style={{ fontSize: 12.5, color: 'var(--faint)' }}>No answers yet.</div>;

  if (field.type === 'rating' || field.type === 'nps') {
    const nums = vals.filter((v): v is number => typeof v === 'number');
    const max = field.type === 'rating' ? 5 : 10, min = field.type === 'rating' ? 1 : 0;
    const avg = nums.reduce((s, x) => s + x, 0) / (nums.length || 1);
    return (
      <div style={{ display: 'flex', gap: 22, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ textAlign: 'center', minWidth: 90 }}>
          <div className="tnum" style={{ fontSize: 30, fontWeight: 800, lineHeight: 1 }}>{avg.toFixed(1)}</div>
          <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 4 }}>average of {max}{field.type === 'rating' && <><br />{'★'.repeat(Math.round(avg))}</>}</div>
        </div>
        <div style={{ flex: 1, minWidth: 220, display: 'flex', flexDirection: 'column', gap: 5 }}>
          {Array.from({ length: max - min + 1 }, (_, i) => max - i).map(k => (
            <Bar key={k} label={field.type === 'rating' ? `${'★'.repeat(k)}` : String(k)} count={nums.filter(x => x === k).length} total={nums.length} />
          ))}
        </div>
      </div>
    );
  }

  if (field.type === 'yes_no' || field.type === 'single_select' || field.type === 'multi_select' || field.type === 'pillar_picker') {
    const counts = new Map<string, number>();
    for (const v of vals) for (const one of (Array.isArray(v) ? v : [v])) {
      const k = field.type === 'yes_no' ? (one === true ? 'Yes' : one === false ? 'No' : String(one)) : String(one);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    const order = field.type === 'yes_no' ? ['Yes', 'No'] : (field.options ?? []);
    const keys = [...order.filter(o => counts.has(o)), ...Array.from(counts.keys()).filter(k => !order.includes(k))];
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {keys.map(k => <Bar key={k} label={k} count={counts.get(k) ?? 0} total={n} />)}
        {field.type === 'multi_select' && <div style={{ fontSize: 11, color: 'var(--faint)' }}>People could pick more than one.</div>}
      </div>
    );
  }

  if (field.type === 'number') {
    const nums = vals.map(Number).filter(x => !Number.isNaN(x));
    const sum = nums.reduce((s, x) => s + x, 0);
    return <div style={{ fontSize: 13 }}><strong className="tnum">{sum}</strong> in total · average <strong className="tnum">{(sum / (nums.length || 1)).toFixed(1)}</strong></div>;
  }

  // Text and others: the latest few answers
  const latest = responses.filter(r => r.data?.[field.id] !== undefined && r.data?.[field.id] !== '').slice(0, 5);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {latest.map(r => (
        <div key={r.id} style={{ padding: '8px 11px', borderRadius: 10, background: 'var(--bg)', fontSize: 13, lineHeight: 1.45 }}>
          “{answerText(field, r.data[field.id], r.data)}” <span style={{ color: 'var(--faint)', fontSize: 11.5 }}>— {memberName(r)}</span>
        </div>
      ))}
      {n > latest.length && <div style={{ fontSize: 11.5, color: 'var(--faint)' }}>+ {n - latest.length} more below</div>}
    </div>
  );
}

export default function ResponsesView({ title, fields, responses, target }: {
  title: string; fields: FormField[]; responses: ResponseRow[]; target: number;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [mode, setMode] = useState<'summary' | 'people'>('summary');

  const exportCsv = () => {
    const header = ['Member', 'Submitted', ...fields.map(f => f.label || 'Question')];
    const rows = [header, ...responses.map(r => [memberName(r), new Date(r.submitted_at).toISOString(), ...fields.map(f => answerText(f, r.data?.[f.id], r.data))])];
    const csv = rows.map(row => row.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = `${title} - responses.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const pct = target ? Math.round((responses.length / target) * 100) : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="card" style={{ padding: 16, display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' }}>
        <div>
          <div className="tnum" style={{ fontSize: 26, fontWeight: 800, lineHeight: 1 }}>{responses.length}<span style={{ fontSize: 14, color: 'var(--muted)', fontWeight: 600 }}> / {target}</span></div>
          <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>people have responded</div>
        </div>
        <div style={{ flex: 1, minWidth: 160, height: 10, borderRadius: 999, background: 'var(--bg)', overflow: 'hidden' }}>
          <div style={{ width: `${Math.min(100, pct)}%`, height: '100%', background: 'var(--navy)', borderRadius: 999 }} />
        </div>
        <div style={{ display: 'flex', gap: 6, padding: 3, borderRadius: 10, background: 'var(--bg)' }}>
          {(['summary', 'people'] as const).map(m => (
            <button key={m} onClick={() => setMode(m)} style={{ padding: '6px 12px', borderRadius: 8, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', background: mode === m ? 'var(--surface)' : 'transparent', boxShadow: mode === m ? 'var(--sh-sm)' : 'none', color: mode === m ? 'var(--ink)' : 'var(--muted)' }}>
              {m === 'summary' ? 'Summary' : 'Individual'}
            </button>
          ))}
        </div>
        <button onClick={exportCsv} disabled={!responses.length} className="btn btn-ghost btn-sm"><Icon name="download" size={15} /> Download CSV</button>
      </div>

      {!responses.length ? (
        <div className="card" style={{ padding: 28, textAlign: 'center', color: 'var(--muted)', fontSize: 13.5 }}>
          No responses yet. They’ll appear here as people fill in the form.
        </div>
      ) : mode === 'summary' ? (
        fields.map((f, i) => (
          <div key={f.id} className="card" style={{ padding: 16 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 12 }}>
              <span style={{ fontSize: 12, fontWeight: 800, color: 'var(--navy)' }}>{i + 1}.</span>
              <span style={{ fontSize: 14, fontWeight: 700, flex: 1 }}>{f.label || 'Untitled question'}</span>
              <span style={{ fontSize: 11.5, color: 'var(--muted)', display: 'inline-flex', alignItems: 'center', gap: 4 }}><Icon name={FIELD_TYPE_INFO[f.type].icon} size={12} /> {FIELD_TYPE_INFO[f.type].label}</span>
            </div>
            <Summary field={f} responses={responses} />
          </div>
        ))
      ) : (
        <div className="card" style={{ overflow: 'hidden' }}>
          {responses.map(r => {
            const open = openId === r.id;
            const name = memberName(r);
            return (
              <div key={r.id} style={{ borderBottom: '1px solid var(--line)' }}>
                <button onClick={() => setOpenId(open ? null : r.id)} style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '11px 16px', background: open ? 'var(--bg)' : 'transparent', cursor: 'pointer', textAlign: 'left' }}>
                  <Avatar name={name} size={28} tone="grey" />
                  <span style={{ flex: 1, fontSize: 13.5, fontWeight: 700 }}>{name}</span>
                  <span style={{ fontSize: 12, color: 'var(--muted)' }}>{when(r.submitted_at)}</span>
                  <Icon name="chevrondown" size={15} color="var(--muted)" style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }} />
                </button>
                {open && (
                  <div style={{ padding: '4px 16px 14px 54px', display: 'flex', flexDirection: 'column', gap: 9, background: 'var(--bg)' }}>
                    {fields.map(f => (
                      <div key={f.id}>
                        <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--muted)' }}>{f.label || 'Question'}</div>
                        <div style={{ fontSize: 13.5, marginTop: 2, whiteSpace: 'pre-wrap' }}>{answerText(f, r.data?.[f.id], r.data) || <span style={{ color: 'var(--faint)' }}>— skipped</span>}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
