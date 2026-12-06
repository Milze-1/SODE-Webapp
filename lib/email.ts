// Email for the app. Everything goes through a queue (email_queue, see
// lib/email-queue.ts) that sends at most EMAIL_DAILY_LIMIT emails in any
// 24 hours — the Resend free plan allows 100/day. Over the budget, emails
// wait and go out the next day(s). Urgent ones go first; time-sensitive
// ones can expire instead of arriving late. Server-only.

import { createAdminClient } from '@/lib/supabase-server';

export interface EmailPayload {
  to: string | string[];
  subject: string;
  html: string;
  replyTo?: string;
}

export interface EmailResult {
  ok: boolean;
  channel: 'email' | 'console' | 'queue';
  error?: string;
  /** How many emails were queued (one per recipient) */
  queued?: number;
}

export type EmailPriority = 'urgent' | 'normal' | 'low';

export interface EmailOptions {
  /** urgent: invitations, welcomes, account emails · normal: new forms, meeting reminders · low: nudges */
  priority?: EmailPriority;
  /** What it is, for the admin overview (e.g. "form", "session_reminder") */
  category?: string;
  /** Don't send after this time — e.g. a meeting reminder once the meeting has started */
  expiresAt?: Date | string | null;
  /** The same key is only ever queued once (avoid double sends) */
  dedupeKey?: string;
}

export const PRIORITY_RANK: Record<EmailPriority, number> = { urgent: 1, normal: 2, low: 3 };

const FROM = () => `SODE <${process.env.SODE_FROM_EMAIL ?? 'onboarding@resend.dev'}>`;
export const emailConfigured = () => {
  const key = process.env.RESEND_API_KEY;
  return !!key && key !== 'your_resend_api_key_here';
};

// ── Actually send one email through Resend (used by the queue) ─────────────
export async function deliverEmail(payload: EmailPayload): Promise<EmailResult & { status?: number }> {
  if (!emailConfigured()) {
    const recipients = Array.isArray(payload.to) ? payload.to.join(', ') : payload.to;
    console.log(`[email] Resend not configured — would send "${payload.subject}" to ${recipients}`);
    return { ok: true, channel: 'console' };
  }
  try {
    const { Resend } = await import('resend');
    const resend = new Resend(process.env.RESEND_API_KEY);
    const recipients = Array.isArray(payload.to) ? payload.to : [payload.to];
    const { error } = await resend.emails.send({
      from: FROM(),
      to: recipients,
      subject: payload.subject,
      html: payload.html,
      ...(payload.replyTo ? { replyTo: payload.replyTo } : {}),
    });
    if (error) {
      console.error(`[email] Resend error for "${payload.subject}":`, error);
      const e = error as { message: string; statusCode?: number; name?: string };
      return { ok: false, channel: 'email', error: `${e.name ? e.name + ': ' : ''}${e.message}`, status: e.statusCode };
    }
    return { ok: true, channel: 'email' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[email] Unexpected error for "${payload.subject}":`, msg);
    return { ok: false, channel: 'email', error: msg };
  }
}

// ── Queue ──────────────────────────────────────────────────────────────────
interface QueueRow {
  to_email: string; subject: string; html: string; reply_to: string | null;
  category: string; priority: number; expires_at: string | null; dedupe_key: string | null;
}

// Returns how many were queued, or null when the queue table isn't there yet
async function enqueue(rows: QueueRow[]): Promise<number | null> {
  if (!rows.length) return 0;
  const db = createAdminClient();
  let queued = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500);
    const { data, error } = await db.from('email_queue')
      .upsert(chunk, { onConflict: 'dedupe_key', ignoreDuplicates: true })
      .select('id');
    if (error) {
      // Table missing (migration 025 not run yet): fall back to sending directly
      if (/email_queue|relation|schema cache/i.test(error.message)) return null;
      throw new Error(`[email] queue insert failed: ${error.message}`);
    }
    queued += data?.length ?? 0;
  }
  return queued;
}

const toRow = (to: string, subject: string, html: string, o: EmailOptions, replyTo?: string, keySuffix?: string): QueueRow => ({
  to_email: to.trim(),
  subject,
  html,
  reply_to: replyTo ?? null,
  category: o.category ?? 'general',
  priority: PRIORITY_RANK[o.priority ?? 'normal'],
  expires_at: o.expiresAt ? new Date(o.expiresAt).toISOString() : null,
  dedupe_key: o.dedupeKey ? `${o.dedupeKey}${keySuffix ? `:${keySuffix}` : ''}` : null,
});

const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());

/** Queue an email (one per recipient). It goes out within a minute if today's budget allows. */
export async function sendEmail(payload: EmailPayload, opts: EmailOptions = {}): Promise<EmailResult> {
  const recipients = (Array.isArray(payload.to) ? payload.to : [payload.to]).filter(validEmail);
  if (!recipients.length) return { ok: false, channel: 'queue', error: 'No valid email address' };
  try {
    const queued = await enqueue(recipients.map(to =>
      toRow(to, payload.subject, payload.html, opts, payload.replyTo, recipients.length > 1 ? to.toLowerCase() : undefined)));
    if (queued === null) return deliverEmail(payload); // before migration 025
    return { ok: true, channel: 'queue', queued };
  } catch (err) {
    return { ok: false, channel: 'queue', error: (err as Error).message };
  }
}

/** Queue a personalised email to many people. Over today's budget, the rest go out on the next days. */
export async function sendBulkEmail(
  recipients: { name: string; email: string }[],
  subject: string,
  buildHtml: (r: { name: string; email: string }) => string,
  opts: EmailOptions | number = {},
): Promise<{ sent: number; failed: number; queued: number }> {
  const o: EmailOptions = typeof opts === 'number' ? {} : opts; // (older callers passed a delay in ms)
  const list = recipients.filter(r => r.email && validEmail(r.email));
  try {
    const queued = await enqueue(list.map(r => toRow(r.email, subject, buildHtml(r), o, undefined, r.email.toLowerCase())));
    if (queued !== null) return { sent: queued, failed: 0, queued };
  } catch (err) {
    console.error((err as Error).message);
    return { sent: 0, failed: list.length, queued: 0 };
  }
  // Before migration 025: send directly, as before
  let sent = 0, failed = 0;
  for (const r of list) {
    const result = await deliverEmail({ to: r.email, subject, html: buildHtml(r) });
    if (result.ok) sent++; else failed++;
    await new Promise(res => setTimeout(res, 600));
  }
  return { sent, failed, queued: 0 };
}

// ─── Shared email templates ────────────────────────────────────────────────────

export function emailWrapper(content: string): string {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'https://thesode.org';
  return `
    <div style="font-family:sans-serif;background:#f5f5f7;padding:32px 16px;min-height:100vh;">
      <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 2px 16px rgba(0,0,0,.08);">
        <div style="background:#1a1a2e;padding:24px 28px;">
          <p style="color:#fff;font-size:18px;font-weight:800;margin:0;letter-spacing:-.3px;">School of Daniels &amp; Esthers</p>
          <p style="color:rgba(255,255,255,.55);font-size:12px;margin:4px 0 0;">Growth Platform</p>
        </div>
        <div style="padding:28px 28px 24px;">
          ${content}
        </div>
        <div style="padding:16px 28px;border-top:1px solid #f0f0f0;background:#fafafa;">
          <p style="color:#9ca3af;font-size:11px;margin:0;line-height:1.5;">
            School of Daniels &amp; Esthers · Dominion City, Victoria Island, Lagos<br>
            <a href="${appUrl}" style="color:#9ca3af;">thesode.org</a>
          </p>
        </div>
      </div>
    </div>
  `;
}

export function ctaButton(label: string, href: string): string {
  return `<a href="${href}" style="display:inline-block;background:#1a1a2e;color:#fff;text-decoration:none;padding:12px 22px;border-radius:9px;font-size:14px;font-weight:700;margin-top:16px;">${label} →</a>`;
}
