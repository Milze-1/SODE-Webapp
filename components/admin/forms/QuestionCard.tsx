'use client';
import { useState } from 'react';
import { Icon } from '@/components/sode/icons';
import { Toggle } from '@/components/sode/ui';
import { PILLAR_OPTIONS } from '@/lib/forms-audience';
import { FIELD_TYPES, FIELD_TYPE_INFO, type FieldType, type FormField } from '@/lib/form-fields';

// One question in the form builder. Collapsed: a tidy summary. Open: edit it in place.

const iconBtn: React.CSSProperties = {
  width: 30, height: 30, borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center',
  background: 'none', border: '1px solid transparent', cursor: 'pointer', color: 'var(--muted)',
};
const smallLabel: React.CSSProperties = { fontSize: 12, fontWeight: 700, color: 'var(--ink-2)', marginBottom: 6, display: 'block' };

export default function QuestionCard({
  field, index, total, open, onOpen, onClose, onChange, onMove, onDuplicate, onDelete,
}: {
  field: FormField; index: number; total: number; open: boolean;
  onOpen: () => void; onClose: () => void;
  onChange: (u: Partial<FormField>) => void;
  onMove: (dir: -1 | 1) => void; onDuplicate: () => void; onDelete: () => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  // After "Add option" (or Enter), put the cursor in the new option
  const [focusNewOption, setFocusNewOption] = useState(false);
  const addOption = () => { onChange({ options: [...(field.options ?? []), ''] }); setFocusNewOption(true); };
  const info = FIELD_TYPE_INFO[field.type];
  const choice = field.type === 'single_select' || field.type === 'multi_select';

  const changeType = (t: FieldType) => {
    const u: Partial<FormField> = { type: t };
    if ((t === 'single_select' || t === 'multi_select') && !field.options?.length) u.options = ['Option 1', 'Option 2'];
    if (t === 'rating' && !field.low_label) { u.low_label = 'Poor'; u.high_label = 'Excellent'; }
    onChange(u);
  };

  const actions = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 2 }} onClick={e => e.stopPropagation()}>
      <button style={{ ...iconBtn, opacity: index === 0 ? 0.3 : 1 }} disabled={index === 0} onClick={() => onMove(-1)} title="Move up" aria-label="Move question up"><Icon name="arrowup" size={15} /></button>
      <button style={{ ...iconBtn, opacity: index === total - 1 ? 0.3 : 1 }} disabled={index === total - 1} onClick={() => onMove(1)} title="Move down" aria-label="Move question down"><Icon name="arrowdown" size={15} /></button>
      <button style={iconBtn} onClick={onDuplicate} title="Duplicate" aria-label="Duplicate question"><Icon name="copy" size={15} /></button>
      <button style={iconBtn} onClick={() => setConfirmDelete(true)} title="Delete" aria-label="Delete question"><Icon name="trash" size={15} color="#dc2626" /></button>
    </div>
  );

  const header = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      <span style={{ width: 26, height: 26, borderRadius: 8, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', background: open ? 'var(--navy)' : 'var(--navy-tint)', color: open ? '#fff' : 'var(--navy)', fontSize: 12, fontWeight: 800 }}>{index + 1}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        {!open && (
          <div style={{ fontSize: 14, fontWeight: 700, color: field.label ? 'var(--ink)' : 'var(--faint)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {field.label || 'Untitled question'}
          </div>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: open ? 0 : 2, fontSize: 11.5, color: 'var(--muted)' }}>
          <Icon name={info.icon} size={12} /> {info.label}
          {field.required && <span style={{ padding: '0 6px', borderRadius: 999, background: '#fef2f2', color: '#b91c1c', fontWeight: 700, fontSize: 10.5 }}>Required</span>}
        </div>
      </div>
      {actions}
    </div>
  );

  return (
    <div
      onClick={open ? undefined : onOpen}
      style={{
        background: 'var(--surface)', borderRadius: 14, padding: open ? '14px 16px 16px' : '12px 14px',
        border: open ? '1.5px solid var(--navy)' : '1px solid var(--line-2)',
        boxShadow: open ? 'var(--sh-sm)' : 'none', cursor: open ? 'default' : 'pointer',
        transition: 'border-color .12s, box-shadow .12s',
      }}
    >
      {header}

      {confirmDelete && (
        <div onClick={e => e.stopPropagation()} style={{ marginTop: 10, padding: '9px 12px', borderRadius: 10, background: '#fef2f2', display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
          <span style={{ flex: 1, color: '#991b1b', fontWeight: 600 }}>Delete this question?</span>
          <button onClick={() => setConfirmDelete(false)} className="btn btn-ghost btn-sm" style={{ height: 28 }}>Keep</button>
          <button onClick={() => { setConfirmDelete(false); onDelete(); }} className="btn btn-sm" style={{ height: 28, background: '#dc2626', color: '#fff' }}>Delete</button>
        </div>
      )}

      {open && (
        <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <input
              autoFocus={!field.label}
              className="input"
              value={field.label}
              onChange={e => onChange({ label: e.target.value })}
              placeholder="Type your question…"
              style={{ width: '100%', fontSize: 15, fontWeight: 600, height: 46 }}
            />
            <input
              className="input"
              value={field.hint ?? ''}
              onChange={e => onChange({ hint: e.target.value })}
              placeholder="Add a short note under the question (optional)"
              style={{ width: '100%', marginTop: 8, height: 38, fontSize: 13 }}
            />
          </div>

          <div>
            <span style={smallLabel}>Answer type</span>
            <select className="input" value={field.type} onChange={e => changeType(e.target.value as FieldType)} style={{ width: '100%', maxWidth: 280, height: 40 }}>
              {FIELD_TYPES.map(t => <option key={t.type} value={t.type}>{t.label} — {t.desc}</option>)}
            </select>
          </div>

          {choice && (
            <div>
              <span style={smallLabel}>Options</span>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                {(field.options ?? []).map((opt, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ width: 16, height: 16, flex: 'none', borderRadius: field.type === 'single_select' ? '50%' : 4, border: '2px solid var(--line-2)' }} />
                    <input
                      className="input"
                      value={opt}
                      onChange={e => { const next = [...(field.options ?? [])]; next[i] = e.target.value; onChange({ options: next }); }}
                      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addOption(); } }}
                      autoFocus={focusNewOption && i === (field.options ?? []).length - 1}
                      onFocus={() => setFocusNewOption(false)}
                      placeholder={`Option ${i + 1}`}
                      style={{ flex: 1, height: 38 }}
                    />
                    <button style={iconBtn} disabled={(field.options ?? []).length <= 1} onClick={() => onChange({ options: (field.options ?? []).filter((_, j) => j !== i) })} aria-label="Remove option"><Icon name="x" size={15} /></button>
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginTop: 9, flexWrap: 'wrap' }}>
                <button onClick={addOption} style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--navy)', background: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Icon name="plus" size={14} /> Add option
                </button>
                <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, color: 'var(--ink-2)', cursor: 'pointer' }}>
                  <input type="checkbox" checked={field.allow_other === true} onChange={e => onChange({ allow_other: e.target.checked })} style={{ accentColor: 'var(--navy)' }} />
                  Add “Other” with a text box
                </label>
              </div>
            </div>
          )}

          {(field.type === 'rating' || field.type === 'nps') && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <span style={smallLabel}>Lowest means</span>
                <input className="input" value={field.low_label ?? ''} onChange={e => onChange({ low_label: e.target.value })} placeholder="Poor" style={{ width: '100%', height: 38 }} />
              </div>
              <div>
                <span style={smallLabel}>Highest means</span>
                <input className="input" value={field.high_label ?? ''} onChange={e => onChange({ high_label: e.target.value })} placeholder="Excellent" style={{ width: '100%', height: 38 }} />
              </div>
            </div>
          )}

          {field.type === 'number' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <span style={smallLabel}>Smallest allowed</span>
                <input className="input" type="number" value={field.min ?? ''} onChange={e => onChange({ min: e.target.value === '' ? undefined : Number(e.target.value) })} style={{ width: '100%', height: 38 }} />
              </div>
              <div>
                <span style={smallLabel}>Largest allowed</span>
                <input className="input" type="number" value={field.max ?? ''} onChange={e => onChange({ max: e.target.value === '' ? undefined : Number(e.target.value) })} style={{ width: '100%', height: 38 }} />
              </div>
            </div>
          )}

          {field.type === 'pillar_picker' && (
            <div>
              <span style={smallLabel}>Pillars to show</span>
              <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                {PILLAR_OPTIONS.map(p => {
                  const on = (field.pillars ?? []).includes(p.key);
                  return (
                    <label key={p.key} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}>
                      <input type="checkbox" checked={on} style={{ accentColor: 'var(--navy)' }}
                        onChange={() => onChange({ pillars: on ? (field.pillars ?? []).filter(x => x !== p.key) : [...(field.pillars ?? []), p.key] })} />
                      {p.label}
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {field.type === 'member_picker' && (
            <div>
              <span style={smallLabel}>Search among</span>
              <select className="input" value={field.scope ?? 'all'} onChange={e => onChange({ scope: e.target.value })} style={{ width: '100%', maxWidth: 240, height: 38 }}>
                <option value="all">All members</option>
                <option value="pillar">Same pillar as them</option>
              </select>
            </div>
          )}

          {field.type === 'file_upload' && (
            <div>
              <span style={smallLabel}>Largest file</span>
              <select className="input" value={field.max_size ?? '5MB'} onChange={e => onChange({ max_size: e.target.value })} style={{ width: '100%', maxWidth: 160, height: 38 }}>
                {['1MB', '5MB', '10MB'].map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingTop: 12, borderTop: '1px solid var(--line)' }}>
            <Toggle on={field.required} onChange={v => onChange({ required: v })} />
            <span style={{ fontSize: 13, fontWeight: 600 }}>{field.required ? 'Required' : 'Optional'}</span>
            <span style={{ fontSize: 11.5, color: 'var(--faint)' }}>{field.required ? 'Members must answer' : 'Members can skip it'}</span>
            <div style={{ flex: 1 }} />
            <button onClick={onClose} className="btn btn-ghost btn-sm">Done</button>
          </div>
        </div>
      )}
    </div>
  );
}
