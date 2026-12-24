import { createHmac, createSign } from 'node:crypto';
import { feedbackIssueBody, feedbackIssueTitle, parseFeedback, type Feedback } from '../../src/feedback.ts';

const REPO = 'Nanosplitter/jffl-app';
export const VISITOR_DAILY_LIMIT = 5;
export const SITE_DAILY_LIMIT = 40;

export interface GitHubApp { id: string; privateKey: string; installationId: string }
export interface FeedbackResult { status: number; body: Record<string, unknown> }

export interface FeedbackDeps {
  /** Counts this message against today's limits. False means a limit is already used up. */
  allow(visitor: string): Promise<boolean>;
  /** Keeps the message before GitHub is called, so a failed issue never loses it. */
  save(feedback: Feedback): Promise<{ update(fields: Record<string, unknown>): Promise<unknown> }>;
  file(feedback: Feedback): Promise<{ number: number; url: string }>;
}

export async function handleFeedback(method: string, body: unknown, visitor: string, deps: FeedbackDeps): Promise<FeedbackResult> {
  if (method !== 'POST') return { status: 405, body: { error: 'method' } };
  // People never see this field. A script that fills in every field does.
  if (body && typeof body === 'object' && (body as { website?: unknown }).website) return { status: 200, body: { ok: true } };
  const feedback = parseFeedback(body);
  if (!feedback) return { status: 400, body: { error: 'invalid' } };
  if (!await deps.allow(visitor)) return { status: 429, body: { error: 'limit' } };
  const saved = await deps.save(feedback);
  try {
    const issue = await deps.file(feedback);
    await saved.update({ issueStatus: 'created', issueNumber: issue.number, issueUrl: issue.url });
    return { status: 200, body: { ok: true, url: issue.url } };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`JFFL feedback was saved but no GitHub issue was made: ${reason}`);
    await saved.update({ issueStatus: 'failed', issueError: reason.slice(0, 1000) });
    // The message is stored, so asking the visitor to send it again would only make a duplicate.
    return { status: 200, body: { ok: true } };
  }
}

/** A daily code for a visitor. The address itself is never stored. */
export function visitorCode(address: string, secret: string, day: string) {
  return createHmac('sha256', secret).update(`${day}:${address}`).digest('hex').slice(0, 20);
}

export function withinLimits(counts: Record<string, number>, visitor: string) {
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  return total < SITE_DAILY_LIMIT && (counts[visitor] ?? 0) < VISITOR_DAILY_LIMIT;
}

const base64Url = (value: string) => Buffer.from(value).toString('base64url');

export function appToken(app: GitHubApp, now = Math.floor(Date.now() / 1000)) {
  const unsigned = `${base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${base64Url(JSON.stringify({ iat: now - 60, exp: now + 540, iss: app.id }))}`;
  return `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(app.privateKey.replace(/\\n/g, '\n'), 'base64url')}`;
}

async function github(path: string, token: string, body?: unknown) {
  const response = await fetch(`https://api.github.com${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'jffl-feedback',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}: ${(await response.text()).slice(0, 500)}`);
  return await response.json() as Record<string, unknown>;
}

export async function createIssue(feedback: Feedback, app: GitHubApp) {
  const access = await github(`/app/installations/${app.installationId}/access_tokens`, appToken(app), {
    repositories: [REPO.split('/')[1]],
    permissions: { issues: 'write' },
  });
  const issue = await github(`/repos/${REPO}/issues`, String(access.token), {
    title: feedbackIssueTitle(feedback),
    body: feedbackIssueBody(feedback),
    labels: ['feedback'],
    assignees: ['Nanosplitter'],
  });
  return { number: Number(issue.number), url: String(issue.html_url) };
}
