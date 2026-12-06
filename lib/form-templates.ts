// Ready-made forms (Admin → Forms → New form). Deliberately short: mostly
// taps (stars, choices, yes/no) and at most one optional typed answer, so
// members can finish in well under a minute.

import { newField, type FieldType, type FormField } from '@/lib/form-fields';

// A question in a template: its type and wording plus any settings (options,
// rating labels, …). Saved templates keep every setting of the original question.
export type TemplateQuestion = { type: FieldType; label: string; required?: boolean } & Partial<Omit<FormField, 'id' | 'type' | 'label' | 'required'>>;

export interface FormTemplate {
  key: string;
  title: string;
  description: string;
  icon: string;
  blurb: string;
  questions: TemplateQuestion[];
  /** Saved by an admin from one of their forms (app_settings.form_templates) */
  custom?: boolean;
  created_at?: string;
}

// Saved ("Your templates") live in app_settings under this key
export const SAVED_TEMPLATES_KEY = 'form_templates';

// Turn a form's questions into a reusable template
export function templateFromForm(title: string, description: string | null, fields: FormField[]): FormTemplate {
  const questions: TemplateQuestion[] = fields.map(f => {
    const { id: _id, ...rest } = f; // eslint-disable-line @typescript-eslint/no-unused-vars
    return rest;
  });
  return {
    key: `custom_${crypto.randomUUID()}`,
    title: title.trim() || 'My template',
    description: description ?? '',
    icon: 'star',
    blurb: questions.slice(0, 3).map(q => q.label).filter(Boolean).join(' · ') || `${questions.length} questions`,
    questions,
    custom: true,
    created_at: new Date().toISOString(),
  };
}

export const FORM_TEMPLATES: FormTemplate[] = [
  {
    key: 'monthly_feedback',
    title: 'Monthly SODE feedback',
    description: 'How was SODE for you this month? Three quick taps — it helps us plan next month.',
    icon: 'calendarclock',
    blurb: 'Month rating, what helped most, one improvement',
    questions: [
      { type: 'rating', label: 'How was SODE for you this month?', required: true, low_label: 'Poor', high_label: 'Excellent' },
      { type: 'single_select', label: 'What helped you grow the most?', options: ['SODE sessions', 'Daily devotion', 'My cell', 'Mentorship', 'Events'] },
      { type: 'long_text', label: 'One thing we can do better next month', hint: 'Optional' },
    ],
  },
  {
    key: 'yearly_review',
    title: 'Yearly SODE review',
    description: 'Looking back on the year with SODE — your answers shape next year.',
    icon: 'trophy',
    blurb: 'Year rating, where you grew, recommend?, next year',
    questions: [
      { type: 'rating', label: 'Overall, how was your year with SODE?', required: true, low_label: 'Poor', high_label: 'Excellent' },
      { type: 'multi_select', label: 'Where did you grow this year?', options: ['Spiritual', 'Career', 'Business', 'Character'] },
      { type: 'single_select', label: 'Would you recommend SODE to a friend?', required: true, options: ['Definitely', 'Maybe', 'Not yet'] },
      { type: 'long_text', label: 'What should we do differently next year?', hint: 'Optional' },
    ],
  },
  {
    key: 'help_us_improve',
    title: 'Help us improve',
    description: 'Two quick questions: what should SODE get better at first?',
    icon: 'target',
    blurb: 'What to improve first, tell us more',
    questions: [
      { type: 'single_select', label: 'What should we improve first?', required: true, options: ['SODE sessions', 'Communication', 'Events', 'Follow-up & care', 'The app'] },
      { type: 'long_text', label: 'Tell us a bit more', hint: 'Optional — what would make it better?' },
    ],
  },
  {
    key: 'app_feedback',
    title: 'App feedback',
    description: 'Is the SODE app easy to use? Tell us what works and what doesn’t.',
    icon: 'zap',
    blurb: 'How easy, what to fix',
    questions: [
      { type: 'rating', label: 'How easy is the SODE app to use?', required: true, low_label: 'Very hard', high_label: 'Very easy' },
      { type: 'single_select', label: 'What should we fix or add first?', options: ['Logging in', 'Notifications', 'Devotion', 'Goals', 'Forms', 'Nothing — it’s great'] },
      { type: 'short_text', label: 'Anything else?', hint: 'Optional' },
    ],
  },
  {
    key: 'service_feedback',
    title: 'Service feedback',
    description: 'Tell us how today’s service went — it takes less than a minute.',
    icon: 'heart',
    blurb: 'Rating, what stood out, one suggestion',
    questions: [
      { type: 'rating', label: 'How was today’s service?', required: true, low_label: 'Poor', high_label: 'Excellent' },
      { type: 'single_select', label: 'What blessed you most?', options: ['Worship', 'The Word', 'Prayer', 'Fellowship'] },
      { type: 'long_text', label: 'Anything we could do better?', hint: 'Optional' },
    ],
  },
  {
    key: 'session_feedback',
    title: 'SODE session feedback',
    description: 'A quick word on today’s session helps us make the next one better.',
    icon: 'bookopen',
    blurb: 'Helpfulness, key takeaway, follow-up',
    questions: [
      { type: 'rating', label: 'How helpful was today’s session?', required: true, low_label: 'Not helpful', high_label: 'Very helpful' },
      { type: 'short_text', label: 'One thing you’re taking away', hint: 'Optional — a word or a sentence' },
      { type: 'yes_no', label: 'Would you like a follow-up chat about it?' },
    ],
  },
  {
    key: 'event_feedback',
    title: 'Event feedback',
    description: 'Thanks for coming! Three quick questions about the event.',
    icon: 'sparkles',
    blurb: 'Overall rating, come again?, suggestions',
    questions: [
      { type: 'rating', label: 'How would you rate the event overall?', required: true, low_label: 'Poor', high_label: 'Excellent' },
      { type: 'single_select', label: 'Would you come to the next one?', required: true, options: ['Yes', 'Maybe', 'No'] },
      { type: 'long_text', label: 'Any suggestions for next time?', hint: 'Optional' },
    ],
  },
  {
    key: 'weekly_checkin',
    title: 'Weekly check-in',
    description: 'How are you really doing? Your answers go only to the SODE team.',
    icon: 'sprout',
    blurb: 'How you’re doing, where you need support',
    questions: [
      { type: 'rating', label: 'How are you doing this week?', required: true, low_label: 'Struggling', high_label: 'Thriving' },
      { type: 'multi_select', label: 'Where could you use some support?', options: ['Spiritual life', 'Career', 'Business', 'Relationships', 'Health', 'I’m good'] },
      { type: 'long_text', label: 'Anything you’d like us to pray with you about?', hint: 'Optional' },
    ],
  },
  {
    key: 'prayer_request',
    title: 'Prayer request',
    description: 'Share what’s on your heart. We’d love to pray with you.',
    icon: 'heart',
    blurb: 'Request, privacy, reach out',
    questions: [
      { type: 'long_text', label: 'What can we pray with you about?', required: true },
      { type: 'yes_no', label: 'Can we share this with the prayer team?', required: true },
      { type: 'yes_no', label: 'Would you like someone to reach out to you?' },
    ],
  },
  {
    key: 'event_rsvp',
    title: 'Event RSVP',
    description: 'Let us know if you’re coming so we can plan well.',
    icon: 'calendarclock',
    blurb: 'Attending?, number of guests',
    questions: [
      { type: 'single_select', label: 'Will you be attending?', required: true, options: ['Yes, I’ll be there', 'Maybe', 'Sorry, I can’t make it'] },
      { type: 'number', label: 'How many guests are you bringing?', hint: 'Optional — leave blank if none' },
    ],
  },
  {
    key: 'volunteer_signup',
    title: 'Volunteer sign-up',
    description: 'Want to serve? Pick where and how often — we’ll be in touch.',
    icon: 'users',
    blurb: 'Where to serve, how often',
    questions: [
      { type: 'multi_select', label: 'Where would you like to serve?', required: true, options: ['Ushering', 'Choir', 'Media', 'Tech', 'Welfare', 'Protocol'] },
      { type: 'single_select', label: 'How often can you serve?', required: true, options: ['Every week', 'Twice a month', 'Once a month'] },
    ],
  },
  {
    key: 'suggestion_box',
    title: 'Suggestion box',
    description: 'Got an idea to make SODE better? We’re listening.',
    icon: 'message',
    blurb: 'Topic and your idea',
    questions: [
      { type: 'single_select', label: 'What is your idea about?', options: ['Services', 'SODE sessions', 'Events', 'The app', 'Something else'] },
      { type: 'long_text', label: 'Your suggestion', required: true },
    ],
  },
];

// Fresh questions (new ids) for a template
export function templateFields(t: FormTemplate): FormField[] {
  return t.questions.map(q => {
    const base = newField(q.type, q.label);
    return {
      ...base,
      ...q,
      id: base.id,
      required: q.required ?? false,
      ...(q.options ? { options: [...q.options] } : {}),
      ...(q.pillars ? { pillars: [...q.pillars] } : {}),
    };
  });
}
