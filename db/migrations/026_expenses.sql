-- 026: Finance — running costs and other spending (Admin → Finance)
--
-- One row per amount spent. Recurring costs (hosting, subscriptions) are
-- marked monthly / yearly so the monthly running cost can be estimated.
-- Shown in the full system report (Admin → Reports). Admin-only, through
-- the service-role API (app/api/admin/finance); no member access.

CREATE TABLE IF NOT EXISTS public.expenses (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  spent_on        date NOT NULL DEFAULT current_date,
  category        text NOT NULL,
  description     text NOT NULL,
  amount          numeric(14, 2) NOT NULL CHECK (amount >= 0),
  currency        text NOT NULL DEFAULT 'NGN',
  paid_to         text,
  payment_method  text,
  recurring       text NOT NULL DEFAULT 'none' CHECK (recurring IN ('none', 'monthly', 'yearly')),
  notes           text,
  created_by      uuid REFERENCES auth.users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_expenses_spent_on ON public.expenses (spent_on DESC);

ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
