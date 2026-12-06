'use client';
import { useState, useEffect, useRef, useCallback } from 'react';
import { createClient } from '@/lib/supabase';
import { Icon } from '@/components/sode/icons';
import { AdminTopbar, AdminBody, Skeleton } from '@/components/admin/chrome';
import { summarizeAudience, type FormAudience } from '@/lib/forms-audience';
import { FIELD_TYPES, estimateSeconds, fieldToRow, fmtEstimate, newField, rowToField, type FieldType, type FormField } from '@/lib/form-fields';
import QuestionCard from '@/components/admin/forms/QuestionCard';
import NewFormModal from '@/components/admin/forms/NewFormModal';
import AudiencePicker, { type CellOption, type MemberOption } from '@/components/admin/forms/AudiencePicker';
import ResponsesView, { type ResponseRow } from '@/components/admin/forms/ResponsesView';
import AnswerInput from '@/components/forms/AnswerInput';
import type { FormTemplate } from '@/lib/form-templates';

// Admin → Forms. A list of forms (home), and an editor for one form with its
// responses. Questions save themselves as you type.

interface FormRow {
  id: string; title: string; description: string | null; is_active: boolean; created_at: string;
  form_audience: FormAudience | null; estimated_seconds: number | null; response_count?: number;
}
type Tab = 'questions' | 'responses';
const FORM_COLUMNS = 'id,title,description,is_active,created_at,form_audience,estimated_seconds';

const ago = (iso: string) => {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  return d <= 0 ? 'Today' : d === 1 ? 'Yesterday' : d < 30 ? `${d} days ago` : new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

function StatusPill({ live }: { live: boolean }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '2px 9px', borderRadius: 999, fontSize: 11, fontWeight: 800, background: live ? '#ecfdf5' : 'var(--bg)', color: live ? '#047857' : 'var(--muted)', border: live ? '1px solid #a7f3d0' : '1px solid var(--line-2)' }}>
      {live && <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#10b981' }} />}
      {live ? 'Live' : 'Draft'}
    </span>
  );
}

function Confirm({ title, body, confirm, danger, busy, onYes, onNo }: { title: string; body: React.ReactNode; confirm: string; danger?: boolean; busy?: boolean; onYes: () => void; onNo: () => void }) {
  return (
    <div role="alertdialog" aria-modal="true" aria-label={title} style={{ position: 'fixed', inset: 0, zIndex: 70, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div onClick={onNo} style={{ position: 'absolute', inset: 0, background: 'rgba(17,20,28,.4)' }} />
      <div style={{ position: 'relative', width: 'min(400px, 100%)', background: 'var(--bg)', borderRadius: 18, padding: 22, boxShadow: 'var(--sh-pop)' }}>
        <div style={{ fontSize: 17, fontWeight: 800 }}>{title}</div>
        <div style={{ fontSize: 13.5, color: 'var(--muted)', marginTop: 8, lineHeight: 1.5 }}>{body}</div>
        <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
          <button onClick={onNo} className="btn btn-ghost" style={{ flex: 1 }}>Cancel</button>
          <button onClick={onYes} disabled={busy} className="btn btn-primary" style={{ flex: 1, ...(danger ? { background: '#dc2626', borderColor: '#dc2626' } : {}) }}>{busy ? 'Working…' : confirm}</button>
        </div>
      </div>
    </div>
  );
}

export default function FormsPage() {
  const [forms, setForms] = useState<FormRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [cells, setCells] = useState<CellOption[]>([]);
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [filter, setFilter] = useState<'all' | 'live' | 'draft'>('all');
  const [search, setSearch] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [creating, setCreating] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<FormRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [savedTemplates, setSavedTemplates] = useState<FormTemplate[]>([]);
  const [templateFor, setTemplateFor] = useState<FormRow | null>(null);
  const [templateName, setTemplateName] = useState('');

  // Editor
  const [form, setForm] = useState<FormRow | null>(null);
  const [tab, setTab] = useState<Tab>('questions');
  const [fields, setFields] = useState<FormField[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [responses, setResponses] = useState<ResponseRow[]>([]);
  const [target, setTarget] = useState(0);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [showAudience, setShowAudience] = useState(false);
  const [savingAudience, setSavingAudience] = useState(false);
  const [confirmPublish, setConfirmPublish] = useState<null | 'publish' | 'close' | 'remind'>(null);
  const [pending, setPending] = useState<number | null>(null);
  const loadPending = async (id: string) => {
    setPending(null);
    const r = await fetch(`/api/admin/forms?pending=${id}`).catch(() => null);
    if (r?.ok) setPending(((await r.json()) as { pending: number }).pending);
  };
  const sendReminder = async () => {
    if (!form) return;
    setBusy(true);
    const r = await fetch('/api/admin/forms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'remind', id: form.id }) });
    const j = await r.json().catch(() => ({})) as { reminded?: number; error?: string };
    setBusy(false); setConfirmPublish(null);
    say(r.ok ? `Reminder sent to ${j.reminded ?? 0} member${j.reminded === 1 ? '' : 's'}` : (j.error ?? 'Could not send the reminder'));
  };
  const [showAddMenu, setShowAddMenu] = useState(false);
  const fieldsLoaded = useRef(false);
  const persisted = useRef<Set<string>>(new Set());

  const say = (msg: string) => { setToast(msg); setTimeout(() => setToast(t => (t === msg ? null : t)), 3500); };

  // ── Load ──────────────────────────────────────────────────────────────────
  const loadForms = useCallback(async () => {
    const supabase = createClient();
    const { data } = await supabase.from('forms').select(FORM_COLUMNS).order('created_at', { ascending: false });
    const rows = (data ?? []) as FormRow[];
    const { data: resp } = await supabase.from('form_responses').select('form_id').limit(10000);
    const counts = new Map<string, number>();
    for (const r of (resp ?? []) as { form_id: string }[]) counts.set(r.form_id, (counts.get(r.form_id) ?? 0) + 1);
    setForms(rows.map(f => ({ ...f, response_count: counts.get(f.id) ?? 0 })));
    return rows;
  }, []);

  useEffect(() => {
    (async () => {
      const supabase = createClient();
      const [rows, cellsRes, membersRes] = await Promise.all([
        loadForms(),
        supabase.from('cells').select('id,name').order('name'),
        supabase.from('members').select('id,name').eq('onboarding_complete', true).order('name'),
      ]);
      setCells((cellsRes.data ?? []) as CellOption[]);
      setMembers((membersRes.data ?? []) as MemberOption[]);
      setLoading(false);
      // Deep link: ?form=<id>&tab=responses
      const p = new URLSearchParams(window.location.search);
      const want = p.get('form');
      const f = want ? rows.find(x => x.id === want) : null;
      if (f) openForm(f, p.get('tab') === 'responses' ? 'responses' : 'questions');
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const audienceCount = async (a: FormAudience | null): Promise<number> => {
    const supabase = createClient();
    const aud = a ?? { type: 'everyone' };
    let q = supabase.from('members').select('id', { count: 'exact', head: true }).eq('onboarding_complete', true);
    if (aud.type === 'pillar') { if (!aud.pillars.length) return 0; q = q.in('pillar', aud.pillars); }
    else if (aud.type === 'life_stage') { if (!aud.stages.length) return 0; q = q.in('life_stage', aud.stages); }
    else if (aud.type === 'specific') return aud.member_ids.length;
    else if (aud.type === 'cell') {
      if (!aud.cell_id) return 0;
      const { count } = await supabase.from('cell_members').select('id', { count: 'exact', head: true }).eq('cell_id', aud.cell_id);
      return count ?? 0;
    }
    const { count } = await q;
    return count ?? 0;
  };

  const setUrl = (id: string | null, t: Tab = 'questions') => {
    const url = id ? `?form=${id}${t === 'responses' ? '&tab=responses' : ''}` : window.location.pathname;
    window.history.replaceState(null, '', url);
  };

  const openForm = async (f: FormRow, t: Tab = 'questions') => {
    fieldsLoaded.current = false;
    setForm(f); setTab(t); setOpenId(null); setFields([]); setResponses([]); setSaveState('idle'); setMenuFor(null);
    setUrl(f.id, t);
    const supabase = createClient();
    const [fr, rr, count] = await Promise.all([
      supabase.from('form_fields').select('id,label,field_type,options,required,sort_order').eq('form_id', f.id).order('sort_order'),
      supabase.from('form_responses').select('id,member_id,submitted_at,data,members:member_id(name)').eq('form_id', f.id).order('submitted_at', { ascending: false }).limit(1000),
      audienceCount(f.form_audience),
    ]);
    const loaded = ((fr.data ?? []) as Parameters<typeof rowToField>[0][]).map(rowToField);
    persisted.current = new Set(loaded.map(x => x.id));
    setFields(loaded);
    setResponses((rr.data ?? []) as unknown as ResponseRow[]);
    setTarget(count);
    setTimeout(() => { fieldsLoaded.current = true; }, 0);
    loadPending(f.id);
  };

  const closeEditor = async () => {
    setForm(null); setFields([]); setUrl(null);
    await loadForms();
  };

  // ── Autosave questions (and the time estimate) ──────────────────────────────
  useEffect(() => {
    if (!form || !fieldsLoaded.current) return;
    setSaveState('saving');
    const t = setTimeout(async () => {
      const supabase = createClient();
      const rows = fields.map((f, i) => fieldToRow(f, form.id, i));
      const [{ error }] = await Promise.all([
        rows.length ? supabase.from('form_fields').upsert(rows, { onConflict: 'id' }) : Promise.resolve({ error: null }),
        supabase.from('forms').update({ estimated_seconds: fields.length ? estimateSeconds(fields) : null, updated_at: new Date().toISOString() }).eq('id', form.id),
      ]);
      if (error) { setSaveState('error'); return; }
      fields.forEach(f => persisted.current.add(f.id));
      setSaveState('saved');
    }, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fields]);

  const saveFormMeta = async (patch: Partial<Pick<FormRow, 'title' | 'description'>>) => {
    if (!form) return;
    setForm(f => f ? { ...f, ...patch } : f);
    setSaveState('saving');
    const { error } = await createClient().from('forms').update(patch).eq('id', form.id);
    setSaveState(error ? 'error' : 'saved');
  };

  // ── Questions ─────────────────────────────────────────────────────────────
  const addQuestion = (type: FieldType) => {
    const f = newField(type);
    setFields(prev => [...prev, f]);
    setOpenId(f.id);
    setShowAddMenu(false);
  };
  const updateQuestion = (id: string, u: Partial<FormField>) => setFields(prev => prev.map(f => f.id === id ? { ...f, ...u } : f));
  const moveQuestion = (i: number, dir: -1 | 1) => setFields(prev => {
    const j = i + dir;
    if (j < 0 || j >= prev.length) return prev;
    const next = [...prev]; [next[i], next[j]] = [next[j], next[i]]; return next;
  });
  const duplicateQuestion = (i: number) => setFields(prev => {
    const copy = { ...prev[i], id: crypto.randomUUID(), options: prev[i].options ? [...prev[i].options!] : undefined };
    const next = [...prev]; next.splice(i + 1, 0, copy); setOpenId(copy.id); return next;
  });
  const deleteQuestion = (id: string) => {
    setFields(prev => prev.filter(f => f.id !== id));
    if (openId === id) setOpenId(null);
    if (persisted.current.has(id)) {
      persisted.current.delete(id);
      createClient().from('form_fields').delete().eq('id', id).then(({ error }) => { if (error) setSaveState('error'); });
    }
  };

  // ── Form actions ──────────────────────────────────────────────────────────
  const createForm = async (template: string | null) => {
    setCreating(template ?? 'blank');
    try {
      const r = await fetch('/api/admin/forms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'create', template }) });
      const j = await r.json() as { form?: FormRow; error?: string };
      if (!r.ok || !j.form) { say(j.error ?? 'Could not create the form'); return; }
      setShowNew(false);
      setForms(prev => [j.form!, ...prev]);
      await openForm(j.form);
      if (!template) setTimeout(() => document.getElementById('form-title')?.focus(), 50);
    } finally { setCreating(null); }
  };

  const duplicateForm = async (f: FormRow) => {
    setMenuFor(null);
    const r = await fetch('/api/admin/forms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'duplicate', id: f.id }) });
    const j = await r.json() as { form?: FormRow; error?: string };
    if (!r.ok || !j.form) { say(j.error ?? 'Could not duplicate'); return; }
    setForms(prev => [j.form!, ...prev]);
    say(`Copied — “${j.form.title}” is a draft`);
  };

  // ── Saved templates ───────────────────────────────────────────────────────
  const loadTemplates = async () => {
    const r = await fetch('/api/admin/forms').catch(() => null);
    if (r?.ok) setSavedTemplates(((await r.json()) as { templates: FormTemplate[] }).templates);
  };
  const openNewForm = () => { setShowNew(true); loadTemplates(); };
  const askSaveTemplate = (f: FormRow) => { setMenuFor(null); setTemplateFor(f); setTemplateName(f.title); };
  const saveAsTemplate = async () => {
    if (!templateFor) return;
    setBusy(true);
    const r = await fetch('/api/admin/forms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'save_template', id: templateFor.id, title: templateName }) });
    const j = await r.json().catch(() => ({})) as { template?: FormTemplate; error?: string };
    setBusy(false);
    if (!r.ok || !j.template) { say(j.error ?? 'Could not save the template'); return; }
    setSavedTemplates(prev => [j.template!, ...prev]);
    setTemplateFor(null);
    say(`Saved “${j.template.title}” — find it under New form → Your templates`);
  };
  const deleteTemplate = async (t: FormTemplate) => {
    const r = await fetch('/api/admin/forms', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ template_key: t.key }) });
    if (!r.ok) { say('Could not remove the template'); return; }
    setSavedTemplates(prev => prev.filter(x => x.key !== t.key));
    say(`Removed template “${t.title}”`);
  };

  const deleteForm = async () => {
    if (!deleting) return;
    setBusy(true);
    const r = await fetch('/api/admin/forms', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: deleting.id }) });
    setBusy(false);
    if (!r.ok) { say('Could not delete the form'); return; }
    setForms(prev => prev.filter(x => x.id !== deleting.id));
    if (form?.id === deleting.id) { setForm(null); setUrl(null); }
    say(`Deleted “${deleting.title}”`);
    setDeleting(null);
  };

  const publishProblems = (): string | null => {
    if (!fields.length) return 'Add at least one question first.';
    const blank = fields.findIndex(f => !f.label.trim());
    if (blank >= 0) return `Question ${blank + 1} has no text yet.`;
    const badChoice = fields.findIndex(f => (f.type === 'single_select' || f.type === 'multi_select') && (f.options ?? []).filter(o => o.trim()).length < 2);
    if (badChoice >= 0) return `Question ${badChoice + 1} needs at least two options.`;
    return null;
  };

  const doPublish = async () => {
    if (!form) return;
    setBusy(true);
    try {
      if (confirmPublish === 'publish') {
        const r = await fetch('/api/forms/publish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ formId: form.id }) });
        const j = await r.json().catch(() => ({})) as { notified?: number; error?: string };
        if (!r.ok) { say(j.error ?? 'Could not publish'); return; }
        setForm(f => f ? { ...f, is_active: true } : f);
        loadPending(form.id);
        say(`Published — ${j.notified ?? 0} member${j.notified === 1 ? '' : 's'} notified`);
      } else {
        await createClient().from('forms').update({ is_active: false }).eq('id', form.id);
        setForm(f => f ? { ...f, is_active: false } : f);
        say('Form closed — members can no longer fill it in');
      }
    } finally { setBusy(false); setConfirmPublish(null); }
  };

  const saveAudience = async (a: FormAudience) => {
    if (!form) return;
    setSavingAudience(true);
    const { error } = await createClient().from('forms').update({ form_audience: a }).eq('id', form.id);
    setSavingAudience(false);
    if (error) { say('Could not save who can fill it in'); return; }
    setForm(f => f ? { ...f, form_audience: a } : f);
    setTarget(await audienceCount(a));
    setShowAudience(false);
  };

  const cellName = (a: FormAudience | null) => a?.type === 'cell' ? cells.find(c => c.id === a.cell_id)?.name : undefined;
  const audienceLabel = (a: FormAudience | null) => summarizeAudience(a, cellName(a)).replace(/^→\s*/, '');

  // ── Render ────────────────────────────────────────────────────────────────
  const toastEl = (
    <>
      {/* Phone / narrow screens: one column, panels stack */}
      <style>{`
        .forms-editor-grid { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 20px; align-items: start; }
        .forms-side { position: sticky; top: 0; }
        @media (max-width: 900px) {
          .forms-editor-grid { grid-template-columns: minmax(0, 1fr); }
          .forms-side { position: static; }
        }
        @media (max-width: 640px) {
          .forms-row { flex-wrap: wrap; }
          .forms-row-meta { order: 3; width: 100%; padding-left: 54px; }
          .forms-search { width: 100% !important; }
        }
      `}</style>
      {toast && (
        <div role="status" style={{ position: 'fixed', bottom: 22, left: '50%', transform: 'translateX(-50%)', zIndex: 80, width: 'max-content', maxWidth: 'calc(100vw - 32px)', padding: '10px 16px', borderRadius: 12, background: 'var(--ink)', color: '#fff', fontSize: 13, fontWeight: 600, boxShadow: 'var(--sh-pop)' }}>
          {toast}
        </div>
      )}
      {templateFor && (
        <div role="dialog" aria-modal="true" aria-label="Save as template" style={{ position: 'fixed', inset: 0, zIndex: 70, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div onClick={() => !busy && setTemplateFor(null)} style={{ position: 'absolute', inset: 0, background: 'rgba(17,20,28,.4)' }} />
          <div style={{ position: 'relative', width: 'min(420px, 100%)', background: 'var(--bg)', borderRadius: 18, padding: 22, boxShadow: 'var(--sh-pop)' }}>
            <div style={{ fontSize: 17, fontWeight: 800 }}>Save as template</div>
            <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 6, lineHeight: 1.5 }}>
              Its questions are saved so you can start new forms from it. Responses aren’t included, and this form stays as it is.
            </div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginTop: 16, marginBottom: 6 }}>Template name</label>
            <input autoFocus className="input" value={templateName} onChange={e => setTemplateName(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && templateName.trim()) saveAsTemplate(); }}
              placeholder="e.g. Monthly check-in" style={{ width: '100%' }} />
            <div style={{ display: 'flex', gap: 10, marginTop: 18 }}>
              <button onClick={() => setTemplateFor(null)} disabled={busy} className="btn btn-ghost" style={{ flex: 1 }}>Cancel</button>
              <button onClick={saveAsTemplate} disabled={busy || !templateName.trim()} className="btn btn-primary" style={{ flex: 1 }}>{busy ? 'Saving…' : 'Save template'}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );

  if (!form) {
    const q = search.trim().toLowerCase();
    const list = forms
      .filter(f => filter === 'all' || (filter === 'live' ? f.is_active : !f.is_active))
      .filter(f => !q || f.title.toLowerCase().includes(q));
    return (
      <>
        <AdminTopbar title="Forms" subtitle="Feedback, check-ins and sign-ups for members"
          actions={<button onClick={openNewForm} className="btn btn-primary btn-sm"><Icon name="plus" size={16} color="#fff" /> New form</button>} />
        <AdminBody>
          <div style={{ maxWidth: 980, margin: '0 auto' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', gap: 4, padding: 3, borderRadius: 10, background: 'var(--surface)', border: '1px solid var(--line-2)' }}>
                {([['all', 'All'], ['live', 'Live'], ['draft', 'Drafts']] as const).map(([k, l]) => (
                  <button key={k} onClick={() => setFilter(k)} style={{ padding: '6px 13px', borderRadius: 8, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', background: filter === k ? 'var(--navy)' : 'transparent', color: filter === k ? '#fff' : 'var(--ink-2)' }}>
                    {l} <span style={{ opacity: .7 }}>{k === 'all' ? forms.length : forms.filter(f => (k === 'live') === f.is_active).length}</span>
                  </button>
                ))}
              </div>
              <div style={{ flex: 1 }} />
              <input className="input forms-search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search forms…" style={{ width: 240, height: 38 }} />
            </div>

            {loading ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}><Skeleton h={76} /><Skeleton h={76} /><Skeleton h={76} /></div>
            ) : forms.length === 0 ? (
              <div className="card" style={{ padding: '40px 24px', textAlign: 'center' }}>
                <div style={{ width: 56, height: 56, borderRadius: 16, background: 'var(--navy-tint)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="list" size={26} color="var(--navy)" /></div>
                <div style={{ fontSize: 17, fontWeight: 800, marginTop: 14 }}>No forms yet</div>
                <div style={{ fontSize: 13.5, color: 'var(--muted)', marginTop: 4 }}>Start with a ready-made template — feedback, check-ins, RSVPs and more.</div>
                <button onClick={openNewForm} className="btn btn-primary" style={{ marginTop: 18 }}><Icon name="plus" size={16} color="#fff" /> Create your first form</button>
              </div>
            ) : list.length === 0 ? (
              <div className="card" style={{ padding: 24, textAlign: 'center', color: 'var(--muted)', fontSize: 13.5 }}>No forms match.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {list.map(f => (
                  <div key={f.id} className="card forms-row" onClick={() => openForm(f)}
                    style={{ padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 14, cursor: 'pointer', position: 'relative' }}>
                    <div style={{ width: 40, height: 40, borderRadius: 12, flex: 'none', background: f.is_active ? '#ecfdf5' : 'var(--bg)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name="list" size={19} color={f.is_active ? '#047857' : 'var(--muted)'} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontSize: 14.5, fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.title}</span>
                        <StatusPill live={f.is_active} />
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 3, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                        <span>{audienceLabel(f.form_audience)}</span>
                        {f.estimated_seconds ? <span>· {fmtEstimate(f.estimated_seconds)}</span> : null}
                        <span>· Created {ago(f.created_at)}</span>
                      </div>
                    </div>
                    <button onClick={e => { e.stopPropagation(); openForm(f, 'responses'); }} className="btn btn-ghost btn-sm forms-row-meta" style={{ flex: 'none', justifyContent: 'flex-start' }}>
                      <span className="tnum" style={{ fontWeight: 800 }}>{f.response_count ?? 0}</span>&nbsp;response{f.response_count === 1 ? '' : 's'}
                    </button>
                    <button onClick={e => { e.stopPropagation(); setMenuFor(menuFor === f.id ? null : f.id); }} aria-label="More actions" style={{ width: 34, height: 34, borderRadius: 9, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'none', cursor: 'pointer', flex: 'none' }}>
                      <Icon name="morehorizontal" size={18} color="var(--muted)" />
                    </button>
                    {menuFor === f.id && (
                      <div onClick={e => e.stopPropagation()} style={{ position: 'absolute', right: 14, top: 54, zIndex: 20, width: 190, padding: 6, borderRadius: 12, background: 'var(--surface)', border: '1px solid var(--line-2)', boxShadow: 'var(--sh-pop)' }}>
                        {[
                          { icon: 'pencil', label: 'Edit questions', run: () => openForm(f) },
                          { icon: 'trendingup', label: 'See responses', run: () => openForm(f, 'responses') },
                          { icon: 'copy', label: 'Duplicate', run: () => duplicateForm(f) },
                          { icon: 'star', label: 'Save as template', run: () => askSaveTemplate(f) },
                          { icon: 'trash', label: 'Delete', run: () => { setMenuFor(null); setDeleting(f); }, danger: true },
                        ].map(it => (
                          <button key={it.label} onClick={it.run} style={{ display: 'flex', alignItems: 'center', gap: 9, width: '100%', padding: '9px 10px', borderRadius: 8, fontSize: 13, fontWeight: 600, background: 'none', cursor: 'pointer', textAlign: 'left', color: it.danger ? '#dc2626' : 'var(--ink)' }}>
                            <Icon name={it.icon} size={15} color={it.danger ? '#dc2626' : 'var(--muted)'} /> {it.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </AdminBody>
        {showNew && <NewFormModal onPick={createForm} onClose={() => !creating && setShowNew(false)} creating={creating} saved={savedTemplates} onDeleteTemplate={deleteTemplate} />}
        {deleting && (
          <Confirm title={`Delete “${deleting.title}”?`} danger busy={busy} confirm="Delete form"
            body={<>This removes the form{deleting.response_count ? <> and its <strong>{deleting.response_count} response{deleting.response_count === 1 ? '' : 's'}</strong></> : ''} for good. This can’t be undone.</>}
            onYes={deleteForm} onNo={() => setDeleting(null)} />
        )}
        {menuFor && <div onClick={() => setMenuFor(null)} style={{ position: 'fixed', inset: 0, zIndex: 10 }} />}
        {toastEl}
      </>
    );
  }

  // ── Editor ────────────────────────────────────────────────────────────────
  const problem = publishProblems();
  const common = FIELD_TYPES.filter(t => t.common), more = FIELD_TYPES.filter(t => !t.common);

  return (
    <>
      <AdminTopbar
        title="Forms"
        subtitle={form.title}
        actions={
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 12, color: saveState === 'error' ? '#dc2626' : 'var(--muted)', display: 'inline-flex', alignItems: 'center', gap: 4, minWidth: 70 }}>
              {saveState === 'saving' && 'Saving…'}
              {saveState === 'saved' && <><Icon name="check" size={12} /> Saved</>}
              {saveState === 'error' && <><Icon name="alertcircle" size={12} color="#dc2626" /> Not saved</>}
            </span>
            <button onClick={closeEditor} className="btn btn-ghost btn-sm"><Icon name="arrowleft" size={15} /> All forms</button>
          </div>
        }
      />
      <AdminBody>
        <div style={{ maxWidth: 1120, margin: '0 auto' }}>
          {/* Tabs */}
          <div style={{ display: 'flex', gap: 4, marginBottom: 16, borderBottom: '1px solid var(--line)' }}>
            {([['questions', 'Questions', fields.length], ['responses', 'Responses', responses.length]] as const).map(([k, l, n]) => (
              <button key={k} onClick={() => { setTab(k); setUrl(form.id, k); }}
                style={{ padding: '10px 14px', marginBottom: -1, fontSize: 13.5, fontWeight: 700, cursor: 'pointer', background: 'none', color: tab === k ? 'var(--navy)' : 'var(--muted)', borderBottom: tab === k ? '2.5px solid var(--navy)' : '2.5px solid transparent' }}>
                {l} <span className="tnum" style={{ marginLeft: 4, padding: '1px 7px', borderRadius: 999, fontSize: 11, background: tab === k ? 'var(--navy-tint)' : 'var(--bg)' }}>{n}</span>
              </button>
            ))}
          </div>

          {tab === 'responses' ? (
            <ResponsesView title={form.title} fields={fields} responses={responses} target={target} />
          ) : (
            <div className="forms-editor-grid">
              {/* Left: the form itself */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="card" style={{ padding: '18px 18px 14px', borderTop: '5px solid var(--navy)' }}>
                  <input id="form-title" className="input" value={form.title}
                    onChange={e => setForm(f => f ? { ...f, title: e.target.value } : f)}
                    onBlur={e => saveFormMeta({ title: e.target.value.trim() || 'Untitled form' })}
                    placeholder="Form title" aria-label="Form title"
                    style={{ width: '100%', fontSize: 20, fontWeight: 800, height: 50, border: '1px solid transparent', background: 'transparent', padding: '0 6px' }} />
                  <textarea className="input" value={form.description ?? ''}
                    onChange={e => setForm(f => f ? { ...f, description: e.target.value } : f)}
                    onBlur={e => saveFormMeta({ description: e.target.value.trim() || null })}
                    placeholder="Add a short welcome line members see first (optional)" aria-label="Form description" rows={2}
                    style={{ width: '100%', height: 'auto', fontSize: 13.5, lineHeight: 1.5, padding: '6px', resize: 'none', border: '1px solid transparent', background: 'transparent', color: 'var(--ink-2)' }} />
                </div>

                {form.is_active && responses.length > 0 && (
                  <div style={{ padding: '9px 12px', borderRadius: 10, background: '#fffbeb', border: '1px solid #fde68a', fontSize: 12.5, color: '#92400e' }}>
                    This form is live and has responses. Edits show to members straight away, so avoid changing the meaning of questions people already answered.
                  </div>
                )}

                {fields.map((f, i) => (
                  <QuestionCard key={f.id} field={f} index={i} total={fields.length} open={openId === f.id}
                    onOpen={() => setOpenId(f.id)} onClose={() => setOpenId(null)}
                    onChange={u => updateQuestion(f.id, u)} onMove={d => moveQuestion(i, d)}
                    onDuplicate={() => duplicateQuestion(i)} onDelete={() => deleteQuestion(f.id)} />
                ))}

                {/* Add a question */}
                <div style={{ position: 'relative' }}>
                  {!showAddMenu ? (
                    <button onClick={() => setShowAddMenu(true)} style={{ width: '100%', padding: '14px', borderRadius: 14, border: '1.5px dashed var(--line-2)', background: 'var(--surface)', fontSize: 13.5, fontWeight: 700, color: 'var(--navy)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7 }}>
                      <Icon name="plus" size={16} /> {fields.length ? 'Add another question' : 'Add your first question'}
                    </button>
                  ) : (
                    <div className="card" style={{ padding: 14 }}>
                      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 10 }}>
                        <span style={{ fontSize: 13, fontWeight: 800, flex: 1 }}>What kind of answer?</span>
                        <button onClick={() => setShowAddMenu(false)} aria-label="Close" style={{ display: 'flex', padding: 4, background: 'none', cursor: 'pointer' }}><Icon name="x" size={16} /></button>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8 }}>
                        {common.map(t => (
                          <button key={t.type} onClick={() => addQuestion(t.type)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '11px 12px', borderRadius: 11, border: '1px solid var(--line-2)', background: 'var(--surface)', cursor: 'pointer', textAlign: 'left' }}>
                            <span style={{ width: 30, height: 30, borderRadius: 9, background: 'var(--navy-tint)', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}><Icon name={t.icon} size={15} color="var(--navy)" /></span>
                            <span><span style={{ display: 'block', fontSize: 13, fontWeight: 700 }}>{t.label}</span><span style={{ display: 'block', fontSize: 11, color: 'var(--muted)' }}>{t.desc}</span></span>
                          </button>
                        ))}
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10, alignItems: 'center' }}>
                        <span style={{ fontSize: 11.5, color: 'var(--muted)', marginRight: 2 }}>More:</span>
                        {more.map(t => (
                          <button key={t.type} onClick={() => addQuestion(t.type)} title={t.desc} style={{ padding: '5px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600, border: '1px solid var(--line-2)', background: 'var(--surface)', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                            <Icon name={t.icon} size={12} color="var(--muted)" /> {t.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Right: status, settings, preview */}
              <div className="forms-side" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="card" style={{ padding: 16 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <StatusPill live={form.is_active} />
                    <span style={{ fontSize: 12, color: 'var(--muted)' }}>{form.is_active ? 'Members can fill it in' : 'Only admins can see it'}</span>
                  </div>
                  {form.is_active ? (
                    <>
                      {pending !== null && pending > 0 && (
                        <button onClick={() => setConfirmPublish('remind')} className="btn btn-primary btn-block" style={{ marginTop: 12 }}>
                          <Icon name="bell" size={15} color="#fff" /> Remind {pending} who haven’t responded
                        </button>
                      )}
                      {pending === 0 && (
                        <div style={{ marginTop: 12, padding: '8px 10px', borderRadius: 9, background: '#ecfdf5', color: '#047857', fontSize: 12.5, fontWeight: 600 }}>
                          <Icon name="check" size={13} color="#047857" /> Everyone has responded
                        </div>
                      )}
                      <button onClick={() => setConfirmPublish('close')} className="btn btn-ghost btn-block" style={{ marginTop: 8 }}><Icon name="lock" size={15} /> Close form</button>
                      <div style={{ fontSize: 11, color: 'var(--faint)', marginTop: 7, lineHeight: 1.4 }}>
                        People who haven’t responded also get an automatic reminder 1 day and 3 days after publishing (8am–8pm).
                      </div>
                    </>
                  ) : (
                    <>
                      <button onClick={() => setConfirmPublish('publish')} disabled={!!problem} className="btn btn-primary btn-block" style={{ marginTop: 12 }}><Icon name="share" size={15} color="#fff" /> Publish</button>
                      {problem && <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 7 }}>{problem}</div>}
                    </>
                  )}

                  <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <Icon name="users" size={16} color="var(--muted)" />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>Who can fill it in</div>
                        <div style={{ fontSize: 13, fontWeight: 700 }}>{audienceLabel(form.form_audience)} <span className="tnum" style={{ fontWeight: 500, color: 'var(--muted)' }}>· {target}</span></div>
                      </div>
                      <button onClick={() => setShowAudience(true)} className="btn btn-ghost btn-sm" style={{ height: 28 }}>Change</button>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <Icon name="clock" size={16} color="var(--muted)" />
                      <div>
                        <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>Time to fill in</div>
                        <div style={{ fontSize: 13, fontWeight: 700 }}>{fields.length ? fmtEstimate(estimateSeconds(fields)) : '—'}</div>
                      </div>
                    </div>
                  </div>

                  <button onClick={() => askSaveTemplate(form)} disabled={!fields.length || saveState === 'saving'} className="btn btn-ghost btn-sm btn-block" style={{ marginTop: 12 }}
                    title={fields.length ? 'Reuse these questions for future forms' : 'Add questions first'}>
                    <Icon name="star" size={14} /> Save as template
                  </button>
                </div>

                <div>
                  <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: '.04em', textTransform: 'uppercase', color: 'var(--muted)', margin: '2px 4px 8px' }}>What members see</div>
                  <div style={{ borderRadius: 26, border: '7px solid var(--ink)', background: 'var(--bg)', overflow: 'hidden' }}>
                    <div className="slim-scroll" style={{ maxHeight: 460, overflowY: 'auto', padding: '18px 16px' }}>
                      <div style={{ fontSize: 16, fontWeight: 800 }}>{form.title || 'Untitled form'}</div>
                      {form.description && <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4, lineHeight: 1.45 }}>{form.description}</div>}
                      {!fields.length && <div style={{ fontSize: 12, color: 'var(--faint)', marginTop: 14 }}>Your questions will show here.</div>}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 18, marginTop: 16 }}>
                        {fields.map((f, i) => (
                          <div key={f.id} onClick={() => setOpenId(f.id)} style={{ cursor: 'pointer', outline: openId === f.id ? '2px solid var(--navy-tint)' : 'none', outlineOffset: 6, borderRadius: 4 }}>
                            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8, color: f.label ? 'var(--ink)' : 'var(--faint)' }}>
                              {i + 1}. {f.label || 'Untitled question'}{f.required ? <span style={{ color: '#c0392b' }}> *</span> : <span style={{ fontWeight: 500, color: 'var(--faint)', fontSize: 11 }}> (optional)</span>}
                            </div>
                            {f.hint && <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: -4, marginBottom: 8 }}>{f.hint}</div>}
                            <AnswerInput field={f} value={undefined} onChange={() => {}} preview compact />
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--faint)', marginTop: 6, textAlign: 'center' }}>Members answer one question at a time.</div>
                </div>
              </div>
            </div>
          )}
        </div>
      </AdminBody>

      {showAudience && (
        <AudiencePicker value={form.form_audience ?? { type: 'everyone' }} cells={cells} members={members}
          saving={savingAudience} onSave={saveAudience} onClose={() => setShowAudience(false)} />
      )}
      {confirmPublish === 'publish' && (
        <Confirm title="Publish this form?" confirm="Publish & notify" busy={busy} onYes={doPublish} onNo={() => setConfirmPublish(null)}
          body={<><strong>{target}</strong> member{target === 1 ? '' : 's'} ({audienceLabel(form.form_audience).toLowerCase()}) will be able to fill it in and will get a notification and email.</>} />
      )}
      {confirmPublish === 'remind' && (
        <Confirm title="Send a reminder?" confirm="Send reminder" busy={busy} onYes={sendReminder} onNo={() => setConfirmPublish(null)}
          body={<><strong>{pending}</strong> member{pending === 1 ? '' : 's'} who haven’t filled in “{form.title}” will get a notification. People who already responded won’t.</>} />
      )}
      {confirmPublish === 'close' && (
        <Confirm title="Close this form?" confirm="Close form" busy={busy} onYes={doPublish} onNo={() => setConfirmPublish(null)}
          body="Members won’t be able to fill it in any more. Responses you already have stay, and you can publish it again later." />
      )}
      {toastEl}
    </>
  );
}
