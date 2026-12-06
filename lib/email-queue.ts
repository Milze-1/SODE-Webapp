import { createAdminClient } from '@/lib/supabase-server';
import { deliverEmail, emailConfigured } from '@/lib/email';

// Sends queued emails (email_queue) a few at a time from the every-minute
// tick, never more than the daily budget in a day (UTC day, like Resend):
//
//   EMAIL_DAILY_LIMIT    emails per 24h (default 100 = Resend free plan;
//                        raise it after upgrading, or set 0 for no cap)
//   EMAIL_DAILY_RESERVE  kept unused as a safety margin (default 5)
//   EMAIL_URGENT_SLOTS   last slots only urgent emails may use (default 10),
//                        so a big newsletter never blocks an invitation
//   EMAIL_PER_MINUTE     sending pace (default 20)
//
// Over the budget nothing is lost: once today's budget is used, nothing more
// goes out until the next day, then the next — tomorrow, the day after, …. Most urgent first,
// then oldest first. Expired ones (expires_at passed) are dropped, not sent late.

type DB = ReturnType<typeof createAdminClient>;

const num = (v: string | undefined, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) && v !== undefined && v !== '' ? n : d;
};

export function emailBudget() {
  const limit = Math.max(0, num(process.env.EMAIL_DAILY_LIMIT, 100));
  return {
    limit,                                                   // 0 = no cap
    reserve: Math.max(0, num(process.env.EMAIL_DAILY_RESERVE, 5)),
    urgentSlots: Math.max(0, num(process.env.EMAIL_URGENT_SLOTS, 10)),
    perMinute: Math.min(60, Math.max(1, num(process.env.EMAIL_PER_MINUTE, 20))),
  };
}

// The budget is per calendar day in UTC — the same day Resend counts — which
// starts at 01:00 in Lagos. Once a day's budget is used, nothing more is sent
// until the next day begins.
const startOfDayUtc = (d = new Date()) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
export const nextDayStart = () => new Date(startOfDayUtc().getTime() + 24 * 3_600_000).toISOString();

export async function sentToday(db: DB): Promise<number> {
  const { count } = await db.from('email_queue').select('id', { count: 'exact', head: true })
    .eq('status', 'sent').gte('sent_at', startOfDayUtc().toISOString());
  return count ?? 0;
}

const RETRY_MIN = [5, 30, 120];
const MAX_ATTEMPTS = 3;

export async function processEmailQueue(): Promise<{ sent: number; failed: number; expired: number; held?: string } | null> {
  const db = createAdminClient();
  const now = new Date().toISOString();

  // Recover rows left 'sending' by a tick that died mid-send
  await db.from('email_queue').update({ status: 'pending' })
    .eq('status', 'sending').lt('send_after', new Date(Date.now() - 10 * 60_000).toISOString());

  // Drop what would now arrive too late
  const { data: expiredRows } = await db.from('email_queue').update({ status: 'expired' })
    .eq('status', 'pending').lt('expires_at', now).select('id');
  const expired = expiredRows?.length ?? 0;

  const { count: waiting } = await db.from('email_queue').select('id', { count: 'exact', head: true })
    .eq('status', 'pending').lte('send_after', now);
  if (!waiting) return expired ? { sent: 0, failed: 0, expired } : null;
  // No Resend key: keep everything waiting rather than "sending" into the void
  if (!emailConfigured()) return { sent: 0, failed: 0, expired, held: 'Resend is not configured (RESEND_API_KEY)' };

  // How many we may still send today. When today's budget is used up,
  // everything — urgent included — waits for tomorrow.
  const b = emailBudget();
  let room = Number.POSITIVE_INFINITY, urgentOnly = false;
  if (b.limit > 0) {
    const used = await sentToday(db);
    const cap = Math.max(0, b.limit - b.reserve);
    room = cap - used;
    if (room <= 0) return { sent: 0, failed: 0, expired, held: `today's budget used (${used}/${cap}) — resumes ${nextDayStart()}` };
    urgentOnly = room <= b.urgentSlots; // the last few of today's slots are kept for urgent emails
  }

  let q = db.from('email_queue').select('id')
    .eq('status', 'pending').lte('send_after', now)
    .order('priority', { ascending: true }).order('created_at', { ascending: true })
    .limit(Math.min(b.perMinute, room));
  if (urgentOnly) q = q.eq('priority', 1);
  const { data: due } = await q;
  if (!due?.length) return { sent: 0, failed: 0, expired, ...(urgentOnly ? { held: 'only urgent slots left today' } : {}) };

  let sent = 0, failed = 0;
  for (const row of due as { id: string }[]) {
    // Claim it; another tick may already have it
    const { data: c } = await db.from('email_queue')
      .update({ status: 'sending', send_after: new Date().toISOString() })
      .eq('id', row.id).eq('status', 'pending')
      .select('id,to_email,subject,html,reply_to,attempts').maybeSingle();
    if (!c) continue;
    const claimed = c as { id: string; to_email: string; subject: string; html: string; reply_to: string | null; attempts: number };

    const r = await deliverEmail({ to: claimed.to_email, subject: claimed.subject, html: claimed.html, replyTo: claimed.reply_to ?? undefined });
    const attempts = (claimed.attempts ?? 0) + 1;

    if (r.ok) {
      sent++;
      await db.from('email_queue').update({ status: 'sent', attempts, sent_at: new Date().toISOString(), last_error: null }).eq('id', claimed.id);
    } else if (r.status === 429 || r.status === 401 || r.status === 403 || /rate limit|quota|daily|too many|api key/i.test(r.error ?? '')) {
      // Resend says slow down / limit reached / key problem: nothing is wrong with
      // this email — put it back and hold everything. Daily quota → until
      // tomorrow; a short rate limit → 10 minutes; key problem → an hour.
      const quota = /quota|daily/i.test(r.error ?? '');
      const until = quota ? nextDayStart()
        : new Date(Date.now() + (r.status === 401 || r.status === 403 ? 60 : 10) * 60_000).toISOString();
      await db.from('email_queue').update({ status: 'pending', last_error: r.error ?? 'rate limited', send_after: until }).eq('id', claimed.id);
      await db.from('email_queue').update({ send_after: until }).eq('status', 'pending').lt('send_after', until);
      return { sent, failed, expired, held: `Resend limit: ${r.error}` };
    } else if (attempts < MAX_ATTEMPTS && !(r.status && r.status >= 400 && r.status < 429 && r.status !== 408)) {
      await db.from('email_queue').update({ status: 'pending', attempts, last_error: r.error ?? null, send_after: new Date(Date.now() + RETRY_MIN[attempts - 1] * 60_000).toISOString() }).eq('id', claimed.id);
    } else {
      // A bad address etc. (4xx) won't get better by retrying
      failed++;
      await db.from('email_queue').update({ status: 'failed', attempts, last_error: r.error ?? null }).eq('id', claimed.id);
    }
    // Resend allows a few requests a second
    await new Promise(res => setTimeout(res, 550));
  }
  return { sent, failed, expired };
}

// Overview for admins (Settings → Email)
export async function emailQueueStats(db: DB) {
  // Before migration 025 the table doesn't exist: say so rather than show zeros
  const probe = await db.from('email_queue').select('id', { count: 'exact', head: true }).limit(1);
  if (probe.error) throw new Error(probe.error.message);
  const b = emailBudget();
  const c = async (status: string) =>
    (await db.from('email_queue').select('id', { count: 'exact', head: true }).eq('status', status)).count ?? 0;
  const [used, pending, failed, recentFailedRes, pendingRows] = await Promise.all([
    sentToday(db), c('pending'), c('failed'),
    db.from('email_queue').select('to_email,subject,last_error,created_at').eq('status', 'failed').order('created_at', { ascending: false }).limit(5),
    db.from('email_queue').select('category,priority').eq('status', 'pending').limit(5000),
  ]);
  const byCategory: Record<string, number> = {};
  for (const r of (pendingRows.data ?? []) as { category: string }[]) byCategory[r.category] = (byCategory[r.category] ?? 0) + 1;
  const perDay = b.limit > 0 ? Math.max(1, b.limit - b.reserve) : null;
  return {
    configured: emailConfigured(),
    limit: b.limit, perDay, reserve: b.reserve,
    sentToday: used, pending, failed,
    resetsAt: nextDayStart(),
    // Extra days needed after today to clear what's waiting, at the daily budget
    daysToClear: perDay ? Math.ceil(Math.max(0, pending - Math.max(0, perDay - used)) / perDay) : 0,
    byCategory,
    recentFailed: recentFailedRes.data ?? [],
  };
}
