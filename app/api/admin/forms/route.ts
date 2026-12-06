import { requireAdmin } from '@/lib/admin-auth';
import { FORM_TEMPLATES, SAVED_TEMPLATES_KEY, templateFields, templateFromForm, type FormTemplate } from '@/lib/form-templates';
import { estimateSeconds, fieldToRow, rowToField, type FormField } from '@/lib/form-fields';
import { pendingMemberIds, sendFormReminder } from '@/lib/form-reminders';
import { claimRun } from '@/lib/job-runs';
import type { FormAudience } from '@/lib/forms-audience';

export const dynamic = 'force-dynamic';

const FORM_COLUMNS = 'id,title,description,is_active,created_at,form_audience,estimated_seconds';
type DB = Extract<Awaited<ReturnType<typeof requireAdmin>>, { ok: true }>['db'];

// Templates admins saved from their own forms ("Your templates")
async function savedTemplates(db: DB): Promise<FormTemplate[]> {
  const { data } = await db.from('app_settings').select('value').eq('key', SAVED_TEMPLATES_KEY).maybeSingle();
  const v = (data as { value?: unknown } | null)?.value;
  return Array.isArray(v) ? (v as FormTemplate[]) : [];
}
async function writeSavedTemplates(db: DB, list: FormTemplate[], userId: string) {
  return db.from('app_settings').upsert({ key: SAVED_TEMPLATES_KEY, value: list, updated_at: new Date().toISOString(), updated_by: userId });
}

async function formFields(db: DB, id: string): Promise<FormField[]> {
  const { data } = await db.from('form_fields').select('id,label,field_type,options,required,sort_order').eq('form_id', id).order('sort_order');
  return ((data ?? []) as Parameters<typeof rowToField>[0][]).map(rowToField);
}

// GET                → { templates } saved templates, newest first
// GET ?pending=<id>  → { pending } how many members haven't filled the form in
export async function GET(request: Request) {
  const a = await requireAdmin();
  if (!a.ok) return a.response;
  const pendingFor = new URL(request.url).searchParams.get('pending');
  if (pendingFor) {
    const { data: f } = await a.db.from('forms').select('id,form_audience').eq('id', pendingFor).maybeSingle();
    if (!f) return Response.json({ error: 'Form not found' }, { status: 404 });
    return Response.json({ pending: (await pendingMemberIds(a.db, f as { id: string; form_audience: FormAudience | null })).length });
  }
  return Response.json({ templates: await savedTemplates(a.db) });
}

// POST { action: 'create', template?: key }          → new draft (blank, ready-made or saved template)
// POST { action: 'duplicate', id }                   → copy of a form and its questions, as a draft
// POST { action: 'save_template', id, title? }       → save a form's questions as a reusable template
export async function POST(request: Request) {
  const a = await requireAdmin();
  if (!a.ok) return a.response;
  const body = await request.json().catch(() => ({})) as { action?: string; template?: string; id?: string; title?: string };

  // Nudge everyone who hasn't responded yet (at most once per form every 6 hours)
  if (body.action === 'remind') {
    if (!body.id) return Response.json({ error: 'id required' }, { status: 400 });
    const { data: f } = await a.db.from('forms').select('id,title,form_audience,is_active').eq('id', body.id).maybeSingle();
    const form = f as { id: string; title: string; form_audience: FormAudience | null; is_active: boolean } | null;
    if (!form) return Response.json({ error: 'Form not found' }, { status: 404 });
    if (!form.is_active) return Response.json({ error: 'Publish the form before sending reminders.' }, { status: 400 });
    if (!(await claimRun('form_reminder_manual', `${form.id}:${Math.floor(Date.now() / (6 * 3_600_000))}`))) {
      return Response.json({ error: 'A reminder for this form went out in the last few hours — try again later.' }, { status: 429 });
    }
    return Response.json({ reminded: await sendFormReminder(a.db, form) });
  }

  if (body.action === 'save_template') {
    if (!body.id) return Response.json({ error: 'id required' }, { status: 400 });
    const [{ data: src }, fields, list] = await Promise.all([
      a.db.from('forms').select('title,description').eq('id', body.id).maybeSingle(),
      formFields(a.db, body.id),
      savedTemplates(a.db),
    ]);
    if (!src) return Response.json({ error: 'Form not found' }, { status: 404 });
    if (!fields.length) return Response.json({ error: 'Add at least one question before saving it as a template.' }, { status: 400 });
    const s = src as { title: string; description: string | null };
    const t = templateFromForm(body.title?.trim() || s.title, s.description, fields);
    const { error } = await writeSavedTemplates(a.db, [t, ...list].slice(0, 100), a.userId);
    if (error) return Response.json({ error: error.message }, { status: 500 });
    return Response.json({ template: t });
  }

  let title = 'Untitled form', description: string | null = null, fields: FormField[] = [], audience: unknown = undefined;

  if (body.action === 'create') {
    let t: FormTemplate | undefined;
    if (body.template) {
      t = FORM_TEMPLATES.find(x => x.key === body.template) ?? (await savedTemplates(a.db)).find(x => x.key === body.template);
      if (!t) return Response.json({ error: 'That template no longer exists' }, { status: 400 });
    }
    if (t) { title = t.title; description = t.description || null; fields = templateFields(t); }
  } else if (body.action === 'duplicate' && body.id) {
    const [{ data: src }, srcFields] = await Promise.all([
      a.db.from('forms').select('title,description,form_audience').eq('id', body.id).maybeSingle(),
      formFields(a.db, body.id),
    ]);
    if (!src) return Response.json({ error: 'Form not found' }, { status: 404 });
    const s = src as { title: string; description: string | null; form_audience: unknown };
    title = `${s.title} (copy)`; description = s.description; audience = s.form_audience;
    fields = srcFields.map(f => ({ ...f, id: crypto.randomUUID() }));
  } else {
    return Response.json({ error: 'Unknown action' }, { status: 400 });
  }

  const { data: form, error } = await a.db.from('forms').insert({
    title, description, is_active: false,
    estimated_seconds: fields.length ? estimateSeconds(fields) : null,
    ...(audience ? { form_audience: audience } : {}),
  }).select(FORM_COLUMNS).single();
  if (error || !form) return Response.json({ error: error?.message ?? 'Could not create the form' }, { status: 500 });

  if (fields.length) {
    const { error: fe } = await a.db.from('form_fields').insert(fields.map((f, i) => fieldToRow(f, (form as { id: string }).id, i)));
    if (fe) return Response.json({ error: fe.message }, { status: 500 });
  }
  return Response.json({ form: { ...form, response_count: 0 } });
}

// DELETE { id }            → the form, its questions and its responses
// DELETE { template_key }  → a saved template (forms made from it are kept)
export async function DELETE(request: Request) {
  const a = await requireAdmin();
  if (!a.ok) return a.response;
  const { id, template_key } = await request.json().catch(() => ({})) as { id?: string; template_key?: string };
  if (template_key) {
    const list = await savedTemplates(a.db);
    const { error } = await writeSavedTemplates(a.db, list.filter(t => t.key !== template_key), a.userId);
    if (error) return Response.json({ error: error.message }, { status: 500 });
    return Response.json({ ok: true });
  }
  if (!id) return Response.json({ error: 'id required' }, { status: 400 });
  const { error } = await a.db.from('forms').delete().eq('id', id);
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ ok: true });
}
