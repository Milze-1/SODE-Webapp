'use client';
import { useState } from 'react';
import { Icon, PILLARS } from '@/components/sode/icons';
import { OptionChips, PillarChip } from '@/components/sode/ui';
import type { FormField } from '@/lib/form-fields';

// How a member answers one question. Used by the member fill page and by the
// admin builder's live preview (preview = true: looks the same, does nothing).
// `onPicked` fires after a one-tap answer (stars, yes/no, a single choice) so
// the fill page can move on by itself.

const STAR_WORDS = ['', 'Poor', 'Fair', 'Good', 'Very good', 'Excellent'];

export default function AnswerInput({ field, value, onChange, onPicked, preview = false, compact = false }: {
  field: FormField; value: unknown; onChange: (v: unknown) => void; onPicked?: () => void; preview?: boolean; compact?: boolean;
}) {
  const [hoverStar, setHoverStar] = useState(0);
  const pick = (v: unknown) => { if (preview) return; onChange(v); onPicked?.(); };
  const big = compact ? 0.8 : 1;

  switch (field.type) {
    case 'short_text':
      return <input className="input" disabled={preview} value={(value as string) ?? ''} onChange={e => onChange(e.target.value)} placeholder="Type your answer…" style={{ width: '100%' }} />;

    case 'long_text':
      return <textarea className="input" disabled={preview} value={(value as string) ?? ''} onChange={e => onChange(e.target.value)} placeholder="Type your answer…" rows={compact ? 2 : 4} style={{ width: '100%', height: 'auto', padding: '12px 14px', resize: 'none', lineHeight: 1.45 }} />;

    case 'number':
      return <input className="input" type="number" inputMode="numeric" disabled={preview} min={field.min} max={field.max} value={value != null ? String(value) : ''} onChange={e => onChange(e.target.value === '' ? undefined : Number(e.target.value))} placeholder="0" style={{ width: '100%', maxWidth: 200 }} />;

    case 'date':
      return <input className="input" type="date" disabled={preview} value={(value as string) ?? ''} onChange={e => onChange(e.target.value)} style={{ width: '100%', maxWidth: 240 }} />;

    case 'rating': {
      const v = typeof value === 'number' ? value : 0;
      const shown = hoverStar || v;
      return (
        <div>
          <div role="radiogroup" aria-label={field.label} style={{ display: 'flex', gap: 6 * big }} onMouseLeave={() => setHoverStar(0)}>
            {[1, 2, 3, 4, 5].map(n => (
              <button key={n} type="button" role="radio" aria-checked={v === n} aria-label={`${n} star${n > 1 ? 's' : ''}`}
                onClick={() => pick(n)} onMouseEnter={() => !preview && setHoverStar(n)}
                style={{ width: 52 * big, height: 52 * big, borderRadius: 14 * big, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: preview ? 'default' : 'pointer', background: n <= shown ? '#fff7e0' : 'var(--surface)', border: n <= shown ? '1px solid #f5c542' : '1px solid var(--line-2)', transition: 'background .1s, transform .1s', transform: hoverStar === n ? 'scale(1.06)' : 'none' }}>
                <svg width={26 * big} height={26 * big} viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 2.8l2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3L2.9 9.5l6.3-.9z" fill={n <= shown ? '#f5b301' : 'none'} stroke={n <= shown ? '#f5b301' : '#b8bcc6'} strokeWidth="1.6" strokeLinejoin="round" />
                </svg>
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, fontSize: 12, color: 'var(--faint)', maxWidth: 5 * 52 * big + 24 * big }}>
            <span>{field.low_label}</span>
            <span style={{ fontWeight: 700, color: shown ? 'var(--ink-2)' : 'transparent' }}>{STAR_WORDS[shown] || '·'}</span>
            <span>{field.high_label}</span>
          </div>
        </div>
      );
    }

    case 'yes_no': {
      const opts: [string, boolean, string][] = [['Yes', true, 'check'], ['No', false, 'x']];
      return (
        <div style={{ display: 'flex', gap: 10 }}>
          {opts.map(([label, val, icon]) => {
            const sel = value === val;
            return (
              <button key={label} type="button" onClick={() => pick(val)} aria-pressed={sel}
                style={{ flex: 1, maxWidth: 180, height: 56 * big, borderRadius: 14, fontSize: 15 * big, fontWeight: 700, cursor: preview ? 'default' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, background: sel ? 'var(--navy)' : 'var(--surface)', color: sel ? '#fff' : 'var(--ink)', border: sel ? '1px solid var(--navy)' : '1px solid var(--line-2)' }}>
                <Icon name={icon} size={17 * big} color={sel ? '#fff' : 'var(--muted)'} /> {label}
              </button>
            );
          })}
        </div>
      );
    }

    case 'single_select':
      return <OptionChips allowOther={field.allow_other} options={(field.options ?? []).filter(Boolean)} value={(value as string) ?? ''}
        onChange={v => { if (preview) return; onChange(v); const opts = (field.options ?? []); if (onPicked && typeof v === 'string' && opts.includes(v)) onPicked(); }} />;

    case 'multi_select':
      return <OptionChips allowOther={field.allow_other} options={(field.options ?? []).filter(Boolean)} value={(value as string[]) ?? []} onChange={v => { if (!preview) onChange(v); }} multi />;

    case 'nps':
      return (
        <div>
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
            {Array.from({ length: 11 }, (_, n) => n).map(n => {
              const sel = value === n;
              return (
                <button key={n} type="button" onClick={() => pick(n)} style={{ width: 38 * big, height: 38 * big, borderRadius: 999, fontSize: 13 * big, fontWeight: 700, cursor: preview ? 'default' : 'pointer', background: sel ? 'var(--navy)' : 'var(--surface)', color: sel ? '#fff' : 'var(--ink)', border: sel ? '1px solid var(--navy)' : '1px solid var(--line-2)' }}>{n}</button>
              );
            })}
          </div>
          {(field.low_label || field.high_label) && (
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, fontSize: 11.5, color: 'var(--faint)', maxWidth: 11 * 43 * big }}>
              <span>{field.low_label}</span><span>{field.high_label}</span>
            </div>
          )}
        </div>
      );

    case 'pillar_picker': {
      const choices = field.pillars?.length ? field.pillars : PILLARS.map(p => p.key);
      return (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {choices.map(key => {
            const sel = value === key;
            return (
              <button key={key} type="button" onClick={() => pick(key)} style={{ borderRadius: 999, opacity: sel || preview ? 1 : 0.6, cursor: preview ? 'default' : 'pointer', background: 'none' }}>
                <PillarChip pillar={key} solid={sel} />
              </button>
            );
          })}
        </div>
      );
    }

    case 'file_upload':
      return (
        <label style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: compact ? '16px' : '28px 16px', borderRadius: 14, border: '2px dashed var(--line-2)', background: 'var(--surface)', cursor: preview ? 'default' : 'pointer', textAlign: 'center' }}>
          <Icon name="download" size={22} color="var(--muted)" />
          <span style={{ fontSize: 13, fontWeight: 600 }}>{(value as string) || 'Tap to choose a file'}</span>
          {!preview && <input type="file" style={{ display: 'none' }} onChange={e => onChange(e.target.files?.[0]?.name)} />}
        </label>
      );

    case 'member_picker':
      // The fill page renders its own member search; this is the preview look
      return <input className="input" disabled placeholder="Search members…" style={{ width: '100%' }} />;

    default:
      return null;
  }
}
