// Form questions: the types, how they're stored (form_fields.options JSON) and
// small helpers shared by the admin builder (app/(admin)/admin/forms) and the
// member fill page (app/(member)/member/forms/[formId]). Client-safe.

export type FieldType =
  | 'short_text' | 'long_text' | 'rating' | 'single_select' | 'multi_select'
  | 'yes_no' | 'number' | 'date' | 'nps' | 'pillar_picker' | 'member_picker' | 'file_upload';

export interface FormField {
  id: string;
  type: FieldType;
  label: string;
  hint?: string;
  required: boolean;
  options?: string[];
  /** Choice questions: show an "Other" chip with a text box */
  allow_other?: boolean;
  low_label?: string;
  high_label?: string;
  accepted_types?: string[];
  max_size?: string;
  pillars?: string[];
  scope?: string;
  min?: number;
  max?: number;
}

export interface FieldTypeInfo { type: FieldType; label: string; icon: string; desc: string; common: boolean }

// `common` types are shown first in the builder; the rest sit under "More"
export const FIELD_TYPES: FieldTypeInfo[] = [
  { type: 'short_text',    label: 'Short answer',    icon: 'pencil',        desc: 'A word or a sentence',           common: true },
  { type: 'long_text',     label: 'Paragraph',       icon: 'list',          desc: 'A longer, open answer',          common: true },
  { type: 'single_select', label: 'Multiple choice', icon: 'check',         desc: 'Pick one option',                common: true },
  { type: 'multi_select',  label: 'Checkboxes',      icon: 'grid',          desc: 'Pick any that apply',            common: true },
  { type: 'rating',        label: 'Star rating',     icon: 'star',          desc: '1 to 5 stars',                   common: true },
  { type: 'yes_no',        label: 'Yes / No',        icon: 'shieldcheck',   desc: 'A quick yes or no',              common: true },
  { type: 'number',        label: 'Number',          icon: 'zap',           desc: 'A number, e.g. how many',        common: false },
  { type: 'date',          label: 'Date',            icon: 'calendarclock', desc: 'Pick a date',                    common: false },
  { type: 'nps',           label: '0–10 scale',      icon: 'trendingup',    desc: 'How likely to recommend (NPS)',  common: false },
  { type: 'pillar_picker', label: 'Pillar',          icon: 'target',        desc: 'Choose a SODE pillar',           common: false },
  { type: 'member_picker', label: 'Member',          icon: 'users',         desc: 'Pick a member by name',          common: false },
  { type: 'file_upload',   label: 'File upload',     icon: 'download',      desc: 'Attach a file',                  common: false },
];

export const FIELD_TYPE_INFO = Object.fromEntries(FIELD_TYPES.map(f => [f.type, f])) as Record<FieldType, FieldTypeInfo>;

interface RawFieldRow { id: string; label: string; field_type: string; options: unknown; required: boolean; sort_order?: number }

export function rowToField(r: RawFieldRow): FormField {
  const o = (r.options ?? {}) as Record<string, unknown>;
  return {
    id: r.id,
    type: (FIELD_TYPE_INFO[r.field_type as FieldType] ? r.field_type : 'short_text') as FieldType,
    label: r.label,
    required: r.required,
    hint: typeof o.hint === 'string' ? o.hint : undefined,
    options: Array.isArray(o.choices) ? (o.choices as string[]) : undefined,
    // Older forms stored nothing here and showed "Other" by default — keep that
    allow_other: o.allow_other !== false,
    low_label: typeof o.low_label === 'string' ? o.low_label : undefined,
    high_label: typeof o.high_label === 'string' ? o.high_label : undefined,
    accepted_types: Array.isArray(o.accepted_types) ? (o.accepted_types as string[]) : undefined,
    max_size: typeof o.max_size === 'string' ? o.max_size : undefined,
    pillars: Array.isArray(o.pillars) ? (o.pillars as string[]) : undefined,
    scope: typeof o.scope === 'string' ? o.scope : undefined,
    min: typeof o.min === 'number' ? o.min : undefined,
    max: typeof o.max === 'number' ? o.max : undefined,
  };
}

export function fieldToRow(f: FormField, formId: string, sortOrder: number) {
  return {
    id: f.id,
    form_id: formId,
    field_key: f.id,
    label: f.label,
    field_type: f.type,
    required: f.required,
    sort_order: sortOrder,
    options: {
      hint: f.hint || undefined,
      choices: f.options,
      allow_other: f.allow_other === true,
      low_label: f.low_label || undefined,
      high_label: f.high_label || undefined,
      accepted_types: f.accepted_types,
      max_size: f.max_size,
      pillars: f.pillars,
      scope: f.scope,
      min: f.min,
      max: f.max,
    },
  };
}

// A new question of a type, with sensible starting content
export function newField(type: FieldType, label = ''): FormField {
  const base: FormField = { id: crypto.randomUUID(), type, label, required: false };
  switch (type) {
    case 'single_select':
    case 'multi_select': return { ...base, options: ['Option 1', 'Option 2'] };
    case 'rating':       return { ...base, low_label: 'Poor', high_label: 'Excellent' };
    case 'nps':          return { ...base, low_label: 'Not likely', high_label: 'Very likely' };
    case 'pillar_picker': return { ...base, pillars: ['spiritual', 'career', 'business', 'character'] };
    case 'member_picker': return { ...base, scope: 'all' };
    case 'file_upload':  return { ...base, max_size: '5MB' };
    default:             return base;
  }
}

// Rough time to fill in, shown to members ("~1 min")
const SECONDS: Partial<Record<FieldType, number>> = { short_text: 15, long_text: 40, rating: 5, yes_no: 4, single_select: 6, multi_select: 8, nps: 6, number: 8, date: 8 };
export function estimateSeconds(fields: FormField[]): number {
  return Math.max(15, fields.reduce((s, f) => s + (SECONDS[f.type] ?? 12), 0));
}
export function fmtEstimate(seconds: number | null | undefined): string {
  if (!seconds) return '';
  return seconds < 50 ? 'Under a minute' : `About ${Math.round(seconds / 60)} min`;
}

// An answer as readable text (responses table, CSV)
export function answerText(field: FormField, value: unknown, extra?: Record<string, unknown>): string {
  if (value === undefined || value === null || value === '') return '';
  if (field.type === 'rating' && typeof value === 'number') return `${'★'.repeat(value)}${'☆'.repeat(Math.max(0, 5 - value))} (${value}/5)`;
  if (field.type === 'yes_no') return value === true || value === 'yes' ? 'Yes' : value === false || value === 'no' ? 'No' : String(value);
  if (field.type === 'member_picker') return String(extra?.[`${field.id}__name`] ?? value);
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export function isEmptyAnswer(v: unknown): boolean {
  if (v === undefined || v === null) return true;
  if (typeof v === 'string') return v.trim().length === 0;
  if (Array.isArray(v)) return v.length === 0;
  return false;
}
