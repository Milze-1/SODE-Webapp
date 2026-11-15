-- 024: Sessions go live and end on their own (Admin → Attendance)
--
-- ends_at:   when the meeting finishes. At that time a live session is ended
--            automatically (lib/scheduled-jobs.ts → runSessionEnd).
-- auto_live: when true (the default), the session goes live at scheduled_at
--            and ends at ends_at by itself. Off = an admin uses Go Live / End.
-- Both run from the every-minute tick (017_tick_scheduler.sql).

ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS ends_at   timestamptz,
  ADD COLUMN IF NOT EXISTS auto_live boolean NOT NULL DEFAULT true;

ALTER TABLE public.sessions DROP CONSTRAINT IF EXISTS sessions_ends_after_start;
ALTER TABLE public.sessions
  ADD CONSTRAINT sessions_ends_after_start CHECK (ends_at IS NULL OR ends_at > scheduled_at);

CREATE INDEX IF NOT EXISTS idx_sessions_live_ends ON public.sessions (ends_at) WHERE is_live = true;
