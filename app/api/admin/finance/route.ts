import { requireAdmin } from '@/lib/admin-auth';
import { EXPENSE_CATEGORIES, type Expense } from '@/lib/finance';

export const dynamic = 'force-dynamic';

const COLUMNS = 'id,spent_on,category,description,amount,currency,paid_to,payment_method,recurring,notes,created_at';

// GET ?from=YYYY-MM-DD&to=YYYY-MM-DD → { expenses } (newest first; no dates = all)
export async function GET(request: Request) {
  const a = await requireAdmin();
  if (!a.ok) return a.response;
  const q = new URL(request.url).searchParams;
  let query = a.db.from('expenses').select(COLUMNS).order('spent_on', { ascending: false }).order('created_at', { ascending: false }).limit(5000);
  if (q.get('from')) query = query.gte('spent_on', q.get('from')!);
  if (q.get('to')) query = query.lte('spent_on', q.get('to')!);
  const { data, error } = await query;
  if (error) return Response.json({ error: error.message, missing: /expenses/.test(error.message) }, { status: 500 });
  return Response.json({ expenses: ((data ?? []) as Expense[]).map(e => ({ ...e, amount: Number(e.amount) })) });
}

function clean(body: Partial<Expense>): { row?: Record<string, unknown>; error?: string } {
  const amount = Number(body.amount);
  if (!body.description?.trim()) return { error: 'Add a short description.' };
  if (!Number.isFinite(amount) || amount < 0) return { error: 'Enter a valid amount.' };
  if (!body.spent_on || !/^\d{4}-\d{2}-\d{2}$/.test(body.spent_on)) return { error: 'Choose a date.' };
  const category = (EXPENSE_CATEGORIES as readonly string[]).includes(body.category ?? '') ? body.category : 'Other';
  return {
    row: {
      spent_on: body.spent_on,
      category,
      description: body.description.trim().slice(0, 300),
      amount: Math.round(amount * 100) / 100,
      currency: (body.currency ?? 'NGN').toUpperCase().slice(0, 3),
      paid_to: body.paid_to?.trim() || null,
      payment_method: body.payment_method?.trim() || null,
      recurring: body.recurring === 'monthly' || body.recurring === 'yearly' ? body.recurring : 'none',
      notes: body.notes?.trim() || null,
    },
  };
}

// POST { ...expense } → add · PATCH { id, ...expense } → edit
export async function POST(request: Request) {
  const a = await requireAdmin();
  if (!a.ok) return a.response;
  const { row, error } = clean(await request.json().catch(() => ({})));
  if (!row) return Response.json({ error }, { status: 400 });
  const { data, error: e } = await a.db.from('expenses').insert({ ...row, created_by: a.userId }).select(COLUMNS).single();
  if (e) return Response.json({ error: e.message }, { status: 500 });
  return Response.json({ expense: { ...data, amount: Number((data as Expense).amount) } });
}

export async function PATCH(request: Request) {
  const a = await requireAdmin();
  if (!a.ok) return a.response;
  const body = await request.json().catch(() => ({})) as Partial<Expense>;
  if (!body.id) return Response.json({ error: 'id required' }, { status: 400 });
  const { row, error } = clean(body);
  if (!row) return Response.json({ error }, { status: 400 });
  const { data, error: e } = await a.db.from('expenses').update({ ...row, updated_at: new Date().toISOString() }).eq('id', body.id).select(COLUMNS).single();
  if (e) return Response.json({ error: e.message }, { status: 500 });
  return Response.json({ expense: { ...data, amount: Number((data as Expense).amount) } });
}

// DELETE { id }
export async function DELETE(request: Request) {
  const a = await requireAdmin();
  if (!a.ok) return a.response;
  const { id } = await request.json().catch(() => ({})) as { id?: string };
  if (!id) return Response.json({ error: 'id required' }, { status: 400 });
  const { error } = await a.db.from('expenses').delete().eq('id', id);
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ ok: true });
}
