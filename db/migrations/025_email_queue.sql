-- 025: Email queue with a daily budget (Resend free plan: 100 emails / day)
--
-- Every email the app sends is queued here (lib/email.ts) and delivered by
-- the every-minute tick (lib/email-queue.ts), never more than
-- EMAIL_DAILY_LIMIT in any rolling 24 hours. Anything over the budget simply
-- waits for the next day. Urgent emails (invitations, welcomes) go first;
-- time-sensitive ones (e.g. a meeting reminder) carry expires_at and are
-- dropped rather than sent late. Service-role only (no policies).

CREATE TABLE IF NOT EXISTS public.email_queue (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  to_email     text NOT NULL,
  subject      text NOT NULL,
  html         text NOT NULL,
  reply_to     text,
  category     text NOT NULL DEFAULT 'general',
  priority     smallint NOT NULL DEFAULT 2,          -- 1 urgent · 2 normal · 3 low
  status       text NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'expired', 'cancelled')),
  attempts     smallint NOT NULL DEFAULT 0,
  last_error   text,
  dedupe_key   text UNIQUE,                          -- same key is only ever queued once
  send_after   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz,
  sent_at      timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Next to send: by priority, then oldest first
CREATE INDEX IF NOT EXISTS idx_email_queue_due
  ON public.email_queue (priority, created_at)
  WHERE status = 'pending';
-- The rolling 24-hour count
CREATE INDEX IF NOT EXISTS idx_email_queue_sent_at
  ON public.email_queue (sent_at)
  WHERE status = 'sent';

ALTER TABLE public.email_queue ENABLE ROW LEVEL SECURITY;
