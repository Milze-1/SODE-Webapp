'use client';
import { useEffect, useState } from 'react';
import { Icon } from '@/components/sode/icons';
import { Panel } from '@/components/admin/chrome';

// Admin → Settings: how much of today's email allowance is used and what's
// waiting for the next days (lib/email-queue.ts).

interface Stats {
  configured: boolean; limit: number; perDay: number | null;
  sentToday: number; pending: number; failed: number; resetsAt: string; daysToClear: number;
  byCategory: Record<string, number>;
  recentFailed: { to_email: string; subject: string; last_error: string | null; created_at: string }[];
  error?: string;
}

const CATEGORY: Record<string, string> = {
  form: 'New forms', session_reminder: 'Meeting reminders', goal_reminder: 'Goal reminders', milestone: 'Overdue milestones',
  community_goal: 'Community goals', invitation: 'Invitations', welcome: 'Welcomes', account: 'Account', admin_access: 'Admin access',
  mentor: 'Mentor emails', referral: 'Referrals', test: 'Test emails', general: 'Other',
};

export default function EmailBudgetCard() {
  const [s, setS] = useState<Stats | null>(null);
  const [failedOpen, setFailedOpen] = useState(false);

  useEffect(() => {
    const load = () => fetch('/api/admin/email').then(r => r.json()).then(setS).catch(() => {});
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, []);

  if (!s) return <Panel title="Email sending"><div style={{ fontSize: 12.5, color: 'var(--muted)' }}>Loading…</div></Panel>;
  if (s.error) return (
    <Panel title="Email sending">
      <div style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.5 }}>
        The email queue isn’t set up yet — run <code>db/migrations/025_email_queue.sql</code> in Supabase. Until then emails are sent straight away, without the daily limit.
      </div>
    </Panel>
  );

  const cap = s.perDay ?? 0;
  const pct = cap ? Math.min(100, Math.round((s.sentToday / cap) * 100)) : 0;
  const full = cap > 0 && s.sentToday >= cap;
  const resets = new Date(s.resetsAt).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  const cats = Object.entries(s.byCategory).sort((a, b) => b[1] - a[1]);

  return (
    <Panel title="Email sending">
      {!s.configured && (
        <div style={{ marginBottom: 12, padding: '8px 10px', borderRadius: 9, background: '#fef2f2', color: '#991b1b', fontSize: 12.5 }}>
          Resend isn’t set up (RESEND_API_KEY), so emails wait in the queue.
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
        <span className="tnum" style={{ fontSize: 26, fontWeight: 800, lineHeight: 1 }}>{s.sentToday}</span>
        <span style={{ fontSize: 13, color: 'var(--muted)', fontWeight: 600 }}>{cap ? `of ${cap} sent today` : 'sent today · no daily limit'}</span>
      </div>
      {cap > 0 && (
        <div style={{ height: 8, borderRadius: 999, background: 'var(--bg)', overflow: 'hidden', marginTop: 10 }}>
          <div style={{ height: '100%', width: '100%', transformOrigin: 'left', transform: `scaleX(${pct / 100})`, borderRadius: 999, background: full ? '#d97706' : 'var(--navy)' }} />
        </div>
      )}
      <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 8, lineHeight: 1.5 }}>
        {full
          ? <>Today’s allowance is used — nothing more goes out until <strong>{resets}</strong>.</>
          : cap ? <>Allowance resets {resets} (midnight UTC).</> : null}
      </div>

      <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Icon name="clock" size={16} color="var(--muted)" />
          <span style={{ flex: 1, fontSize: 13 }}>
            <strong className="tnum">{s.pending}</strong> waiting
            {s.pending > 0 && cap > 0 && (
              <span style={{ color: 'var(--muted)' }}> · {s.daysToClear === 0 ? 'go out today' : `about ${s.daysToClear} more day${s.daysToClear === 1 ? '' : 's'}`}</span>
            )}
          </span>
        </div>
        {cats.length > 0 && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginLeft: 26 }}>
            {cats.map(([k, n]) => (
              <span key={k} style={{ fontSize: 11.5, padding: '2px 8px', borderRadius: 999, background: 'var(--bg)', color: 'var(--ink-2)' }}>{CATEGORY[k] ?? k} · {n}</span>
            ))}
          </div>
        )}
        {s.failed > 0 && (
          <div>
            <button onClick={() => setFailedOpen(o => !o)} style={{ display: 'flex', alignItems: 'center', gap: 10, background: 'none', cursor: 'pointer', padding: 0, fontSize: 13, color: '#b91c1c' }}>
              <Icon name="alertcircle" size={16} color="#b91c1c" /> <strong className="tnum">{s.failed}</strong>&nbsp;couldn’t be delivered {failedOpen ? '▴' : '▾'}
            </button>
            {failedOpen && (
              <div style={{ marginTop: 6, marginLeft: 26, display: 'flex', flexDirection: 'column', gap: 5 }}>
                {s.recentFailed.map((f, i) => (
                  <div key={i} style={{ fontSize: 11.5, color: 'var(--muted)', lineHeight: 1.4 }}>
                    <strong style={{ color: 'var(--ink-2)' }}>{f.to_email}</strong> — {f.subject}<br />{f.last_error}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div style={{ fontSize: 11, color: 'var(--faint)', marginTop: 12, lineHeight: 1.45 }}>
        Urgent emails (invitations, welcomes) go first, then new forms and meeting reminders, then other reminders. Reminders that would arrive too late are skipped.
      </div>
    </Panel>
  );
}
