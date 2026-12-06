'use client';
import { useState } from 'react';
import { Icon } from '@/components/sode/icons';
import { PILLAR_OPTIONS, LIFE_STAGE_OPTIONS, type FormAudience } from '@/lib/forms-audience';

// Who can fill in a form. Shown in a dialog from the form's side panel.

export interface CellOption { id: string; name: string }
export interface MemberOption { id: string; name: string }

const TYPES: { key: FormAudience['type']; label: string; desc: string }[] = [
  { key: 'everyone', label: 'Everyone', desc: 'All members' },
  { key: 'specific', label: 'Selected people', desc: 'Tick the members you want' },
  { key: 'cell', label: 'One cell', desc: 'Members of a cell group' },
  { key: 'pillar', label: 'By pillar', desc: 'Members whose main pillar matches' },
  { key: 'life_stage', label: 'By life stage', desc: 'e.g. students, professionals' },
];

function blank(key: FormAudience['type']): FormAudience {
  switch (key) {
    case 'pillar': return { type: 'pillar', pillars: [] };
    case 'life_stage': return { type: 'life_stage', stages: [] };
    case 'cell': return { type: 'cell', cell_id: '' };
    case 'specific': return { type: 'specific', member_ids: [] };
    default: return { type: 'everyone' };
  }
}

const chip = (on: boolean): React.CSSProperties => ({
  padding: '7px 13px', borderRadius: 999, fontSize: 12.5, fontWeight: 600, cursor: 'pointer',
  background: on ? 'var(--navy)' : 'var(--surface)', color: on ? '#fff' : 'var(--ink)',
  border: on ? '1px solid var(--navy)' : '1px solid var(--line-2)',
});

export function audienceIsComplete(a: FormAudience): boolean {
  switch (a.type) {
    case 'pillar': return a.pillars.length > 0;
    case 'life_stage': return a.stages.length > 0;
    case 'cell': return !!a.cell_id;
    case 'specific': return a.member_ids.length > 0;
    default: return true;
  }
}

export default function AudiencePicker({ value, onSave, onClose, cells, members, saving }: {
  value: FormAudience; onSave: (a: FormAudience) => void; onClose: () => void;
  cells: CellOption[]; members: MemberOption[]; saving?: boolean;
}) {
  const [a, setA] = useState<FormAudience>(value);
  const [search, setSearch] = useState('');
  const q = search.trim().toLowerCase();
  const shown = a.type === 'specific' ? members.filter(m => !q || m.name.toLowerCase().includes(q)) : [];

  return (
    <div role="dialog" aria-modal="true" aria-label="Who can fill in this form" style={{ position: 'fixed', inset: 0, zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(17,20,28,.4)' }} />
      <div style={{ position: 'relative', width: 'min(520px, 100%)', maxHeight: '88vh', display: 'flex', flexDirection: 'column', background: 'var(--bg)', borderRadius: 18, boxShadow: 'var(--sh-pop)' }}>
        <div style={{ padding: '20px 22px 12px', display: 'flex', alignItems: 'center' }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 17, fontWeight: 800 }}>Who can fill this in?</div>
            <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 2 }}>Only these members will see the form.</div>
          </div>
          <button onClick={onClose} aria-label="Close" style={{ display: 'flex', padding: 6, borderRadius: 8, background: 'none', cursor: 'pointer' }}><Icon name="x" size={18} /></button>
        </div>

        <div className="slim-scroll" style={{ padding: '4px 22px 16px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {TYPES.map(t => {
            const sel = a.type === t.key;
            return (
              <div key={t.key}>
                <button onClick={() => { if (!sel) setA(blank(t.key)); }} style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', padding: '11px 13px', borderRadius: 11, textAlign: 'left', cursor: 'pointer', background: sel ? 'var(--navy-tint)' : 'var(--surface)', border: sel ? '1.5px solid var(--navy)' : '1px solid var(--line-2)' }}>
                  <span style={{ width: 18, height: 18, borderRadius: '50%', flex: 'none', border: sel ? '6px solid var(--navy)' : '2px solid var(--line-2)', background: '#fff' }} />
                  <span style={{ flex: 1 }}>
                    <span style={{ display: 'block', fontSize: 13.5, fontWeight: 700 }}>{t.label}</span>
                    <span style={{ display: 'block', fontSize: 11.5, color: 'var(--muted)' }}>{t.desc}</span>
                  </span>
                </button>

                {sel && a.type === 'pillar' && (
                  <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', margin: '9px 0 4px 30px' }}>
                    {PILLAR_OPTIONS.map(p => (
                      <button key={p.key} style={chip(a.pillars.includes(p.key))}
                        onClick={() => setA({ type: 'pillar', pillars: a.pillars.includes(p.key) ? a.pillars.filter(x => x !== p.key) : [...a.pillars, p.key] })}>{p.label}</button>
                    ))}
                  </div>
                )}
                {sel && a.type === 'life_stage' && (
                  <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', margin: '9px 0 4px 30px' }}>
                    {LIFE_STAGE_OPTIONS.map(s => (
                      <button key={s.key} style={chip(a.stages.includes(s.key))}
                        onClick={() => setA({ type: 'life_stage', stages: a.stages.includes(s.key) ? a.stages.filter(x => x !== s.key) : [...a.stages, s.key] })}>{s.label}</button>
                    ))}
                  </div>
                )}
                {sel && a.type === 'cell' && (
                  <select className="input" value={a.cell_id} onChange={e => setA({ type: 'cell', cell_id: e.target.value })} style={{ margin: '9px 0 4px 30px', width: 'calc(100% - 30px)' }}>
                    <option value="">Choose a cell…</option>
                    {cells.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                )}
                {sel && a.type === 'specific' && (
                  <div style={{ margin: '9px 0 4px 30px' }}>
                    <input className="input" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search members…" style={{ width: '100%', height: 38 }} />
                    <div className="slim-scroll" style={{ marginTop: 7, maxHeight: 220, overflowY: 'auto', border: '1px solid var(--line-2)', borderRadius: 10, background: 'var(--surface)' }}>
                      {shown.length === 0 && <div style={{ padding: 12, fontSize: 12.5, color: 'var(--faint)' }}>No members match.</div>}
                      {shown.map(m => {
                        const on = a.member_ids.includes(m.id);
                        return (
                          <label key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderBottom: '1px solid var(--line)', cursor: 'pointer', background: on ? 'var(--navy-tint)' : 'transparent' }}>
                            <input type="checkbox" checked={on} style={{ width: 16, height: 16, accentColor: 'var(--navy)' }}
                              onChange={() => setA({ type: 'specific', member_ids: on ? a.member_ids.filter(x => x !== m.id) : [...a.member_ids, m.id] })} />
                            <span style={{ fontSize: 13, fontWeight: 600 }}>{m.name}</span>
                          </label>
                        );
                      })}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 6 }}><strong style={{ color: 'var(--ink)' }}>{a.member_ids.length}</strong> selected</div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div style={{ display: 'flex', gap: 10, padding: '12px 22px 20px', borderTop: '1px solid var(--line)' }}>
          <button onClick={onClose} className="btn btn-ghost" style={{ flex: 1 }}>Cancel</button>
          <button onClick={() => onSave(a)} disabled={saving || !audienceIsComplete(a)} className="btn btn-primary" style={{ flex: 1 }}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}
