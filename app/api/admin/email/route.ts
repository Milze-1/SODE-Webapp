import { requireAdmin } from '@/lib/admin-auth';
import { emailQueueStats } from '@/lib/email-queue';

export const dynamic = 'force-dynamic';

// GET → today's email budget and the queue (Admin → Settings → Email)
export async function GET() {
  const a = await requireAdmin();
  if (!a.ok) return a.response;
  try {
    return Response.json(await emailQueueStats(a.db));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
