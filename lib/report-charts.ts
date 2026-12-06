// Charts for the full report. Each chart is described once (ReportChart) and
// drawn twice: as a native, editable chart in Word (lib/report-documents.ts)
// and as a vector drawing in the PDF (chartToSvg below — pdfmake draws SVG
// with its built-in fonts, so no fonts are needed on the server).

export type ChartKind = 'column' | 'bar' | 'line' | 'doughnut';

export interface ReportChart {
  kind: ChartKind;
  title: string;
  categories: string[];
  values: number[];
  /** Plain-language line under the chart */
  caption?: string;
  /** Unit for value labels, e.g. "₦" (prefix) */
  money?: boolean;
}

export const CHART_NAVY = '1A1A2E';
export const CHART_COLORS = ['1A1A2E', '3B5BDB', '2F9E44', 'F08C00', 'C2255C', '7048E8', '1098AD', '868E96', 'E8590C', '5C940D'];

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
// Built-in PDF fonts: ₦ → NGN, drop what they can't print
const txt = (s: string) => esc(s.replace(/₦\s?/g, 'NGN ').split('').filter(ch => ch.charCodeAt(0) <= 0xff || '–—‘’“”…•'.includes(ch)).join(''));
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const short = (v: number, money?: boolean) => {
  const a = Math.abs(v);
  const s = a >= 1e6 ? `${(v / 1e6).toFixed(a >= 1e7 ? 0 : 1)}m` : a >= 1e4 ? `${Math.round(v / 1e3)}k` : a >= 1e3 ? `${(v / 1e3).toFixed(1)}k` : `${Math.round(v * 10) / 10}`;
  return money ? `NGN ${s}` : s;
};

// A "nice" top for the value axis: 1, 2, 2.5, 5 × 10^n
function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

const FONT = 'font-family="Helvetica"';

export function chartToSvg(c: ReportChart, width = 500, height = 230): string {
  const W = width, H = height;
  const out: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`];
  const max = Math.max(0, ...c.values);

  if (c.kind === 'doughnut') {
    const total = c.values.reduce((s, v) => s + Math.max(0, v), 0) || 1;
    const cx = 105, cy = H / 2, r = Math.min(95, H / 2 - 8), ir = r * 0.58;
    let a0 = -Math.PI / 2;
    c.values.forEach((v, i) => {
      if (v <= 0) return;
      const a1 = a0 + (v / total) * Math.PI * 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (rad: number, a: number) => `${(cx + rad * Math.cos(a)).toFixed(2)} ${(cy + rad * Math.sin(a)).toFixed(2)}`;
      const full = v / total > 0.9999;
      const d = full
        ? `M ${p(r, 0)} A ${r} ${r} 0 1 1 ${p(r, Math.PI)} A ${r} ${r} 0 1 1 ${p(r, 0)} M ${p(ir, 0)} A ${ir} ${ir} 0 1 0 ${p(ir, Math.PI)} A ${ir} ${ir} 0 1 0 ${p(ir, 0)} Z`
        : `M ${p(r, a0)} A ${r} ${r} 0 ${large} 1 ${p(r, a1)} L ${p(ir, a1)} A ${ir} ${ir} 0 ${large} 0 ${p(ir, a0)} Z`;
      out.push(`<path d="${d}" fill="#${CHART_COLORS[i % CHART_COLORS.length]}" stroke="#ffffff" stroke-width="1.5" fill-rule="evenodd"/>`);
      a0 = a1;
    });
    out.push(`<text x="${cx}" y="${cy + 6}" text-anchor="middle" ${FONT} font-size="17" font-weight="bold" fill="#111827">${txt(short(total, c.money))}</text>`);
    // Legend (top 8)
    const items = c.categories.map((k, i) => ({ k, v: c.values[i], i })).filter(x => x.v > 0).slice(0, 8);
    const lh = Math.min(22, (H - 16) / Math.max(1, items.length));
    const ly0 = cy - (items.length * lh) / 2 + lh / 2;
    items.forEach((it, j) => {
      const y = ly0 + j * lh;
      out.push(`<rect x="230" y="${(y - 6).toFixed(1)}" width="11" height="11" rx="2" fill="#${CHART_COLORS[it.i % CHART_COLORS.length]}"/>`);
      out.push(`<text x="248" y="${(y + 3.5).toFixed(1)}" ${FONT} font-size="10" fill="#111827">${txt(clip(it.k, 30))}</text>`);
      out.push(`<text x="${W - 4}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" ${FONT} font-size="10" fill="#6B7280">${txt(short(it.v, c.money))} · ${Math.round((it.v / total) * 100)}%</text>`);
    });
    out.push('</svg>');
    return out.join('');
  }

  if (c.kind === 'bar') {
    // Horizontal bars: long labels on the left
    const n = c.categories.length || 1;
    const left = 150, right = 52, top = 6, rowH = (H - top - 6) / n;
    const top_ = niceMax(max);
    c.categories.forEach((k, i) => {
      const y = top + i * rowH;
      const bh = Math.max(4, Math.min(22, rowH * 0.62));
      const bw = ((W - left - right) * Math.max(0, c.values[i])) / top_;
      out.push(`<text x="${left - 8}" y="${(y + rowH / 2 + 3.5).toFixed(1)}" text-anchor="end" ${FONT} font-size="10" fill="#111827">${txt(clip(k, 26))}</text>`);
      out.push(`<rect x="${left}" y="${(y + (rowH - bh) / 2).toFixed(1)}" width="${Math.max(1, bw).toFixed(1)}" height="${bh.toFixed(1)}" rx="2.5" fill="#${CHART_NAVY}"/>`);
      out.push(`<text x="${(left + bw + 6).toFixed(1)}" y="${(y + rowH / 2 + 3.5).toFixed(1)}" ${FONT} font-size="9.5" fill="#374151">${txt(short(c.values[i], c.money))}</text>`);
    });
    out.push('</svg>');
    return out.join('');
  }

  // Column and line charts share an axis frame
  const left = 40, right = 10, top = 14, bottom = 40;
  const pw = W - left - right, ph = H - top - bottom;
  const top_ = niceMax(max);
  for (let g = 0; g <= 4; g++) {
    const y = top + ph - (ph * g) / 4;
    out.push(`<line x1="${left}" x2="${W - right}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#E5E7EB" stroke-width="0.8"/>`);
    out.push(`<text x="${left - 6}" y="${(y + 3).toFixed(1)}" text-anchor="end" ${FONT} font-size="8.5" fill="#6B7280">${txt(short((top_ * g) / 4, c.money && g === 4))}</text>`);
  }
  const n = c.categories.length || 1;
  const step = pw / n;
  const every = Math.max(1, Math.ceil(n / 12)); // at most ~12 labels
  const xLabel = (i: number) => {
    if (i % every !== 0 && i !== n - 1) return;
    out.push(`<text x="${(left + step * i + step / 2).toFixed(1)}" y="${(top + ph + 14).toFixed(1)}" text-anchor="middle" ${FONT} font-size="8.5" fill="#6B7280">${txt(clip(c.categories[i], n > 8 ? 8 : 14))}</text>`);
  };

  if (c.kind === 'column') {
    const bw = Math.max(3, Math.min(42, step * 0.62));
    c.values.forEach((v, i) => {
      const h = (ph * Math.max(0, v)) / top_;
      const x = left + step * i + (step - bw) / 2;
      out.push(`<rect x="${x.toFixed(1)}" y="${(top + ph - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(h, 0.5).toFixed(1)}" rx="2" fill="#${CHART_NAVY}"/>`);
      if (n <= 16 && v > 0) out.push(`<text x="${(x + bw / 2).toFixed(1)}" y="${(top + ph - h - 4).toFixed(1)}" text-anchor="middle" ${FONT} font-size="8.5" fill="#374151">${txt(short(v, false))}</text>`);
      xLabel(i);
    });
  } else {
    const pts = c.values.map((v, i) => [left + step * i + step / 2, top + ph - (ph * Math.max(0, v)) / top_] as const);
    out.push(`<path d="M ${pts[0]?.[0].toFixed(1) ?? left} ${(top + ph).toFixed(1)} ${pts.map(p => `L ${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ')} L ${pts[pts.length - 1]?.[0].toFixed(1) ?? left} ${(top + ph).toFixed(1)} Z" fill="#3B5BDB" fill-opacity="0.10"/>`);
    out.push(`<path d="${pts.map((p, i) => `${i ? 'L' : 'M'} ${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ')}" fill="none" stroke="#3B5BDB" stroke-width="2" stroke-linejoin="round"/>`);
    pts.forEach(p => out.push(`<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="2.6" fill="#3B5BDB"/>`));
    c.categories.forEach((_, i) => xLabel(i));
  }
  out.push(`<line x1="${left}" x2="${W - right}" y1="${top + ph}" y2="${top + ph}" stroke="#9CA3AF" stroke-width="0.8"/>`);
  out.push('</svg>');
  return out.join('');
}

// ── Time buckets for trend charts ─────────────────────────────────────────
// Up to ~2 months: weekly; up to ~3 years: monthly; longer: quarterly.
export function timeBuckets(from: string, to: string): { label: string; start: string; end: string }[] {
  const a = new Date(from + 'T00:00:00Z'), b = new Date(to + 'T00:00:00Z');
  const days = Math.round((b.getTime() - a.getTime()) / 86_400_000) + 1;
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const out: { label: string; start: string; end: string }[] = [];
  if (days <= 62) {
    for (let s = new Date(a); s <= b; s = new Date(s.getTime() + 7 * 86_400_000)) {
      const e = new Date(Math.min(b.getTime(), s.getTime() + 6 * 86_400_000));
      out.push({ label: s.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }), start: iso(s), end: iso(e) });
    }
    return out;
  }
  const months = days <= 1100 ? 1 : 3;
  for (let s = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), 1)); s <= b; s = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + months, 1))) {
    const e = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + months, 0));
    const label = months === 1
      ? s.toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' })
      : `Q${Math.floor(s.getUTCMonth() / 3) + 1} ${String(s.getUTCFullYear()).slice(2)}`;
    out.push({ label, start: iso(s < a ? a : s), end: iso(e > b ? b : e) });
  }
  return out;
}

/** Count dates (YYYY-MM-DD… strings, Lagos time) into the buckets */
export function bucketCounts(dates: string[], buckets: { start: string; end: string }[], weights?: number[]): number[] {
  const out = buckets.map(() => 0);
  dates.forEach((d, i) => {
    const day = d.length > 10 ? new Date(new Date(d).getTime() + 3_600_000).toISOString().slice(0, 10) : d;
    const k = buckets.findIndex(b => day >= b.start && day <= b.end);
    if (k >= 0) out[k] += weights ? weights[i] : 1;
  });
  return out;
}
