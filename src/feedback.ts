/** What a visitor can send from the feedback page, shared by the page and the function that files it. */
export const FEEDBACK_KINDS = [
  { id: 'bug', label: 'Problem', prompt: 'What went wrong?', tag: 'Bug' },
  { id: 'idea', label: 'Idea', prompt: 'What would you like to see?', tag: 'Idea' },
  { id: 'other', label: 'Other', prompt: 'What’s on your mind?', tag: 'Feedback' },
] as const;

export type FeedbackKind = typeof FEEDBACK_KINDS[number]['id'];

export const FEEDBACK_LIMITS = { text: 4000, name: 40, page: 200, detail: 300 } as const;

export interface Feedback {
  kind: FeedbackKind;
  text: string;
  name: string;
  page: string;
  screen: string;
  theme: string;
  browser: string;
}

const line = (value: unknown, max: number) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';

/** Returns null for anything the form could not have sent. */
export function parseFeedback(value: unknown): Feedback | null {
  if (!value || typeof value !== 'object') return null;
  const body = value as Record<string, unknown>;
  const kind = FEEDBACK_KINDS.find(item => item.id === body.kind)?.id;
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!kind || !text || text.length > FEEDBACK_LIMITS.text) return null;
  const page = line(body.page, FEEDBACK_LIMITS.page);
  return {
    kind,
    text,
    name: line(body.name, FEEDBACK_LIMITS.name),
    page: page.startsWith('/') ? page : '',
    screen: line(body.screen, 20),
    theme: body.theme === 'dark' ? 'dark' : body.theme === 'light' ? 'light' : '',
    browser: line(body.browser, FEEDBACK_LIMITS.detail),
  };
}

/** A code block the text cannot close, so a visitor cannot add headings, links, or @mentions to the issue. */
export function fenceText(text: string) {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map(run => run.length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return `${fence}text\n${text}\n${fence}`;
}

export function feedbackIssueTitle(feedback: Feedback) {
  const tag = FEEDBACK_KINDS.find(item => item.id === feedback.kind)!.tag;
  const text = feedback.text.replace(/\s+/g, ' ');
  return `[${tag}] ${text.length > 80 ? `${text.slice(0, 79).trimEnd()}…` : text}`;
}

export function feedbackIssueBody(feedback: Feedback) {
  const details = [
    ['From', feedback.name],
    ['Page', feedback.page],
    ['Screen', feedback.screen],
    ['Theme', feedback.theme],
    ['Browser', feedback.browser],
  ].filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`);
  return [
    fenceText(feedback.text),
    ...(details.length ? [fenceText(details.join('\n'))] : []),
    'Sent from the feedback page on jffl.org.',
  ].join('\n\n');
}
