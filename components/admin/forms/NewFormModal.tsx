'use client';
import { useState } from 'react';
import { Icon } from '@/components/sode/icons';
import { FORM_TEMPLATES, type FormTemplate } from '@/lib/form-templates';
import { FIELD_TYPE_INFO } from '@/lib/form-fields';

// "New form": start blank or from a short ready-made template.

function TemplateCard({ t, sel, onClick, disabled }: { t: FormTemplate; sel: boolean; onClick: () => void; disabled: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled}
      style={{ textAlign: 'left', padding: 16, borderRadius: 14, cursor: 'pointer', minHeight: 118, display: 'flex', flexDirection: 'column', background: sel ? 'var(--navy-tint)' : 'var(--surface)', border: sel ? '1.5px solid var(--navy)' : '1px solid var(--line-2)' }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ width: 34, height: 34, borderRadius: 10, background: t.custom ? '#fff7e0' : 'var(--navy-tint)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name={t.icon} size={17} color={t.custom ? '#b7791f' : 'var(--navy)'} /></span>
        <span style={{ marginLeft: 'auto', fontSize: 11, fontWeight: 700, color: 'var(--muted)' }}>{t.questions.length} question{t.questions.length === 1 ? '' : 's'}</span>
      </span>
      <span style={{ fontSize: 14, fontWeight: 800, marginTop: 10 }}>{t.title}</span>
      <span style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2, lineHeight: 1.4, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{t.blurb}</span>
    </button>
  );
}

export default function NewFormModal({ onPick, onClose, creating, saved = [], onDeleteTemplate }: {
  onPick: (templateKey: string | null) => void; onClose: () => void; creating: string | null;
  saved?: FormTemplate[]; onDeleteTemplate?: (t: FormTemplate) => void;
}) {
  const [peek, setPeek] = useState<FormTemplate | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const sectionLabel: React.CSSProperties = { fontSize: 11.5, fontWeight: 800, letterSpacing: '.04em', textTransform: 'uppercase', color: 'var(--muted)', margin: '4px 2px 8px' };

  return (
    <div role="dialog" aria-modal="true" aria-label="New form" style={{ position: 'fixed', inset: 0, zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(17,20,28,.4)' }} />
      <div style={{ position: 'relative', width: 'min(820px, 100%)', maxHeight: '90vh', display: 'flex', flexDirection: 'column', background: 'var(--bg)', borderRadius: 18, boxShadow: 'var(--sh-pop)' }}>
        <div style={{ padding: '20px 22px 14px', display: 'flex', alignItems: 'center' }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 18, fontWeight: 800 }}>New form</div>
            <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 2 }}>Start from a short template — you can change anything after.</div>
          </div>
          <button onClick={onClose} aria-label="Close" style={{ display: 'flex', padding: 6, borderRadius: 8, background: 'none', cursor: 'pointer' }}><Icon name="x" size={18} /></button>
        </div>

        <div className="slim-scroll" style={{ padding: '0 22px 22px', overflowY: 'auto' }}>
          {saved.length > 0 && (
            <>
              <div style={sectionLabel}>Your templates</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 10, marginBottom: 16 }}>
                {saved.map(t => (
                  <TemplateCard key={t.key} t={t} sel={peek?.key === t.key} disabled={!!creating}
                    onClick={() => { setConfirmRemove(false); setPeek(peek?.key === t.key ? null : t); }} />
                ))}
              </div>
              <div style={sectionLabel}>Ready-made</div>
            </>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 10 }}>
            <button onClick={() => onPick(null)} disabled={!!creating}
              style={{ textAlign: 'left', padding: 16, borderRadius: 14, border: '1.5px dashed var(--line-2)', background: 'var(--surface)', cursor: 'pointer', minHeight: 118, display: 'flex', flexDirection: 'column' }}>
              <span style={{ width: 34, height: 34, borderRadius: 10, background: 'var(--bg)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="plus" size={18} /></span>
              <span style={{ fontSize: 14, fontWeight: 800, marginTop: 10 }}>{creating === 'blank' ? 'Creating…' : 'Blank form'}</span>
              <span style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>Add your own questions</span>
            </button>

            {FORM_TEMPLATES.map(t => (
              <TemplateCard key={t.key} t={t} sel={peek?.key === t.key} disabled={!!creating}
                onClick={() => { setConfirmRemove(false); setPeek(peek?.key === t.key ? null : t); }} />
            ))}
          </div>

          {peek && (
            <div style={{ marginTop: 14, padding: 16, borderRadius: 14, background: 'var(--surface)', border: '1px solid var(--line-2)' }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: 220 }}>
                  <div style={{ fontSize: 15, fontWeight: 800 }}>{peek.title}</div>
                  {peek.description && <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 2 }}>{peek.description}</div>}
                  {peek.custom && peek.created_at && <div style={{ fontSize: 11.5, color: 'var(--faint)', marginTop: 4 }}>Saved {new Date(peek.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</div>}
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  {peek.custom && onDeleteTemplate && (
                    confirmRemove ? (
                      <>
                        <span style={{ fontSize: 12, color: '#991b1b', fontWeight: 600 }}>Remove template?</span>
                        <button onClick={() => setConfirmRemove(false)} className="btn btn-ghost btn-sm">Keep</button>
                        <button onClick={() => { onDeleteTemplate(peek); setPeek(null); setConfirmRemove(false); }} className="btn btn-sm" style={{ background: '#dc2626', color: '#fff' }}>Remove</button>
                      </>
                    ) : (
                      <button onClick={() => setConfirmRemove(true)} className="btn btn-ghost btn-sm" title="Remove this saved template (forms made from it stay)">
                        <Icon name="trash" size={14} color="#dc2626" /> Remove
                      </button>
                    )
                  )}
                  {!confirmRemove && (
                    <button onClick={() => onPick(peek.key)} disabled={!!creating} className="btn btn-primary btn-sm">
                      {creating === peek.key ? 'Creating…' : <>Use this template <Icon name="arrowright" size={14} color="#fff" /></>}
                    </button>
                  )}
                </div>
              </div>
              <ol style={{ margin: '12px 0 0', padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {peek.questions.map((q, i) => (
                  <li key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13 }}>
                    <span style={{ width: 22, height: 22, borderRadius: 7, background: 'var(--navy-tint)', color: 'var(--navy)', fontSize: 11, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>{i + 1}</span>
                    <span style={{ flex: 1, fontWeight: 600 }}>{q.label}{q.required && <span style={{ color: '#c0392b' }}> *</span>}</span>
                    <span style={{ fontSize: 11.5, color: 'var(--muted)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Icon name={FIELD_TYPE_INFO[q.type].icon} size={12} /> {FIELD_TYPE_INFO[q.type].label}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
