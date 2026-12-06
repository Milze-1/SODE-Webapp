'use client';

import { useState, useEffect, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { createClient, getAuthUser } from '@/lib/supabase';
import { awardPoints } from '@/lib/points';
import { Icon } from '@/components/sode/icons';
import { Avatar, TextInput, ProgressBar, StickyFooter } from '@/components/sode/ui';
import { matchesAudience, type FormAudience } from '@/lib/forms-audience';
import { rowToField, isEmptyAnswer as isEmpty, estimateSeconds, fmtEstimate, type FormField } from '@/lib/form-fields';
import AnswerInput from '@/components/forms/AnswerInput';

type RawFormFieldRow = Parameters<typeof rowToField>[0];
const rawOptionsToField = rowToField;

interface MemberMeta { id: string; name: string; pillar: string | null; life_stage: string | null; points: number }
interface FormMeta { id: string; title: string; description: string | null; form_audience: FormAudience | null }
interface MemberOption { id: string; name: string; }

function LoadingSkeleton() {
  return (
    <div style={{ height: '100dvh', display: 'flex', flexDirection: 'column', background: 'var(--bg)' }}>
      <div style={{ flex: 1, padding: '72px 16px 24px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        {[8, 160].map((h, i) => <div key={i} style={{ height: h, borderRadius: 'var(--r-md)', background: 'var(--surface-2)' }} />)}
      </div>
    </div>
  );
}

function CenteredMessage({ icon, title, body }: { icon: string; title: string; body: string }) {
  return (
    <div style={{ height: '100dvh', display: 'flex', flexDirection: 'column', background: 'var(--bg)' }}>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: 28 }}>
        <div style={{ width: 66, height: 66, borderRadius: 20, background: 'var(--navy-tint)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--navy)' }}>
          <Icon name={icon} size={30} stroke={1.9} />
        </div>
        <h3 style={{ fontSize: 17, fontWeight: 700, marginTop: 16, letterSpacing: '-.01em' }}>{title}</h3>
        <p style={{ fontSize: 14, color: 'var(--muted)', marginTop: 7, lineHeight: 1.5, maxWidth: 280 }}>{body}</p>
        <Link href="/member/forms" className="btn btn-primary" style={{ marginTop: 20, textDecoration: 'none' }}>
          <Icon name="arrowleft" size={17} color="#fff" /> Back to forms
        </Link>
      </div>
    </div>
  );
}

export default function FormFillPage() {
  const params = useParams();
  const router = useRouter();
  const formId = String(params.formId);

  const [loading, setLoading] = useState(true);
  const [member, setMember] = useState<MemberMeta | null>(null);
  const [form, setForm] = useState<FormMeta | null>(null);
  const [fields, setFields] = useState<FormField[]>([]);
  const [status, setStatus] = useState<'ok' | 'not_found' | 'blocked' | 'already_done'>('ok');

  const [index, setIndex] = useState(0);
  const [started, setStarted] = useState(false);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [awarded, setAwarded] = useState(0);

  const [memberSearch, setMemberSearch] = useState('');
  const [memberResults, setMemberResults] = useState<MemberOption[]>([]);

  useEffect(() => {
    (async () => {
      const supabase = createClient();
      const user = await getAuthUser();
      if (!user) { router.replace('/login'); return; }
      const { data: memberRow } = await supabase
        .from('members')
        .select('id,name,pillar,life_stage,points,onboarding_complete')
        .eq('auth_id', user.id)
        .maybeSingle();
      if (!memberRow?.onboarding_complete) { router.replace('/member/onboarding'); return; }
      const meta: MemberMeta = { id: memberRow.id, name: memberRow.name, pillar: memberRow.pillar, life_stage: memberRow.life_stage, points: memberRow.points ?? 0 };
      setMember(meta);

      const [formRes, cellRes, responseRes] = await Promise.all([
        supabase.from('forms').select('id,title,description,form_audience').eq('id', formId).maybeSingle(),
        supabase.from('cell_members').select('cell_id').eq('member_id', meta.id),
        supabase.from('form_responses').select('id').eq('form_id', formId).eq('member_id', meta.id).maybeSingle(),
      ]);

      if (!formRes.data) { setStatus('not_found'); setLoading(false); return; }
      const formMeta = formRes.data as FormMeta;
      setForm(formMeta);

      const cellIds = new Set(((cellRes.data ?? []) as { cell_id: string }[]).map(c => c.cell_id));

      if (responseRes.data) { setStatus('already_done'); setLoading(false); return; }

      if (!matchesAudience(formMeta.form_audience, meta, cellIds)) {
        setStatus('blocked');
        setLoading(false);
        return;
      }

      const { data: fieldRows } = await supabase
        .from('form_fields')
        .select('id,label,field_type,options,required,sort_order')
        .eq('form_id', formId)
        .order('sort_order');
      setFields(((fieldRows ?? []) as RawFormFieldRow[]).map(rawOptionsToField));
      setLoading(false);
    })();
  }, [router, formId]);

  useEffect(() => {
    if (!memberSearch.trim()) { setMemberResults([]); return; }
    const field = fields[index];
    let q = createClient().from('members').select('id,name').eq('onboarding_complete', true).ilike('name', `%${memberSearch.trim()}%`).limit(6);
    if (field?.scope === 'pillar' && member?.pillar) q = q.eq('pillar', member.pillar);
    q.then(({ data }) => {
      let rows = (data ?? []) as MemberOption[];
      if (field?.scope === 'cell') rows = rows; // cell filtering requires join; left as name search within all members
      setMemberResults(rows);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberSearch, index]);

  const field = fields[index];
  const total = fields.length;
  const progress = total > 0 ? (index + 1) / total : 0;

  // Kept in a ref too, so a one-tap answer can move on straight away with the new value
  const answersRef = useRef<Record<string, unknown>>({});
  const setAnswer = (v: unknown) => {
    if (!field) return;
    answersRef.current = { ...answersRef.current, [field.id]: v };
    setAnswers(answersRef.current);
    setError(null);
  };

  const goNext = async () => {
    if (!field || submitting) return;
    if (field.required && isEmpty(answersRef.current[field.id])) {
      setError('Please answer this one to continue');
      return;
    }
    setError(null);
    if (index < total - 1) {
      setIndex(i => i + 1);
      setMemberSearch('');
    } else {
      await submit();
    }
  };

  // After a one-tap answer (stars, yes/no, a single choice): move on by itself,
  // but never submit the form without the member pressing Submit
  const advanceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onPicked = () => {
    if (index >= total - 1) return;
    if (advanceTimer.current) clearTimeout(advanceTimer.current);
    advanceTimer.current = setTimeout(() => { goNext(); }, 350);
  };
  useEffect(() => () => { if (advanceTimer.current) clearTimeout(advanceTimer.current); }, []);

  const goBack = () => {
    setError(null);
    if (index === 0) { router.push('/member/forms'); return; }
    setIndex(i => i - 1);
    setMemberSearch('');
  };

  const submit = async () => {
    if (!member) return;
    setSubmitting(true);
    try {
      const supabase = createClient();
      const { data: inserted, error: insertError } = await supabase
        .from('form_responses')
        .insert({ form_id: formId, member_id: member.id, data: answersRef.current })
        .select('id')
        .single();
      if (insertError) { setError('Could not submit — try again.'); setSubmitting(false); return; }
      const pts = await awardPoints(member.id, 'form_submitted', 'form_responses', inserted.id);
      setAwarded(pts);
      setSubmitted(true);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <LoadingSkeleton />;
  if (status === 'not_found') return <CenteredMessage icon="info" title="Form not found" body="This form may have been removed or the link is out of date." />;
  if (status === 'blocked') return <CenteredMessage icon="lock" title="Not available for you" body="This form is not available for you." />;
  if (status === 'already_done') return <CenteredMessage icon="check" title="Already completed" body="You already completed this form ✓" />;

  if (submitted) {
    return (
      <div style={{ height: '100dvh', display: 'flex', flexDirection: 'column', background: 'var(--bg)' }}>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: 28 }}>
          <div style={{ width: 72, height: 72, borderRadius: '50%', background: 'var(--navy)', display: 'flex', alignItems: 'center', justifyContent: 'center', animation: 'sode-pop .45s cubic-bezier(.22,1,.36,1)' }}>
            <Icon name="check" size={36} stroke={2.8} color="#fff" />
          </div>
          <h2 style={{ fontSize: 21, fontWeight: 800, marginTop: 18 }}>Thank you, {member?.name?.split(' ')[0]}!</h2>
          <p style={{ fontSize: 14.5, color: 'var(--muted)', marginTop: 6 }}>Your response has been recorded.</p>
          {awarded > 0 && (
            <div style={{ marginTop: 14, display: 'inline-flex', alignItems: 'center', gap: 7, padding: '7px 14px', borderRadius: 999, background: 'var(--navy-tint)', color: 'var(--navy)', fontWeight: 700, fontSize: 13 }}>
              <Icon name="zap" size={15} stroke={2.4} /> +{awarded} points
            </div>
          )}
          <Link href="/member/forms" className="btn btn-primary" style={{ marginTop: 24, textDecoration: 'none' }}>
            <Icon name="arrowleft" size={17} color="#fff" /> Back to forms
          </Link>
        </div>
      </div>
    );
  }

  if (!field) return <CenteredMessage icon="info" title="No questions yet" body="This form doesn't have any questions configured." />;

  // Welcome screen: what this is and how long it takes
  if (!started) {
    const est = fmtEstimate(estimateSeconds(fields));
    return (
      <div style={{ height: '100dvh', display: 'flex', flexDirection: 'column', background: 'var(--bg)' }}>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '28px 24px' }}>
          <div style={{ width: 56, height: 56, borderRadius: 18, background: 'var(--navy-tint)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="list" size={26} color="var(--navy)" />
          </div>
          <h1 style={{ fontSize: 24, fontWeight: 800, letterSpacing: '-.01em', lineHeight: 1.25, marginTop: 18 }}>{form?.title}</h1>
          {form?.description && <p style={{ fontSize: 15, color: 'var(--muted)', lineHeight: 1.55, marginTop: 8 }}>{form.description}</p>}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 18 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 999, background: 'var(--surface)', border: '1px solid var(--line-2)', fontSize: 13, fontWeight: 600 }}>
              <Icon name="list" size={14} color="var(--muted)" /> {total} quick question{total === 1 ? '' : 's'}
            </span>
            {est && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 999, background: 'var(--surface)', border: '1px solid var(--line-2)', fontSize: 13, fontWeight: 600 }}>
                <Icon name="clock" size={14} color="var(--muted)" /> {est}
              </span>
            )}
          </div>
        </div>
        <StickyFooter>
          <div style={{ display: 'flex', gap: 10 }}>
            <Link href="/member/forms" className="btn btn-ghost" style={{ flex: '0 0 auto', textDecoration: 'none' }}>Later</Link>
            <button onClick={() => setStarted(true)} className="btn btn-primary btn-block">Start <Icon name="chevronright" size={18} color="#fff" /></button>
          </div>
        </StickyFooter>
      </div>
    );
  }

  const value = answers[field.id];
  const last = index === total - 1;
  const answered = !isEmpty(value);
  const canSkip = !field.required && !answered && !last;
  const typed = field.type === 'short_text' || field.type === 'number';

  return (
    <div style={{ position: 'relative', height: '100dvh', display: 'flex', flexDirection: 'column', background: 'var(--bg)', overflow: 'hidden' }}>
      <div style={{ position: 'sticky', top: 0, zIndex: 20, background: 'rgba(255,255,255,.86)', backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)', borderBottom: '1px solid var(--line)', padding: '13px 16px 12px' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 8 }}>
          {form?.title && <div style={{ flex: 1, minWidth: 0, fontSize: 12.5, fontWeight: 700, color: 'var(--navy)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{form.title}</div>}
          <div className="tnum" style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--muted)', flex: 'none' }}>{index + 1} of {total}</div>
        </div>
        <ProgressBar value={progress} height={6} />
      </div>

      <div key={field.id} className="noscroll" style={{ flex: 1, overflowY: 'auto', padding: '32px 20px 150px', animation: 'sode-rise .25s ease-out' }}>
        <div style={{ fontSize: 22, fontWeight: 800, letterSpacing: '-.01em', lineHeight: 1.3 }}>
          {field.label || 'Untitled question'}
        </div>
        <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 8 }}>
          {field.hint ? field.hint : field.required ? null : 'Optional'}
          {field.type === 'multi_select' && <span>{field.hint || !field.required ? ' · ' : ''}Choose all that apply</span>}
        </div>

        <div
          style={{ marginTop: 24 }}
          onKeyDown={e => { if (e.key === 'Enter' && typed) { e.preventDefault(); goNext(); } }}
        >
          {field.type === 'member_picker' ? (
            <div>
              <TextInput value={memberSearch} onChange={setMemberSearch} placeholder="Search members…" />
              {value != null && !memberSearch && (
                <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 9, padding: '8px 12px', borderRadius: 10, background: 'var(--navy-tint)' }}>
                  <Avatar name={(answers[`${field.id}__name`] as string) ?? ''} size={28} tone="navy" />
                  <span style={{ fontSize: 13.5, fontWeight: 600 }}>{(answers[`${field.id}__name`] as string) ?? ''}</span>
                </div>
              )}
              {memberResults.length > 0 && (
                <div style={{ marginTop: 8, border: '1px solid var(--line-2)', borderRadius: 10, overflow: 'hidden' }}>
                  {memberResults.map(m => (
                    <div key={m.id} onClick={() => { answersRef.current = { ...answersRef.current, [field.id]: m.id, [`${field.id}__name`]: m.name }; setAnswers(answersRef.current); setMemberSearch(''); setError(null); }} style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '9px 12px', cursor: 'pointer', borderBottom: '1px solid var(--line)' }}>
                      <Avatar name={m.name} size={26} tone="grey" />
                      <span style={{ fontSize: 13, fontWeight: 600 }}>{m.name}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <AnswerInput field={field} value={value} onChange={setAnswer} onPicked={onPicked} />
          )}
        </div>

        {error && (
          <div role="alert" style={{ marginTop: 14, fontSize: 13, fontWeight: 600, color: '#c0392b', display: 'flex', alignItems: 'center', gap: 6 }}>
            <Icon name="alertcircle" size={15} color="#c0392b" /> {error}
          </div>
        )}
      </div>

      <StickyFooter>
        <div style={{ display: 'flex', gap: 10 }}>
          <button onClick={goBack} className="btn btn-ghost" style={{ flex: '0 0 auto', paddingLeft: 16, paddingRight: 16 }} aria-label={index === 0 ? 'Back to forms' : 'Previous question'}>
            <Icon name="arrowleft" size={18} />
          </button>
          <button onClick={goNext} disabled={submitting} className={canSkip ? 'btn btn-ghost btn-block' : 'btn btn-primary btn-block'}>
            {last
              ? (submitting ? 'Sending…' : <>Submit <Icon name="check" size={18} color="#fff" /></>)
              : canSkip ? <>Skip <Icon name="chevronright" size={18} /></> : <>Next <Icon name="chevronright" size={18} color="#fff" /></>}
          </button>
        </div>
      </StickyFooter>
    </div>
  );
}
