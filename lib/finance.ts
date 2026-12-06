// Finance (Admin → Finance): spending records, shared by the page, the API
// and the full report. Client-safe.

export const EXPENSE_CATEGORIES = [
  'Hosting & software',
  'Venue',
  'Refreshments',
  'Printing & materials',
  'Transport & logistics',
  'Equipment',
  'Speakers & honorarium',
  'Marketing & media',
  'Welfare & gifts',
  'Other',
] as const;

export const PAYMENT_METHODS = ['Bank transfer', 'Card', 'Cash', 'Other'] as const;

export type Recurring = 'none' | 'monthly' | 'yearly';

export interface Expense {
  id: string;
  spent_on: string;          // YYYY-MM-DD
  category: string;
  description: string;
  amount: number;
  currency: string;
  paid_to: string | null;
  payment_method: string | null;
  recurring: Recurring;
  notes: string | null;
  created_at: string;
}

export function money(amount: number, currency = 'NGN', symbol = true): string {
  const n = amount.toLocaleString('en-NG', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  if (currency === 'NGN') return symbol ? `₦${n}` : `NGN ${n}`;
  return `${currency} ${n}`;
}

type RecurringFields = Pick<Expense, 'amount' | 'recurring' | 'currency' | 'category' | 'description' | 'paid_to' | 'spent_on'>;

// The recurring costs, one per item (a monthly bill recorded every month is
// counted once, at its latest amount)
export function recurringItems<T extends RecurringFields>(items: T[]): T[] {
  const latest = new Map<string, T>();
  for (const e of items) {
    if (e.recurring === 'none') continue;
    const key = [e.category, e.description.trim().toLowerCase(), (e.paid_to ?? '').trim().toLowerCase(), e.recurring, e.currency].join('|');
    const cur = latest.get(key);
    if (!cur || e.spent_on > cur.spent_on) latest.set(key, e);
  }
  return Array.from(latest.values());
}

// Estimated running cost per month (yearly items spread over 12 months)
export function monthlyRunningCost(items: RecurringFields[], currency = 'NGN'): number {
  return recurringItems(items).filter(e => e.currency === currency).reduce((s, e) =>
    s + (e.recurring === 'monthly' ? Number(e.amount) : Number(e.amount) / 12), 0);
}
