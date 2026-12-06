import { createAdminClient } from '@/lib/supabase-server';
import { notifyMembers } from '@/lib/notify-server';
import { claimRun } from '@/lib/job-runs';
import { lagosClock } from '@/lib/lagos-time';
import type { FormAudience } from '@/lib/forms-audience';

// Reminders for live forms: nudge the members a form is for who haven't
// filled it in yet. Automatic: once a day after publishing and once more
// three days after (lib/scheduled-jobs.ts runs this every minute; each step
// sends once). Admins can also send one from the form editor.

type DB = ReturnType<typeof createAdminClient>;

interface LiveForm { id: string; title: string; form_audience: FormAudience | null; close_at: string | null }

const STEPS = [
  { n: 1, afterHours: 24 },
  { n: 2, afterHours: 72 },
];
const QUIET = { from: 8, to: 20 }; // Lagos hours when reminders may go out

// Members the form is for (onboarded, matching its audience)
async function audienceMemberIds(db: DB, a: FormAudience | null): Promise<string[]> {
  const aud = a ?? { type: 'everyone' };
  let q = db.from('members').select('id').eq('onboarding_complete', true);
  if (aud.type === 'pillar') { if (!aud.pillars.length) return []; q = q.in('pillar', aud.pillars); }
  else if (aud.type === 'life_stage') { if (!aud.stages.length) return []; q = q.in('life_stage', aud.stages); }
  else if (aud.type === 'specific') { if (!aud.member_ids.length) return []; q = q.in('id', aud.member_ids); }
  else if (aud.type === 'cell') {
    if (!aud.cell_id) return [];
    const { data: cm } = await db.from('cell_members').select('member_id').eq('cell_id', aud.cell_id);
    const ids = ((cm ?? []) as { member_id: string }[]).map(r => r.member_id);
    if (!ids.length) return [];
    q = q.in('id', ids);
  }
  const { data } = await q;
  return ((data ?? []) as { id: string }[]).map(r => r.id);
}

// Who still needs to fill this form in
export async function pendingMemberIds(db: DB, form: Pick<LiveForm, 'id' | 'form_audience'>): Promise<string[]> {
  const [ids, { data: done }] = await Promise.all([
    audienceMemberIds(db, form.form_audience),
    db.from('form_responses').select('member_id').eq('form_id', form.id).limit(10000),
  ]);
  const responded = new Set(((done ?? []) as { member_id: string }[]).map(r => r.member_id));
  return ids.filter(id => !responded.has(id));
}

export async function sendFormReminder(db: DB, form: Pick<LiveForm, 'id' | 'title' | 'form_audience'>, final = false): Promise<number> {
  const ids = await pendingMemberIds(db, form);
  if (!ids.length) return 0;
  await notifyMembers(ids, {
    type: 'form_reminder',
    title: final ? `Last reminder: ${form.title}` : `Reminder: ${form.title}`,
    message: final
      ? `We’d still love to hear from you — “${form.title}” takes less than a minute.`
      : `“${form.title}” is still waiting for you — it only takes a minute.`,
    url: `/member/forms/${form.id}`,
    referenceId: form.id,
  });
  return ids.length;
}

// When a form (last) went out: its latest "new form" notification, so a form
// that's closed and published again gets a fresh set of reminders
async function publishedAt(db: DB, formId: string): Promise<Date | null> {
  const { data } = await db.from('reminders').select('scheduled_at')
    .eq('type', 'form_published').eq('reference_id', formId)
    .order('scheduled_at', { ascending: false }).limit(1).maybeSingle();
  const t = (data as { scheduled_at?: string } | null)?.scheduled_at;
  return t ? new Date(t) : null;
}

export async function runFormReminders(now = new Date()): Promise<{ form: string; step: number; sent: number }[]> {
  const hour = Math.floor(lagosClock(now).minutes / 60);
  if (hour < QUIET.from || hour >= QUIET.to) return [];

  const db = createAdminClient();
  const { data } = await db.from('forms').select('id,title,form_audience,close_at').eq('is_active', true);
  const out: { form: string; step: number; sent: number }[] = [];

  for (const f of (data ?? []) as LiveForm[]) {
    if (f.close_at && new Date(f.close_at) <= now) continue;
    const pub = await publishedAt(db, f.id);
    if (!pub) continue;
    for (const s of STEPS) {
      const due = pub.getTime() + s.afterHours * 3_600_000;
      // Due, and not more than a day late (a form re-published later starts fresh)
      if (now.getTime() < due || now.getTime() > due + 24 * 3_600_000) continue;
      if (!(await claimRun('form_reminder', `${f.id}:${pub.toISOString()}:${s.n}`))) continue;
      out.push({ form: f.id, step: s.n, sent: await sendFormReminder(db, f, s.n === STEPS.length) });
    }
  }
  return out;
}
