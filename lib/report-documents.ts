import {
  AlignmentType, BorderStyle, Document, Footer, HeadingLevel, Packer, PageNumber, Paragraph, ShadingType,
  Table, TableCell, TableRow, TextRun, WidthType,
} from 'docx';
import { ChartRun } from 'docx/charts';
import type { FullReport, ReportSection, ReportTable } from '@/lib/full-report';
import { CHART_COLORS, CHART_NAVY, chartToSvg, type ReportChart } from '@/lib/report-charts';

// Turns a FullReport (lib/full-report.ts) into a Word document or a PDF.
// Both follow the same layout: cover block, contents, then each section's
// headline figures and tables. Server-only.

const NAVY = '1A1A2E';
const MUTED = '6B7280';
const LINE = 'E5E7EB';
const ZEBRA = 'F7F7FA';
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));
// Counts, percentages and money line up on the right
const numeric = (v: unknown) => typeof v === 'number' || /^(₦|NGN |USD |GBP |EUR )?[\d,.]+%?$/.test(str(v).trim());
const rightCols = (rows: (string | number)[][], cols: number) =>
  Array.from({ length: cols }, (_, i) => i > 0 && rows.length > 0 && rows.every(r => r[i] === '—' || r[i] === '' || numeric(r[i])) && rows.some(r => numeric(r[i])));

// ── Word (.docx) ──────────────────────────────────────────────────────────
const CONTENT_WIDTH = 9360; // A4 with 1" margins, in twentieths of a point

function docxTable(columns: string[], rows: (string | number)[][], widths?: number[], keyValue = false): Table {
  const w = widths && widths.length === columns.length ? widths : columns.map(() => 1);
  const sum = w.reduce((s, x) => s + x, 0);
  const cols = w.map(x => Math.floor((x / sum) * CONTENT_WIDTH));
  const border = { style: BorderStyle.SINGLE, size: 4, color: LINE };
  const right = keyValue ? columns.map(() => false) : rightCols(rows, columns.length);
  const cell = (text: string, i: number, head: boolean, zebra: boolean) => new TableCell({
    width: { size: cols[i], type: WidthType.DXA },
    shading: head ? { type: ShadingType.CLEAR, color: 'auto', fill: NAVY } : zebra ? { type: ShadingType.CLEAR, color: 'auto', fill: ZEBRA } : undefined,
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    borders: { top: border, bottom: border, left: border, right: border },
    children: [new Paragraph({
      alignment: right[i] ? AlignmentType.RIGHT : AlignmentType.LEFT,
      children: [new TextRun({ text, bold: head || (keyValue && i === 1), color: head ? 'FFFFFF' : '111827', size: 18 })],
    })],
  });
  return new Table({
    width: { size: CONTENT_WIDTH, type: WidthType.DXA },
    columnWidths: cols,
    rows: [
      ...(keyValue ? [] : [new TableRow({ tableHeader: true, children: columns.map((c, i) => cell(c, i, true, false)) })]),
      ...rows.map((r, ri) => new TableRow({ cantSplit: true, children: columns.map((_, i) => cell(str(r[i]), i, false, ri % 2 === 1)) })),
    ],
  });
}

const para = (text: string, opts: { size?: number; color?: string; bold?: boolean; italics?: boolean; after?: number; before?: number } = {}) =>
  new Paragraph({ spacing: { after: opts.after ?? 120, before: opts.before ?? 0 }, children: [new TextRun({ text, size: opts.size ?? 20, color: opts.color, bold: opts.bold, italics: opts.italics })] });

function docxTableBlock(t: ReportTable) {
  const out: (Paragraph | Table)[] = [];
  if (t.title) out.push(new Paragraph({ heading: HeadingLevel.HEADING_3, spacing: { before: 240, after: 100 }, children: [new TextRun({ text: t.title, bold: true, size: 22, color: NAVY })] }));
  if (!t.rows.length) out.push(para(t.empty ?? 'Nothing to show for this period.', { color: MUTED, italics: true }));
  else out.push(docxTable(t.columns, t.rows, t.widths));
  if (t.note) out.push(para(t.note, { size: 16, color: MUTED, italics: true, before: 60 }));
  return out;
}

// A tinted box: "What this shows" / "Key takeaways" / "How to read this report"
function docxCallout(heading: string, lines: string[]): Table {
  const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  return new Table({
    width: { size: CONTENT_WIDTH, type: WidthType.DXA },
    columnWidths: [CONTENT_WIDTH],
    rows: [new TableRow({ children: [new TableCell({
      width: { size: CONTENT_WIDTH, type: WidthType.DXA },
      shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'EEF1F8' },
      margins: { top: 140, bottom: 140, left: 200, right: 200 },
      borders: { top: none, bottom: none, right: none, left: { style: BorderStyle.SINGLE, size: 24, color: NAVY } },
      children: [
        new Paragraph({ spacing: { after: 80 }, children: [new TextRun({ text: heading, bold: true, size: 20, color: NAVY })] }),
        ...lines.map(l => new Paragraph({ bullet: { level: 0 }, spacing: { after: 60 }, children: [new TextRun({ text: l, size: 20, color: '1F2937' })] })),
      ],
    })] })],
  });
}

function docxChart(c: ReportChart): Paragraph[] {
  const single = c.kind !== 'doughnut';
  const height = c.kind === 'bar' ? Math.min(360, 70 + c.categories.length * 30) : 300;
  return [
    new Paragraph({ spacing: { before: 200, after: 60 }, children: [new TextRun({ text: c.title, bold: true, size: 22, color: NAVY })] }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new ChartRun({
        type: c.kind,
        categories: c.kind === 'bar' ? [...c.categories].reverse() : c.categories, // Word draws bars bottom-up
        series: [{
          name: c.title,
          values: c.kind === 'bar' ? [...c.values].reverse() : c.values,
          ...(single ? { color: CHART_NAVY } : {}),
          ...(c.kind === 'doughnut' ? { colors: c.categories.map((_, i) => CHART_COLORS[i % CHART_COLORS.length]) } : {}),
        }],
        legend: single ? false : { position: 'right' },
        ...(c.kind === 'column' || c.kind === 'bar' ? { dataLabels: { value: true } } : {}),
        ...(c.kind === 'doughnut' ? { holeSize: 55, dataLabels: { percent: true } } : {}),
        transformation: { width: 600, height },
      } as ConstructorParameters<typeof ChartRun>[0])],
    }),
    ...(c.caption ? [para(c.caption, { size: 16, color: MUTED, italics: true, before: 40 })] : []),
  ];
}

function docxSection(s: ReportSection, i: number) {
  const out: (Paragraph | Table)[] = [
    new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: i > 0, spacing: { after: 80 }, children: [new TextRun({ text: s.title, bold: true, size: 34, color: NAVY })] }),
  ];
  if (s.intro) out.push(para(s.intro, { color: MUTED, after: 160 }));
  if (s.unavailable) { out.push(para(s.unavailable, { color: MUTED, italics: true })); return out; }
  if (s.summary?.length) { out.push(docxCallout(s.title === 'Overview' ? 'Key takeaways' : 'What this shows', s.summary)); out.push(para('', { after: 120 })); }
  if (s.stats.length) out.push(docxTable(['Measure', 'Value'], s.stats.map(([k, v]) => [k, str(v)]), [3, 2], true));
  for (const c of s.charts ?? []) out.push(...docxChart(c));
  for (const t of s.tables) out.push(...docxTableBlock(t));
  return out;
}

export async function reportToDocx(r: FullReport): Promise<Buffer> {
  const cover: (Paragraph | Table)[] = [
    para('School of Daniels & Esthers', { size: 22, color: MUTED, after: 60 }),
    new Paragraph({ heading: HeadingLevel.TITLE, spacing: { after: 120 }, children: [new TextRun({ text: r.title, bold: true, size: 52, color: NAVY })] }),
    para(r.periodLabel, { size: 28, bold: true, after: 60 }),
    para(`Generated ${r.generatedAt}`, { color: MUTED, after: 300 }),
    docxCallout('How to read this report', r.howToRead),
    para('', { after: 200 }),
    para('Contents', { size: 24, bold: true, color: NAVY, after: 100 }),
    ...r.sections.map((s, i) => para(`${i + 1}.  ${s.title}`, { after: 40 })),
  ];
  const doc = new Document({
    creator: 'SODE', title: `${r.title} — ${r.periodLabel}`,
    styles: { default: { document: { run: { font: 'Calibri', size: 20 } } } },
    sections: [
      { children: cover },
      {
        footers: {
          default: new Footer({
            children: [new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [new TextRun({ text: `${r.title} · ${r.periodLabel} · Page `, size: 16, color: MUTED }), new TextRun({ children: [PageNumber.CURRENT], size: 16, color: MUTED })],
            })],
          }),
        },
        children: r.sections.flatMap((s, i) => docxSection(s, i)),
      },
    ],
  });
  return Packer.toBuffer(doc);
}

// ── PDF ───────────────────────────────────────────────────────────────────
// Built-in PDF fonts only cover Western characters: ₦ becomes "NGN " and
// anything else outside that set (emoji etc.) is dropped.
const CP1252_EXTRA = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ'.split(''));
const pdfText = (v: unknown) => str(v).replace(/₦\s?/g, 'NGN ')
  .split('').filter(ch => ch.charCodeAt(0) <= 0xff || CP1252_EXTRA.has(ch)).join('');

let fontsReady = false;
async function pdfmakeLib() {
  const pdfmake = (await import('pdfmake')).default;
  if (!fontsReady) {
    pdfmake.addFonts({ Helvetica: { normal: 'Helvetica', bold: 'Helvetica-Bold', italics: 'Helvetica-Oblique', bolditalics: 'Helvetica-BoldOblique' } });
    pdfmake.setUrlAccessPolicy?.(() => false);   // the report never loads anything remote
    fontsReady = true;
  }
  return pdfmake;
}

// A4 (595pt) minus 44pt margins each side; each column also has 10pt padding + a line
const PDF_CONTENT_WIDTH = 595 - 88;
function pdfTable(columns: string[], rows: (string | number)[][], widths?: number[], keyValue = false) {
  const rel = widths && widths.length === columns.length ? widths : columns.map(() => 1);
  const sum = rel.reduce((s, x) => s + x, 0);
  const usable = PDF_CONTENT_WIDTH - columns.length * 10.6 - 1;
  const w = rel.map(x => Math.floor((x / sum) * usable * 100) / 100);
  const right = keyValue ? columns.map(() => false) : rightCols(rows, columns.length);
  const body = [
    ...(keyValue ? [] : [columns.map((c, i) => ({ text: pdfText(c), style: 'th', alignment: right[i] ? 'right' : 'left' }))]),
    ...rows.map(r => columns.map((_, i) => ({ text: pdfText(r[i]), alignment: right[i] ? 'right' : 'left', bold: keyValue && i === 1 }))),
  ];
  return {
    table: { headerRows: keyValue ? 0 : 1, widths: w, body, dontBreakRows: true },
    layout: {
      fillColor: (ri: number) => (!keyValue && ri === 0 ? `#${NAVY}` : (keyValue ? ri : ri - 1) % 2 === 1 ? `#${ZEBRA}` : null),
      hLineColor: () => `#${LINE}`, vLineColor: () => `#${LINE}`,
      hLineWidth: () => 0.6, vLineWidth: () => 0.6,
      paddingLeft: () => 5, paddingRight: () => 5, paddingTop: () => 3.5, paddingBottom: () => 3.5,
    },
    margin: [0, 0, 0, 6],
  };
}

// A tinted box with a navy edge (summary / takeaways / how to read)
function pdfCallout(heading: string, lines: string[]) {
  return {
    table: { widths: ['*'], body: [[{
      stack: [
        { text: pdfText(heading), bold: true, color: `#${NAVY}`, fontSize: 10.5, margin: [0, 0, 0, 5] },
        { ul: lines.map(l => ({ text: pdfText(l), margin: [0, 0, 0, 3] })), fontSize: 10, color: '#1F2937', lineHeight: 1.25 },
      ],
      fillColor: '#EEF1F8', margin: [8, 7, 8, 5],
    }]] },
    layout: { hLineWidth: () => 0, vLineWidth: (i: number) => (i === 0 ? 3 : 0), vLineColor: () => `#${NAVY}`, paddingLeft: () => 4, paddingRight: () => 4, paddingTop: () => 2, paddingBottom: () => 2 },
    margin: [0, 0, 0, 12],
  };
}

function pdfChart(c: ReportChart) {
  const h = c.kind === 'bar' ? Math.min(240, 24 + c.categories.length * 26) : 210;
  return {
    stack: [
      { text: pdfText(c.title), style: 'h3' },
      { svg: chartToSvg(c, 500, h), width: 500 },
      ...(c.caption ? [{ text: pdfText(c.caption), italics: true, fontSize: 8, color: `#${MUTED}`, margin: [0, 2, 0, 0] }] : []),
    ],
    unbreakable: true,
    margin: [0, 0, 0, 8],
  };
}

export async function reportToPdf(r: FullReport): Promise<Buffer> {
  const content: unknown[] = [
    { text: 'School of Daniels & Esthers', color: `#${MUTED}`, fontSize: 11 },
    { text: pdfText(r.title), style: 'title' },
    { text: pdfText(r.periodLabel), fontSize: 14, bold: true, margin: [0, 0, 0, 2] },
    { text: pdfText(`Generated ${r.generatedAt}`), color: `#${MUTED}`, margin: [0, 0, 0, 18] },
    pdfCallout('How to read this report', r.howToRead),
    { text: 'Contents', style: 'h2', margin: [0, 8, 0, 6] },
    { ol: r.sections.map(s => pdfText(s.title)), margin: [0, 0, 0, 0], lineHeight: 1.3 },
  ];
  r.sections.forEach(s => {
    content.push({ text: pdfText(s.title), style: 'h1', pageBreak: 'before' });
    if (s.intro) content.push({ text: pdfText(s.intro), color: `#${MUTED}`, margin: [0, 0, 0, 10] });
    if (s.unavailable) { content.push({ text: pdfText(s.unavailable), italics: true, color: `#${MUTED}` }); return; }
    if (s.summary?.length) content.push(pdfCallout(s.title === 'Overview' ? 'Key takeaways' : 'What this shows', s.summary));
    if (s.stats.length) content.push(pdfTable(['Measure', 'Value'], s.stats.map(([k, v]) => [k, str(v)]), [3, 2], true));
    for (const c of s.charts ?? []) content.push(pdfChart(c));
    for (const t of s.tables) {
      if (t.title) content.push({ text: pdfText(t.title), style: 'h3' });
      content.push(t.rows.length ? pdfTable(t.columns, t.rows, t.widths) : { text: pdfText(t.empty ?? 'Nothing to show for this period.'), italics: true, color: `#${MUTED}`, margin: [0, 0, 0, 6] });
      if (t.note) content.push({ text: pdfText(t.note), italics: true, fontSize: 8, color: `#${MUTED}`, margin: [0, 0, 0, 6] });
    }
  });

  const pdfmake = await pdfmakeLib();
  return pdfmake.createPdf({
    pageSize: 'A4',
    pageMargins: [44, 48, 44, 52],
    info: { title: pdfText(`${r.title} - ${r.periodLabel}`), author: 'SODE' },
    defaultStyle: { font: 'Helvetica', fontSize: 9.5, color: '#111827' },
    styles: {
      title: { fontSize: 26, bold: true, color: `#${NAVY}`, margin: [0, 6, 0, 6] },
      h1: { fontSize: 18, bold: true, color: `#${NAVY}`, margin: [0, 0, 0, 4] },
      h2: { fontSize: 13, bold: true, color: `#${NAVY}`, margin: [0, 0, 0, 6] },
      h3: { fontSize: 11, bold: true, color: `#${NAVY}`, margin: [0, 12, 0, 5] },
      th: { bold: true, color: '#FFFFFF' },
    },
    footer: (page: number, pages: number) => ({ text: pdfText(`${r.title} · ${r.periodLabel} · Page ${page} of ${pages}`), alignment: 'center', fontSize: 8, color: `#${MUTED}`, margin: [0, 20, 0, 0] }),
    content,
  }).getBuffer();
}
