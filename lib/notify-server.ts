import { createAdminClient } from '@/lib/supabase-server';
import { sendPushToMembers } from '@/lib/push-server';
import { filterPushRecipients } from '@/lib/notification-prefs-server';

// Notification types shown in the member notification bell (components/member/NotificationBell.tsx)
// and used to route a tap to the right screen (see LINKS in that file).
export type NotificationType =
  | 'session_created' | 'session_live' | 'session_reminder' | 'session_starting'
  | 'form_published' | 'form_reminder'
  | 'learning_published'
  | 'devotion_reminder' | 'devotion_followup'
  | 'goal_reminder' | 'goal_checkin' | 'milestone_overdue'
  | 'profile_incomplete';

interface NotifyOptions {
  type: NotificationType;
  message: string;
  title?: string;
  url?: string;
  referenceId?: string;
}

// Writes one in-app reminder row per member + sends a push to their devices.
// Every member gets the in-app row; the push only goes to members who haven't
// switched that category off in Settings (see lib/notification-prefs.ts).
// Server-only (uses the service-role client to bypass RLS on insert).
export async function notifyMembers(memberIds: string[], opts: NotifyOptions): Promise<{ notified: number }> {
  const ids = Array.from(new Set(memberIds));
  if (ids.length === 0) return { notified: 0 };

  const db = createAdminClient();
  const now = new Date().toISOString();
  await db.from('reminders').insert(ids.map(memberId => ({
    member_id: memberId,
    type: opts.type,
    reference_id: opts.referenceId ?? null,
    message: opts.message,
    scheduled_at: now,
    sent_at: now,
    channel: 'push',
  })));

  const pushIds = await filterPushRecipients(ids, opts.type);
  await sendPushToMembers(pushIds, { title: opts.title ?? 'SODE', body: opts.message, url: opts.url });
  return { notified: ids.length };
}

// Same as notifyMembers, but targets every onboarded member. Used for
// broadcast-style events (new session, new learning content) where there's
// no smaller audience to compute.
export async function notifyAllMembers(opts: NotifyOptions): Promise<{ notified: number }> {
  const db = createAdminClient();
  const { data: members } = await db.from('members').select('id').eq('onboarding_complete', true);
  const ids = ((members ?? []) as { id: string }[]).map(m => m.id);
  if (ids.length === 0) return { notified: 0 };

  const now = new Date().toISOString();
  await db.from('reminders').insert(ids.map(memberId => ({
    member_id: memberId,
    type: opts.type,
    reference_id: opts.referenceId ?? null,
    message: opts.message,
    scheduled_at: now,
    sent_at: now,
    channel: 'push',
  })));

  const pushIds = await filterPushRecipients(ids, opts.type);
  await sendPushToMembers(pushIds, { title: opts.title ?? 'SODE', body: opts.message, url: opts.url });
  return { notified: ids.length };
}
