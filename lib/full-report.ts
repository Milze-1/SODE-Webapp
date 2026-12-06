import { createAdminClient } from '@/lib/supabase-server';
import { money, monthlyRunningCost, recurringItems, type Expense } from '@/lib/finance';
import { rowToField } from '@/lib/form-fields';
import { bucketCounts, timeBuckets, type ReportChart } from '@/lib/report-charts';

// The full system report (Admin → Reports → Full report): every part of SODE
// for any date range — a plain-English summary, headline figures, charts and
// tables per area. Rendered to Word / PDF by lib/report-documents.ts. Server-only.

type Cell = string | number;

export interface ReportTable { title?: string; columns: string[]; widths?: number[]; rows: Cell[][]; note?: string; empty?: string }
export interface ReportSection {
  title: string; intro?: string;
  /** "What this shows": a few plain sentences built from the numbers */
  summary?: string[];
  stats: [string, Cell][];
  charts?: ReportChart[];
  tables: ReportTable[];
  unavailable?: string;
}
export interface FullReport { title: string; periodLabel: string; from: string; to: string; generatedAt: string; howToRead: string[]; takeaways: string[]; sections: ReportSection[] }

const LAGOS = 'Africa/Lagos';
const PILLARS = ['spiritual', 'career', 'business', 'character'];
const cap = (s: string | null | undefined) => (s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ') : '—');
const day = (iso: string | null | undefined) => (iso ? new Date(iso.length === 10 ? iso + 'T12:00:00Z' : iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: LAGOS }) : '—');
const n = (x: number) => x.toLocaleString('en-GB');
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');
const plural = (x: number, one: string, many = `${one}s`) => `${n(x)} ${x === 1 ? one : many}`;
const shortDay = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: LAGOS });
// Top items of a tally as a chart (the rest grouped as "Others")
function topChart(kind: ReportChart['kind'], title: string, rows: [string, number][], limit = 8, caption?: string): ReportChart | null {
  if (!rows.length || rows.every(([, v]) => !v)) return null;
  const top = rows.slice(0, limit), rest = rows.slice(limit).reduce((s, [, v]) => s + v, 0);
  const all = rest > 0 ? [...top, ['Others', rest] as [string, number]] : top;
  return { kind, title, categories: all.map(([k]) => k), values: all.map(([, v]) => v), caption };
}
const charts = (...c: (ReportChart | null)[]) => c.filter((x): x is ReportChart => !!x);
// Keep blanks in charts as "Not given" so percentages match the tables
const withNotGiven = (rows: [string, number][]) => rows.map(([k, v]) => [k === '—' ? 'Not given' : k, v] as [string, number]);

// Fetch every row (PostgREST returns at most 1000 at a time)
async function all<T>(build: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

function tally<T>(rows: T[], key: (r: T) => string | null | undefined): [string, number][] {
  const m = new Map<string, number>();
  for (const r of rows) { const k = key(r) || '—'; m.set(k, (m.get(k) ?? 0) + 1); }
  return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
}
const breakdown = (title: string, label: string, rows: [string, number][], total: number): ReportTable => ({
  title, columns: [label, 'Count', 'Share'], widths: [3, 1, 1], rows: rows.map(([k, v]) => [k, v, pct(v, total)]),
});

// Each section is built on its own: one failing never sinks the report
async function safe(title: string, build: () => Promise<ReportSection>): Promise<ReportSection> {
  try { return await build(); }
  catch (e) {
    console.error(`[full-report] ${title}:`, (e as Error).message);
    return { title, stats: [], tables: [], unavailable: `This section couldn’t be built (${(e as Error).message}).` };
  }
}

/** from / to are YYYY-MM-DD (Lagos dates, inclusive) */
export async function buildFullReport(from: string, to: string, periodLabel: string): Promise<FullReport> {
  const db = createAdminClient();
  const fromIso = new Date(`${from}T00:00:00+01:00`).toISOString();
  const toIso = new Date(`${to}T23:59:59.999+01:00`).toISOString();
  const nowIso = new Date().toISOString();
  const endIso = toIso < nowIso ? toIso : nowIso; // nothing "held" in the future
  const inRange = (iso: string | null | undefined) => !!iso && iso >= fromIso && iso <= toIso;

  // Members are needed almost everywhere
  type M = { id: string; name: string; pillar: string | null; life_stage: string | null; department: string | null; onboarding_complete: boolean; profile_complete: boolean | null; is_mentor: boolean | null; is_first_timer: boolean | null; first_visit_date: string | null; created_at: string; consent_contact: boolean | null };
  const members = await all<M>((f, t) => db.from('members').select('id,name,pillar,life_stage,department,onboarding_complete,profile_complete,is_mentor,is_first_timer,first_visit_date,created_at,consent_contact').order('created_at').range(f, t));
  const name = new Map(members.map(m => [m.id, m.name]));
  const onboardedByEnd = members.filter(m => m.onboarding_complete && m.created_at <= toIso);
  const newMembers = members.filter(m => inRange(m.created_at));
  const buckets = timeBuckets(from, to);
  const unit = buckets.length && buckets[0].end > buckets[0].start && Math.round((new Date(buckets[0].end).getTime() - new Date(buckets[0].start).getTime()) / 86_400_000) < 10 ? 'week' : buckets.some(b => b.label.startsWith('Q')) ? 'quarter' : 'month';

  const sections = await Promise.all([
    // ── Members & growth ───────────────────────────────────────────────────
    safe('Members & growth', async () => {
      const newOnboarded = newMembers.filter(m => m.onboarding_complete);
      const firstTimers = members.filter(m => m.is_first_timer && inRange(m.first_visit_date ? m.first_visit_date + 'T12:00:00Z' : m.created_at));
      const stages = tally(onboardedByEnd, m => cap(m.life_stage)).filter(([k]) => k !== '—');
      const depts = tally(onboardedByEnd, m => (m.department && !/^not yet$/i.test(m.department) ? m.department : null)).filter(([k]) => k !== '—');
      const profiles = onboardedByEnd.filter(m => m.profile_complete).length;
      return {
        title: 'Members & growth',
        intro: 'Everyone registered, who joined in this period, and how the community is made up.',
        summary: [
          `SODE has ${plural(onboardedByEnd.length, 'member')} who have finished signing up. ${newMembers.length ? `${plural(newMembers.length, 'person', 'people')} registered in this period, and ${pct(newOnboarded.length, newMembers.length)} of them completed onboarding.` : 'Nobody new registered in this period.'}`,
          stages.length ? `The largest group is ${stages[0][0].toLowerCase()}s (${pct(stages[0][1], onboardedByEnd.length)} of members)${depts.length ? `, and the department with the most members serving is ${depts[0][0]} (${n(depts[0][1])})` : ''}.` : '',
          `${pct(profiles, onboardedByEnd.length)} of members have a complete profile${profiles < onboardedByEnd.length ? ` — ${n(onboardedByEnd.length - profiles)} still have details to fill in` : ''}.`,
        ].filter(Boolean),
        charts: charts(
          newMembers.length ? { kind: 'column', title: `New registrations per ${unit}`, categories: buckets.map(b => b.label), values: bucketCounts(newMembers.map(m => m.created_at), buckets) } : null,
          topChart('doughnut', 'Members by life stage', withNotGiven(tally(onboardedByEnd, m => cap(m.life_stage))), 6),
        ),
        stats: [
          ['Members (onboarded, end of period)', n(onboardedByEnd.length)],
          ['New registrations this period', n(newMembers.length)],
          ['…of whom finished onboarding', `${n(newOnboarded.length)} (${pct(newOnboarded.length, newMembers.length)})`],
          ['Profiles complete', `${n(onboardedByEnd.filter(m => m.profile_complete).length)} (${pct(onboardedByEnd.filter(m => m.profile_complete).length, onboardedByEnd.length)})`],
          ['First-timers this period', n(firstTimers.length)],
          ['Mentors', n(onboardedByEnd.filter(m => m.is_mentor).length)],
          ['Allow WhatsApp messages', `${n(onboardedByEnd.filter(m => m.consent_contact).length)} (${pct(onboardedByEnd.filter(m => m.consent_contact).length, onboardedByEnd.length)})`],
        ],
        tables: [
          breakdown('By life stage', 'Life stage', tally(onboardedByEnd, m => cap(m.life_stage)), onboardedByEnd.length),
          breakdown('By pillar', 'Pillar', tally(onboardedByEnd, m => cap(m.pillar)), onboardedByEnd.length),
          breakdown('By department', 'Department', tally(onboardedByEnd, m => m.department || '—'), onboardedByEnd.length),
          {
            title: `New registrations (${newMembers.length})`, columns: ['Name', 'Joined', 'Life stage', 'Onboarded'], widths: [3, 2, 2, 1],
            rows: newMembers.slice(-300).reverse().map(m => [m.name, day(m.created_at), cap(m.life_stage), m.onboarding_complete ? 'Yes' : 'No']),
            note: newMembers.length > 300 ? 'Showing the latest 300.' : undefined, empty: 'Nobody new registered in this period.',
          },
        ],
      };
    }),

    // ── Meetings & attendance ─────────────────────────────────────────────
    safe('Meetings & attendance', async () => {
      const sessions = await all<{ id: string; title: string; type: string | null; scheduled_at: string; expected_count: number | null; location: string | null }>((f, t) =>
        db.from('sessions').select('id,title,type,scheduled_at,expected_count,location').gte('scheduled_at', fromIso).lte('scheduled_at', endIso).order('scheduled_at').range(f, t));
      const ids = new Set(sessions.map(s => s.id));
      const att = (await all<{ session_id: string; member_id: string; status: string | null }>((f, t) =>
        db.from('attendance_records').select('session_id,member_id,status').in('session_id', Array.from(ids).length ? Array.from(ids) : ['00000000-0000-0000-0000-000000000000']).range(f, t)))
        .filter(a => (a.status ?? 'present') !== 'absent');
      const perSession = tally(att, a => a.session_id);
      const perMember = tally(att, a => a.member_id);
      const avg = sessions.length ? Math.round(att.length / sessions.length) : 0;
      const countOf = (id: string) => perSession.find(([k]) => k === id)?.[1] ?? 0;
      const best = [...sessions].sort((a, b) => countOf(b.id) - countOf(a.id))[0];
      const recent = sessions.slice(-24);
      const half = Math.floor(sessions.length / 2);
      const avgOf = (list: typeof sessions) => (list.length ? list.reduce((s, x) => s + countOf(x.id), 0) / list.length : 0);
      const trend = sessions.length >= 4 ? avgOf(sessions.slice(half)) - avgOf(sessions.slice(0, half)) : 0;
      return {
        title: 'Meetings & attendance',
        intro: 'Every meeting held in this period and who came.',
        summary: sessions.length ? [
          `${plural(sessions.length, 'meeting')} ${sessions.length === 1 ? 'was' : 'were'} held, with an average of ${plural(avg, 'person', 'people')} checking in each time.`,
          best && countOf(best.id) ? `The best-attended was “${best.title}” on ${day(best.scheduled_at)}, with ${n(countOf(best.id))} present.` : '',
          `${plural(perMember.length, 'different member')} (${pct(perMember.length, onboardedByEnd.length)} of the community) came at least once.${Math.abs(trend) >= 1 ? ` Attendance ${trend > 0 ? 'rose' : 'fell'} by about ${n(Math.round(Math.abs(trend)))} per meeting in the second half of the period.` : ''}`,
        ].filter(Boolean) : ['No meetings were held in this period.'],
        charts: charts(
          recent.length ? { kind: 'column', title: sessions.length > 24 ? 'Attendance at the last 24 meetings' : 'Attendance at each meeting', categories: recent.map(s => shortDay(s.scheduled_at)), values: recent.map(s => countOf(s.id)) } : null,
        ),
        stats: [
          ['Meetings held', n(sessions.length)],
          ['Total check-ins', n(att.length)],
          ['Average attendance per meeting', n(avg)],
          ['Different members who attended', `${n(perMember.length)} (${pct(perMember.length, onboardedByEnd.length)} of members)`],
        ],
        tables: [
          {
            title: 'Meetings', columns: ['Date', 'Meeting', 'Type', 'Present', 'Expected', 'Turnout'], widths: [2, 4, 2, 1, 1, 1],
            rows: sessions.map(s => {
              const p = perSession.find(([k]) => k === s.id)?.[1] ?? 0;
              return [day(s.scheduled_at), s.title, cap(s.type), p, s.expected_count ?? '—', s.expected_count ? pct(p, s.expected_count) : '—'];
            }),
            empty: 'No meetings were held in this period.',
          },
          {
            title: 'Most regular attenders', columns: ['Member', 'Meetings attended', 'Of meetings held'], widths: [3, 1, 1],
            rows: perMember.slice(0, 10).map(([id, c]) => [name.get(id) ?? 'Member', c, pct(c, sessions.length)]),
            empty: 'No check-ins in this period.',
          },
        ],
      };
    }),

    // ── Goals & milestones ─────────────────────────────────────────────────
    safe('Goals & milestones', async () => {
      const goals = await all<{ id: string; member_id: string | null; pillar: string; status: string | null; created_at: string; updated_at: string | null; is_template: boolean | null }>((f, t) =>
        db.from('goals').select('id,member_id,pillar,status,created_at,updated_at,is_template').not('member_id', 'is', null).range(f, t));
      const real = goals.filter(g => !g.is_template && g.created_at <= toIso);
      const created = real.filter(g => inRange(g.created_at));
      const completed = real.filter(g => g.status === 'done' && inRange(g.updated_at ?? g.created_at));
      const active = real.filter(g => g.status !== 'done' && g.status !== 'archived');
      const [steps, updates] = await Promise.all([
        all<{ completed_at: string | null; is_completed: boolean | null }>((f, t) => db.from('goal_steps').select('completed_at,is_completed').gte('completed_at', fromIso).lte('completed_at', toIso).range(f, t)),
        all<{ id: string }>((f, t) => db.from('goal_updates').select('id').gte('created_at', fromIso).lte('created_at', toIso).range(f, t)),
      ]);
      const statusName: Record<string, string> = { ontrack: 'On track', atrisk: 'At risk', behind: 'Behind', done: 'Done' };
      const risky = active.filter(g => g.status === 'atrisk' || g.status === 'behind').length;
      const onTrack = active.filter(g => g.status === 'ontrack').length;
      const withGoal = new Set(active.map(g => g.member_id)).size;
      const byPillar = PILLARS.map(p => [cap(p), active.filter(g => g.pillar === p).length] as [string, number]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
      return {
        title: 'Goals & milestones',
        intro: 'Personal growth goals members set and how they are moving.',
        summary: [
          `Members set ${plural(created.length, 'new goal')} and completed ${plural(completed.length, 'goal')} in this period. ${n(active.length)} goals are still in progress, held by ${plural(withGoal, 'member')} (${pct(withGoal, onboardedByEnd.length)}).`,
          active.length ? `${pct(onTrack, active.length)} of active goals are on track${risky ? `, while ${plural(risky, 'goal is', 'goals are')} at risk or behind — these members may benefit from a check-in` : ''}.` : '',
          byPillar.length ? `Most goals are in the ${byPillar[0][0].toLowerCase()} pillar (${n(byPillar[0][1])}). Members also ticked off ${plural(steps.length, 'milestone')} along the way.` : '',
        ].filter(Boolean),
        charts: charts(
          topChart('bar', 'Active goals by pillar', byPillar, 6),
          topChart('doughnut', 'Active goals by status', tally(active, g => statusName[g.status ?? ''] ?? cap(g.status)), 6),
        ),
        stats: [
          ['Goals created this period', n(created.length)],
          ['Goals completed this period', n(completed.length)],
          ['Active goals (end of period)', n(active.length)],
          ['At risk or behind', n(active.filter(g => g.status === 'atrisk' || g.status === 'behind').length)],
          ['Milestones completed this period', n(steps.length)],
          ['Progress updates logged', n(updates.length)],
          ['Members with an active goal', `${n(new Set(active.map(g => g.member_id)).size)} (${pct(new Set(active.map(g => g.member_id)).size, onboardedByEnd.length)})`],
        ],
        tables: [
          {
            title: 'By pillar', columns: ['Pillar', 'Active', 'On track', 'At risk / behind', 'Completed this period'], widths: [2, 1, 1, 1, 1],
            rows: [...PILLARS, 'other'].map(p => {
              const isP = (g: { pillar: string }) => (p === 'other' ? !PILLARS.includes(g.pillar) : g.pillar === p);
              const a = active.filter(isP);
              return [p === 'other' ? 'Other' : cap(p), a.length, a.filter(g => g.status === 'ontrack').length, a.filter(g => g.status === 'atrisk' || g.status === 'behind').length, completed.filter(isP).length];
            }).filter(r => r.slice(1).some(v => v !== 0)),
            empty: 'No goals yet.',
          },
          breakdown('Active goals by status', 'Status', tally(active, g => statusName[g.status ?? ''] ?? cap(g.status)), active.length),
        ],
      };
    }),

    // ── Wins ──────────────────────────────────────────────────────────────
    safe('Wins', async () => {
      const wins = await all<{ member_id: string; pillar: string | null; win_type: string | null; description: string | null; created_at: string }>((f, t) =>
        db.from('wins').select('member_id,pillar,win_type,description,created_at').gte('created_at', fromIso).lte('created_at', toIso).order('created_at', { ascending: false }).range(f, t));
      return {
        title: 'Wins',
        intro: 'Breakthroughs and milestones members celebrated.',
        summary: wins.length ? [
          `Members logged ${plural(wins.length, 'win')}, shared by ${plural(new Set(wins.map(w => w.member_id)).size, 'member')}.`,
          (() => { const t = tally(wins, w => cap(w.pillar)).filter(([k]) => k !== '—'); return t.length ? `Most wins were in the ${t[0][0].toLowerCase()} pillar (${pct(t[0][1], wins.length)}).` : ''; })(),
        ].filter(Boolean) : ['No wins were logged in this period — encouraging members to share their breakthroughs could help.'],
        charts: charts(topChart('doughnut', 'Wins by pillar', withNotGiven(tally(wins, w => cap(w.pillar))), 6)),
        stats: [['Wins logged', n(wins.length)], ['Members who logged a win', n(new Set(wins.map(w => w.member_id)).size)]],
        tables: [
          breakdown('By pillar', 'Pillar', tally(wins, w => cap(w.pillar)), wins.length),
          breakdown('By type', 'Type', tally(wins, w => cap(w.win_type)), wins.length),
          { title: 'Latest wins', columns: ['Date', 'Member', 'Win'], widths: [2, 2, 5], rows: wins.slice(0, 15).map(w => [day(w.created_at), name.get(w.member_id) ?? 'Member', (w.description ?? '').slice(0, 160)]), empty: 'No wins logged in this period.' },
        ],
      };
    }),

    // ── Devotion ──────────────────────────────────────────────────────────
    safe('Devotion', async () => {
      const [checkins, devotionals, journal] = await Promise.all([
        all<{ member_id: string; checkin_date: string; completed: boolean | null }>((f, t) => db.from('devotion_checkins').select('member_id,checkin_date,completed').gte('checkin_date', from).lte('checkin_date', to).range(f, t)),
        all<{ id: string }>((f, t) => db.from('daily_devotionals').select('id').eq('is_published', true).gte('devotional_date', from).lte('devotional_date', to).range(f, t)),
        all<{ id: string }>((f, t) => db.from('devotion_journal').select('id').gte('entry_date', from).lte('entry_date', to).range(f, t)),
      ]);
      const done = checkins.filter(c => c.completed);
      const per = tally(done, c => c.member_id);
      const days = Math.max(1, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86_400_000) + 1);
      return {
        title: 'Devotion',
        intro: 'Daily devotion completed by members.',
        summary: done.length ? [
          `Members completed ${plural(done.length, 'devotion')}. ${plural(per.length, 'member')} (${pct(per.length, onboardedByEnd.length)} of the community) took part, averaging ${(done.length / per.length).toFixed(1)} days each.`,
          `The most consistent was ${name.get(per[0][0]) ?? 'a member'}, with ${plural(per[0][1], 'day')} completed.`,
          `${pct(onboardedByEnd.length - per.length, onboardedByEnd.length)} of members did not record a devotion in this period.`,
        ] : ['No devotions were completed in this period.'],
        charts: charts(done.length ? { kind: 'line', title: `Devotions completed per ${unit}`, categories: buckets.map(b => b.label), values: bucketCounts(done.map(c => c.checkin_date), buckets) } : null),
        stats: [
          ['Devotions completed', n(done.length)],
          ['Members who did a devotion', `${n(per.length)} (${pct(per.length, onboardedByEnd.length)})`],
          ['Average per member who took part', per.length ? (done.length / per.length).toFixed(1) : '—'],
          ['Daily devotionals published', n(devotionals.length)],
          ['Journal entries written', n(journal.length)],
        ],
        tables: [{
          title: 'Most consistent', columns: ['Member', 'Days completed', 'Of days in period'], widths: [3, 1, 1],
          rows: per.slice(0, 10).map(([id, c]) => [name.get(id) ?? 'Member', c, pct(c, days)]), empty: 'No devotions completed in this period.',
        }],
      };
    }),

    // ── Learning ──────────────────────────────────────────────────────────
    safe('Learning', async () => {
      const [content, completions, courseDone] = await Promise.all([
        all<{ id: string; title: string; content_type: string | null; created_at: string; is_published: boolean }>((f, t) => db.from('learning_content').select('id,title,content_type,created_at,is_published').range(f, t)),
        all<{ content_id: string; member_id: string }>((f, t) => db.from('learning_completions').select('content_id,member_id').gte('completed_at', fromIso).lte('completed_at', toIso).range(f, t)),
        all<{ id: string }>((f, t) => db.from('course_completions').select('id').gte('completed_at', fromIso).lte('completed_at', toIso).range(f, t)),
      ]);
      const published = content.filter(c => c.is_published && inRange(c.created_at));
      const title = new Map(content.map(c => [c.id, c.title]));
      return {
        title: 'Learning',
        intro: 'Readings and resources shared, and how many members finished them.',
        summary: published.length || completions.length ? [
          `${plural(published.length, 'new piece', 'new pieces')} of learning content went out, and members completed content ${plural(completions.length, 'time')} (${plural(new Set(completions.map(c => c.member_id)).size, 'member')}).`,
        ] : ['No new learning content was published or completed in this period.'],
        charts: charts(topChart('bar', 'Most completed content', tally(completions, c => title.get(c.content_id) ?? 'Content'), 6)),
        stats: [
          ['New content published', n(published.length)],
          ['Content completions', n(completions.length)],
          ['Members who completed something', n(new Set(completions.map(c => c.member_id)).size)],
          ['Courses completed', n(courseDone.length)],
        ],
        tables: [
          breakdown('Published by type', 'Type', tally(published, c => cap(c.content_type)), published.length),
          { title: 'Most completed', columns: ['Content', 'Completions'], widths: [4, 1], rows: tally(completions, c => c.content_id).slice(0, 10).map(([id, c]) => [title.get(id) ?? 'Content', c]), empty: 'No completions in this period.' },
        ],
      };
    }),

    // ── Mentorship ────────────────────────────────────────────────────────
    safe('Mentorship', async () => {
      const [pairs, invites, checkins] = await Promise.all([
        all<{ mentor_id: string; mentee_id: string; status: string; matched_at: string | null }>((f, t) => db.from('mentor_pairings').select('mentor_id,mentee_id,status,matched_at').range(f, t)),
        all<{ status: string; created_at: string }>((f, t) => db.from('mentor_invites').select('status,created_at').gte('created_at', fromIso).lte('created_at', toIso).range(f, t)),
        all<{ id: string; follow_up_done: boolean | null }>((f, t) => db.from('check_ins').select('id,follow_up_done').gte('created_at', fromIso).lte('created_at', toIso).range(f, t)),
      ]);
      const active = pairs.filter(p => p.status === 'active');
      const perMentor = tally(active, p => p.mentor_id);
      return {
        title: 'Mentorship',
        intro: 'Mentors, who they are walking with, and leader check-ins.',
        summary: [
          active.length ? `${plural(active.length, 'mentoring pair')} ${active.length === 1 ? 'is' : 'are'} active, led by ${plural(perMentor.length, 'mentor')}.` : 'No mentoring pairs are active yet — matching mentors with mentees would strengthen this area.',
          checkins.length ? `Leaders recorded ${plural(checkins.length, 'check-in')} with members; ${pct(checkins.filter(c => c.follow_up_done).length, checkins.length)} have their follow-up done.` : '',
        ].filter(Boolean),
        stats: [
          ['Active mentor pairings', n(active.length)],
          ['New pairings this period', n(pairs.filter(p => inRange(p.matched_at)).length)],
          ['Mentor invitations sent', n(invites.length)],
          ['Leader check-ins recorded', n(checkins.length)],
          ['…with follow-up done', n(checkins.filter(c => c.follow_up_done).length)],
        ],
        tables: [{ title: 'Mentors and their mentees', columns: ['Mentor', 'Active mentees'], widths: [4, 1], rows: perMentor.map(([id, c]) => [name.get(id) ?? 'Mentor', c]), empty: 'No active pairings.' }],
      };
    }),

    // ── Cells ─────────────────────────────────────────────────────────────
    safe('Cells', async () => {
      const [cells, cm] = await Promise.all([
        all<{ id: string; name: string; pillar: string | null; leader_id: string | null; is_active: boolean | null }>((f, t) => db.from('cells').select('id,name,pillar,leader_id,is_active').order('name').range(f, t)),
        all<{ cell_id: string; joined_at: string | null }>((f, t) => db.from('cell_members').select('cell_id,joined_at').range(f, t)),
      ]);
      const live = cells.filter(c => c.is_active !== false);
      const per = new Map(tally(cm, x => x.cell_id));
      return {
        title: 'Cells',
        intro: 'Small groups and their size.',
        summary: live.length ? [`There ${live.length === 1 ? 'is' : 'are'} ${plural(live.length, 'active cell')} with ${plural(cm.length, 'member')} between them — ${pct(cm.length, onboardedByEnd.length)} of the community.`] : ['No cells have been set up yet.'],
        charts: charts(topChart('bar', 'Members per cell', live.map(c => [c.name, per.get(c.id) ?? 0] as [string, number]).sort((a, b) => b[1] - a[1]), 8)),
        stats: [
          ['Active cells', n(live.length)],
          ['Members in a cell', n(cm.length)],
          ['Joined a cell this period', n(cm.filter(x => inRange(x.joined_at)).length)],
        ],
        tables: [{ title: 'Cells', columns: ['Cell', 'Pillar', 'Leader', 'Members'], widths: [3, 2, 3, 1], rows: live.map(c => [c.name, cap(c.pillar), c.leader_id ? (name.get(c.leader_id) ?? '—') : '—', per.get(c.id) ?? 0]), empty: 'No cells yet.' }],
      };
    }),

    // ── Forms & feedback ──────────────────────────────────────────────────
    safe('Forms & feedback', async () => {
      const [forms, responses] = await Promise.all([
        all<{ id: string; title: string; is_active: boolean; created_at: string }>((f, t) => db.from('forms').select('id,title,is_active,created_at').range(f, t)),
        all<{ form_id: string; data: Record<string, unknown> }>((f, t) => db.from('form_responses').select('form_id,data').gte('submitted_at', fromIso).lte('submitted_at', toIso).range(f, t)),
      ]);
      const ids = Array.from(new Set(responses.map(r => r.form_id)));
      const fields = ids.length ? await all<Parameters<typeof rowToField>[0] & { form_id: string }>((f, t) => db.from('form_fields').select('id,form_id,label,field_type,options,required,sort_order').in('form_id', ids).range(f, t)) : [];
      const title = new Map(forms.map(f => [f.id, f.title]));
      const rows: Cell[][] = ids.map(id => {
        const rs = responses.filter(r => r.form_id === id);
        const ratings = fields.filter(f => f.form_id === id && f.field_type === 'rating');
        const vals = ratings.flatMap(f => rs.map(r => r.data?.[f.id]).filter((v): v is number => typeof v === 'number'));
        return [title.get(id) ?? 'Form', rs.length, vals.length ? `${(vals.reduce((s, v) => s + v, 0) / vals.length).toFixed(1)} / 5` : '—'];
      }).sort((a, b) => (b[1] as number) - (a[1] as number));
      return {
        title: 'Forms & feedback',
        intro: 'Feedback, check-ins and sign-up forms, and how members answered.',
        summary: responses.length ? [
          `Members sent ${plural(responses.length, 'response')} across ${plural(ids.length, 'form')}.`,
          (() => { const rated = rows.filter(r => r[2] !== '—'); return rated.length ? `Star ratings averaged ${rated.map(r => `${r[2]} for “${r[0]}”`).slice(0, 3).join(', ')}.` : ''; })(),
        ].filter(Boolean) : [`No form responses were received in this period.${forms.filter(f => f.is_active).length ? ` ${plural(forms.filter(f => f.is_active).length, 'form is', 'forms are')} live and waiting for answers.` : ''}`],
        charts: charts(topChart('bar', 'Responses by form', rows.map(r => [String(r[0]), Number(r[1])] as [string, number]), 8)),
        stats: [
          ['Forms created this period', n(forms.filter(f => inRange(f.created_at)).length)],
          ['Forms live now', n(forms.filter(f => f.is_active).length)],
          ['Responses this period', n(responses.length)],
        ],
        tables: [{ title: 'Responses by form', columns: ['Form', 'Responses', 'Average star rating'], widths: [4, 1, 2], rows, empty: 'No form responses in this period.' }],
      };
    }),

    // ── Communication ────────────────────────────────────────────────────
    safe('Communication', async () => {
      const [broadcasts, wa, emails, notes, push] = await Promise.all([
        all<{ recipient_count: number; sent_count: number; failed_count: number }>((f, t) => db.from('group_messages').select('recipient_count,sent_count,failed_count').gte('created_at', fromIso).lte('created_at', toIso).range(f, t)),
        all<{ direction: string }>((f, t) => db.from('whatsapp_messages').select('direction').gte('created_at', fromIso).lte('created_at', toIso).range(f, t)).catch(() => []),
        all<{ status: string; category: string }>((f, t) => db.from('email_queue').select('status,category').gte('created_at', fromIso).lte('created_at', toIso).range(f, t)).catch(() => []),
        all<{ type: string }>((f, t) => db.from('reminders').select('type').gte('created_at', fromIso).lte('created_at', toIso).range(f, t)),
        db.from('push_subscriptions').select('member_id', { count: 'exact', head: true }),
      ]);
      const sentEmails = emails.filter(e => e.status === 'sent');
      // Emails are only counted since the email queue started
      const { data: firstEmail } = await db.from('email_queue').select('created_at').order('created_at', { ascending: true }).limit(1).maybeSingle();
      const emailSince = (firstEmail as { created_at?: string } | null)?.created_at;
      const emailNote = emailSince && emailSince > fromIso ? `Emails are counted from ${day(emailSince)}, when the email queue started.` : undefined;
      return {
        title: 'Communication',
        intro: 'WhatsApp, email and in-app notifications sent to members.',
        summary: [
          broadcasts.length ? `SODE sent ${plural(broadcasts.length, 'WhatsApp broadcast')}, delivered ${n(broadcasts.reduce((s, b) => s + (b.sent_count ?? 0), 0))} times.` : 'No WhatsApp broadcasts were sent in this period.',
          wa.length ? `Members sent ${plural(wa.filter(m => m.direction === 'in').length, 'message')} to the SODE number, and the team sent ${plural(wa.filter(m => m.direction === 'out').length, 'reply', 'replies')}.` : '',
          notes.length ? `${n(notes.length)} in-app notifications went out — most often “${tally(notes, x => cap(x.type))[0][0].toLowerCase()}” — and ${plural(push.count ?? 0, 'device')} receive push alerts.` : '',
        ].filter(Boolean),
        charts: charts(topChart('bar', 'In-app notifications by kind', tally(notes, x => cap(x.type)), 7)),
        stats: [
          ['WhatsApp broadcasts', n(broadcasts.length)],
          ['WhatsApp messages delivered (broadcasts)', n(broadcasts.reduce((s, b) => s + (b.sent_count ?? 0), 0))],
          ['WhatsApp messages received from members', n(wa.filter(m => m.direction === 'in').length)],
          ['WhatsApp replies sent', n(wa.filter(m => m.direction === 'out').length)],
          ['Emails sent', n(sentEmails.length)],
          ['In-app notifications', n(notes.length)],
          ['Devices with push notifications on', n(push.count ?? 0)],
        ],
        tables: [
          { ...breakdown('Emails by kind', 'Kind', tally(sentEmails, e => cap(e.category)), sentEmails.length), note: emailNote },
          breakdown('Notifications by kind', 'Kind', tally(notes, x => cap(x.type)), notes.length),
        ],
      };
    }),

    // ── Points & recognition ─────────────────────────────────────────────
    safe('Points & recognition', async () => {
      const ev = await all<{ member_id: string; points: number; rule_key: string | null }>((f, t) => db.from('point_events').select('member_id,points,rule_key').gte('created_at', fromIso).lte('created_at', toIso).range(f, t));
      const total = ev.reduce((s, e) => s + (e.points ?? 0), 0);
      const per = new Map<string, number>();
      for (const e of ev) per.set(e.member_id, (per.get(e.member_id) ?? 0) + (e.points ?? 0));
      const top3 = Array.from(per.entries()).sort((a, b) => b[1] - a[1]).slice(0, 3);
      const byRule = new Map<string, number>();
      for (const e of ev) byRule.set(e.rule_key ?? 'other', (byRule.get(e.rule_key ?? 'other') ?? 0) + (e.points ?? 0));
      return {
        title: 'Points & recognition',
        intro: 'Points members earned for taking part.',
        summary: total ? [
          `Members earned ${n(total)} points for taking part; ${plural(per.size, 'member')} earned at least one.`,
          top3.length ? `The top earner was ${name.get(top3[0][0]) ?? 'a member'} with ${n(top3[0][1])} points${top3.length > 1 ? `, followed by ${top3.slice(1).map(([id, p]) => `${name.get(id) ?? 'a member'} (${n(p)})`).join(' and ')}` : ''}.` : '',
          (() => { const t = Array.from(byRule.entries()).sort((a, b) => b[1] - a[1])[0]; return t ? `Most points came from “${cap(t[0]).toLowerCase()}” (${pct(t[1], total)}).` : ''; })(),
        ].filter(Boolean) : ['No points were earned in this period.'],
        charts: charts(
          topChart('bar', 'Top 3 members (points)', top3.map(([id, p]) => [name.get(id) ?? 'Member', p] as [string, number]), 3),
          topChart('bar', 'How points were earned', Array.from(byRule.entries()).sort((a, b) => b[1] - a[1]).map(([k, v]) => [cap(k), v] as [string, number]), 7),
        ),
        stats: [['Points awarded', n(total)], ['Members who earned points', n(per.size)]],
        tables: [
          { title: 'Top 3 members', columns: ['Place', 'Member', 'Points earned'], widths: [1, 4, 2], rows: top3.map(([id, p], i) => [['1st', '2nd', '3rd'][i], name.get(id) ?? 'Member', n(p)]), empty: 'No points earned in this period.' },
          { title: 'How points were earned', columns: ['Activity', 'Points'], widths: [4, 1], rows: Array.from(byRule.entries()).sort((a, b) => b[1] - a[1]).map(([k, v]) => [cap(k), n(v)]), empty: 'No points earned in this period.' },
        ],
      };
    }),

    // ── Advocacy & invitations ───────────────────────────────────────────
    safe('Advocacy & invitations', async () => {
      const [posts, shares, clicks, invitations, invites] = await Promise.all([
        all<{ id: string; title: string; published_at: string | null; status: string | null }>((f, t) => db.from('advocacy_posts').select('id,title,published_at,status').range(f, t)),
        all<{ post_id: string; member_id: string; platform: string | null }>((f, t) => db.from('advocacy_shares').select('post_id,member_id,platform').gte('shared_at', fromIso).lte('shared_at', toIso).range(f, t)),
        all<{ is_bot: boolean | null }>((f, t) => db.from('advocacy_clicks').select('is_bot').gte('clicked_at', fromIso).lte('clicked_at', toIso).range(f, t)),
        all<{ stage: string | null; invited_member_id: string | null }>((f, t) => db.from('invitations').select('stage,invited_member_id').gte('created_at', fromIso).lte('created_at', toIso).range(f, t)),
        all<{ stage: string | null; invited_member_id: string | null }>((f, t) => db.from('invites').select('stage,invited_member_id').gte('created_at', fromIso).lte('created_at', toIso).range(f, t)),
      ]);
      const allInv = [...invitations, ...invites];
      const postTitle = new Map(posts.map(p => [p.id, p.title]));
      return {
        title: 'Advocacy & invitations',
        intro: 'Members sharing SODE and inviting friends.',
        summary: [
          shares.length ? `Members shared SODE posts ${plural(shares.length, 'time')}, bringing ${plural(clicks.filter(c => !c.is_bot).length, 'click')}.` : 'No posts were shared by members in this period.',
          allInv.length ? `They sent ${plural(allInv.length, 'invitation')}, and ${plural(allInv.filter(i => i.invited_member_id).length, 'person', 'people')} who were invited joined.` : '',
        ].filter(Boolean),
        stats: [
          ['Advocacy posts published this period', n(posts.filter(p => inRange(p.published_at)).length)],
          ['Shares by members', n(shares.length)],
          ['Clicks on shared links', n(clicks.filter(c => !c.is_bot).length)],
          ['Invitations sent', n(allInv.length)],
          ['Invited people who joined', n(allInv.filter(i => i.invited_member_id).length)],
        ],
        tables: [
          breakdown('Shares by platform', 'Platform', tally(shares, s => cap(s.platform)), shares.length),
          { title: 'Most shared posts', columns: ['Post', 'Shares'], widths: [4, 1], rows: tally(shares, s => s.post_id).slice(0, 5).map(([id, c]) => [postTitle.get(id) ?? 'Post', c]), empty: 'No shares in this period.' },
        ],
      };
    }),

    // ── Finance ───────────────────────────────────────────────────────────
    safe('Finance', async () => {
      const [inPeriod, recurring] = await Promise.all([
        all<Expense>((f, t) => db.from('expenses').select('*').gte('spent_on', from).lte('spent_on', to).order('spent_on').range(f, t)),
        all<Expense>((f, t) => db.from('expenses').select('*').neq('recurring', 'none').lte('spent_on', to).range(f, t)),
      ]);
      const ngn = inPeriod.filter(e => e.currency === 'NGN').map(e => ({ ...e, amount: Number(e.amount) }));
      const total = ngn.reduce((s, e) => s + e.amount, 0);
      const byCat = new Map<string, number>();
      for (const e of ngn) byCat.set(e.category, (byCat.get(e.category) ?? 0) + e.amount);
      const other = inPeriod.filter(e => e.currency !== 'NGN');
      const rec = recurringItems(recurring.map(e => ({ ...e, amount: Number(e.amount) })));
      return {
        title: 'Finance',
        intro: 'What SODE spent in this period, and the ongoing running cost.',
        summary: total ? [
          `SODE spent ${money(total)} in this period across ${plural(ngn.length, 'recorded expense')}.`,
          (() => { const t = Array.from(byCat.entries()).sort((a, b) => b[1] - a[1])[0]; return t ? `The biggest share went to ${t[0].toLowerCase()} (${money(t[1])}, ${pct(t[1], total)}).` : ''; })(),
          rec.length ? `Recurring costs such as hosting add up to about ${money(Math.round(monthlyRunningCost(rec)))} a month.` : '',
        ].filter(Boolean) : ['No spending was recorded for this period. Add expenses under Admin → Finance to see them here.'],
        charts: charts(
          (() => { const c = topChart('doughnut', 'Spending by category', Array.from(byCat.entries()).sort((a, b) => b[1] - a[1]), 6); return c ? { ...c, money: true } : null; })(),
          ngn.length ? { kind: 'column', title: `Spending per ${unit}`, categories: buckets.map(b => b.label), values: bucketCounts(ngn.map(e => e.spent_on), buckets, ngn.map(e => e.amount)), money: true } : null,
        ),
        stats: [
          ['Total spent this period', money(total)],
          ['Estimated monthly running cost', money(Math.round(monthlyRunningCost(rec)))],
          ['Expenses recorded', n(inPeriod.length)],
          ...(other.length ? [['Also spent in other currencies', Array.from(new Set(other.map(e => e.currency))).map(c => money(other.filter(e => e.currency === c).reduce((s, e) => s + Number(e.amount), 0), c)).join(' · ')] as [string, Cell]] : []),
        ],
        tables: [
          { title: 'By category', columns: ['Category', 'Amount', 'Share'], widths: [3, 2, 1], rows: Array.from(byCat.entries()).sort((a, b) => b[1] - a[1]).map(([c, v]) => [c, money(v), pct(v, total)]), empty: 'Nothing recorded in this period.' },
          { title: 'Running costs (recurring)', columns: ['Item', 'Paid to', 'Repeats', 'Amount'], widths: [4, 2, 1, 2], rows: rec.map(e => [e.description, e.paid_to ?? '—', e.recurring === 'monthly' ? 'Monthly' : 'Yearly', money(Number(e.amount), e.currency)]), empty: 'No recurring costs recorded.' },
          { title: 'All expenses this period', columns: ['Date', 'What for', 'Category', 'Amount'], widths: [2, 4, 2, 2], rows: inPeriod.map(e => [day(e.spent_on), e.description, e.category, money(Number(e.amount), e.currency)]), empty: 'Nothing recorded in this period.' },
        ],
      };
    }),
  ]);

  // ── Overview: key takeaways + the headline figure from each section ──────
  const pick = (title: string, label: string): Cell => sections.find(s => s.title === title)?.stats.find(([k]) => k === label)?.[1] ?? '—';
  const line = (title: string, i = 0) => sections.find(s => s.title === title && !s.unavailable)?.summary?.[i];
  const attention = (title: string, re: RegExp) => sections.find(s => s.title === title)?.summary?.find(x => re.test(x));
  const takeaways = [
    line('Members & growth'),
    line('Meetings & attendance'),
    attention('Goals & milestones', /at risk|behind/) ?? line('Goals & milestones'),
    line('Devotion'),
    line('Points & recognition', 1),
    line('Finance'),
  ].filter((x): x is string => !!x);
  const howToRead = [
    'Each section opens with a short summary in plain English (“What this shows”), followed by the key numbers, charts and detailed tables.',
    'Figures count what happened between the dates on the cover. Lines marked “end of period” or “now” show the position on the last day instead.',
    'Percentages of members are out of everyone who had finished signing up by the end of the period.',
  ];

  // Overview charts: participation across the main activities
  const memberTotal = Number(String(pick('Members & growth', 'Members (onboarded, end of period)')).replace(/\D/g, '')) || 0;
  const firstNum = (v: Cell) => Number(String(v).split(' ')[0].replace(/\D/g, '')) || 0;
  const participation: [string, number][] = [
    ['Attended a meeting', firstNum(pick('Meetings & attendance', 'Different members who attended'))],
    ['Did a devotion', firstNum(pick('Devotion', 'Members who did a devotion'))],
    ['Has an active goal', firstNum(pick('Goals & milestones', 'Members with an active goal'))],
    ['Earned points', firstNum(pick('Points & recognition', 'Members who earned points'))],
  ];
  const overview: ReportSection = {
    title: 'Overview',
    intro: `The headline numbers for ${periodLabel}.`,
    summary: takeaways,
    charts: memberTotal ? [{
      kind: 'bar', title: `How many of the ${n(memberTotal)} members took part`,
      categories: participation.map(([k]) => k), values: participation.map(([, v]) => v),
      caption: 'Members counted once per activity, however often they took part.',
    }] : [],
    stats: [
      ['Members (onboarded)', pick('Members & growth', 'Members (onboarded, end of period)')],
      ['New registrations', pick('Members & growth', 'New registrations this period')],
      ['Meetings held', pick('Meetings & attendance', 'Meetings held')],
      ['Average attendance', pick('Meetings & attendance', 'Average attendance per meeting')],
      ['Goals completed', pick('Goals & milestones', 'Goals completed this period')],
      ['Active goals', pick('Goals & milestones', 'Active goals (end of period)')],
      ['Wins logged', pick('Wins', 'Wins logged')],
      ['Devotions completed', pick('Devotion', 'Devotions completed')],
      ['Form responses', pick('Forms & feedback', 'Responses this period')],
      ['Points awarded', pick('Points & recognition', 'Points awarded')],
      ['Total spent', pick('Finance', 'Total spent this period')],
      ['Monthly running cost', pick('Finance', 'Estimated monthly running cost')],
    ],
    tables: [],
  };

  return {
    title: 'SODE Full Report',
    periodLabel,
    from, to,
    generatedAt: new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: LAGOS }),
    howToRead,
    takeaways,
    sections: [overview, ...sections],
  };
}
