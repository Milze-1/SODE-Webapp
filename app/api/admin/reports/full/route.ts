import { requireAdmin } from '@/lib/admin-auth';
import { buildFullReport } from '@/lib/full-report';
import { reportToDocx, reportToPdf } from '@/lib/report-documents';

// GET /api/admin/reports/full?from=YYYY-MM-DD&to=YYYY-MM-DD&format=pdf|docx&label=…
// The full system report for any period, as a Word document or a PDF.
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: Request) {
  const a = await requireAdmin();
  if (!a.ok) return a.response;

  const q = new URL(request.url).searchParams;
  const from = q.get('from') ?? '', to = q.get('to') ?? '';
  const format = q.get('format') === 'docx' ? 'docx' : 'pdf';
  if (!DATE.test(from) || !DATE.test(to)) return Response.json({ error: 'Choose a start and end date.' }, { status: 400 });
  if (from > to) return Response.json({ error: 'The start date is after the end date.' }, { status: 400 });

  const fmt = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const label = (q.get('label') || `${fmt(from)} – ${fmt(to)}`).slice(0, 80);

  try {
    const report = await buildFullReport(from, to, label);
    const file = format === 'docx' ? await reportToDocx(report) : await reportToPdf(report);
    const name = `SODE-Full-Report_${from}_to_${to}.${format}`;
    return new Response(new Uint8Array(file), {
      headers: {
        'Content-Type': format === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/pdf',
        'Content-Disposition': `attachment; filename="${name}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (e) {
    console.error('[reports/full] failed:', (e as Error).message);
    return Response.json({ error: `Could not build the report: ${(e as Error).message}` }, { status: 500 });
  }
}
