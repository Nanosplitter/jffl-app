import assert from 'node:assert/strict';
import { createVerify, generateKeyPairSync } from 'node:crypto';
import { createRequire } from 'node:module';
import test from 'node:test';
import { feedbackIssueBody, feedbackIssueTitle, fenceText, parseFeedback } from '../src/feedback.ts';
import { appToken, handleFeedback, SITE_DAILY_LIMIT, visitorCode, VISITOR_DAILY_LIMIT, withinLimits, type FeedbackDeps } from '../functions-social/src/feedback.ts';

const sent = { kind: 'bug', text: ' The table is cut off ', name: 'Wayne', page: '/tables', screen: '390×844', theme: 'dark', browser: 'Safari' };

function deps(options: { allowed?: boolean; fail?: boolean } = {}) {
  const updates: Record<string, unknown>[] = [];
  const saved: unknown[] = [];
  const value: FeedbackDeps = {
    allow: async () => options.allowed ?? true,
    save: async feedback => { saved.push(feedback); return { update: async fields => updates.push(fields) }; },
    file: async () => { if (options.fail) throw new Error('GitHub answered 502'); return { number: 7, url: 'https://github.com/x/y/issues/7' }; },
  };
  return { value, updates, saved };
}

test('keeps only what the form can send', () => {
  assert.equal(parseFeedback(sent)?.text, 'The table is cut off');
  assert.equal(parseFeedback({ ...sent, kind: 'admin' }), null);
  assert.equal(parseFeedback({ ...sent, text: '   ' }), null);
  assert.equal(parseFeedback({ ...sent, text: 'x'.repeat(4001) }), null);
  assert.equal(parseFeedback({ ...sent, page: 'https://example.com' })?.page, '');
  assert.equal(parseFeedback({ ...sent, name: 'A\n# B' })?.name, 'A # B');
  assert.equal(parseFeedback(null), null);
});

test('visitor text cannot leave its block in the issue', () => {
  const text = 'hi\n```\n# Title\n@someone\n````';
  assert.ok(fenceText(text).startsWith('`````text\n'));
  assert.ok(fenceText(text).endsWith('\n`````'));
  const body = feedbackIssueBody(parseFeedback({ ...sent, text, name: '```@someone' })!);
  assert.match(body, /````text\nFrom: ```@someone\n/);
});

test('titles stay short', () => {
  assert.equal(feedbackIssueTitle(parseFeedback(sent)!), '[Bug] The table is cut off');
  assert.ok(feedbackIssueTitle(parseFeedback({ ...sent, kind: 'idea', text: 'word '.repeat(60) })!).length <= 87);
});

test('files an issue and records it', async () => {
  const fake = deps();
  const result = await handleFeedback('POST', sent, 'v', fake.value);
  assert.deepEqual(result, { status: 200, body: { ok: true, url: 'https://github.com/x/y/issues/7' } });
  assert.equal(fake.updates[0].issueStatus, 'created');
});

test('a GitHub failure keeps the message and logs an error', async context => {
  const log = context.mock.method(console, 'error', () => {});
  const fake = deps({ fail: true });
  assert.equal((await handleFeedback('POST', sent, 'v', fake.value)).status, 200);
  assert.equal(fake.saved.length, 1);
  assert.equal(fake.updates[0].issueStatus, 'failed');
  assert.equal(log.mock.callCount(), 1);
});

test('refuses bad requests before saving anything', async () => {
  for (const [method, body, allowed, status] of [['GET', sent, true, 405], ['POST', {}, true, 400], ['POST', sent, false, 429], ['POST', { ...sent, website: 'spam' }, true, 200]] as const) {
    const fake = deps({ allowed });
    assert.equal((await handleFeedback(method, body, 'v', fake.value)).status, status);
    assert.equal(fake.saved.length, 0);
  }
});

test('limits each visitor and the whole site per day', () => {
  assert.equal(withinLimits({ a: VISITOR_DAILY_LIMIT }, 'a'), false);
  assert.equal(withinLimits({ a: VISITOR_DAILY_LIMIT }, 'b'), true);
  assert.equal(withinLimits(Object.fromEntries(Array.from({ length: SITE_DAILY_LIMIT }, (_, i) => [`v${i}`, 1])), 'new'), false);
  assert.notEqual(visitorCode('1.2.3.4', 's', '2026-12-24'), visitorCode('1.2.3.4', 's', '2026-12-25'));
});

test('signs the GitHub App token, with real or escaped newlines in the key', () => {
  const keys = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  for (const privateKey of [keys.privateKey, keys.privateKey.replace(/\n/g, '\\n')]) {
    const [head, payload, signature] = appToken({ id: '42', privateKey, installationId: '1' }, 1000).split('.');
    assert.equal(createVerify('RSA-SHA256').update(`${head}.${payload}`).verify(keys.publicKey, signature, 'base64url'), true);
    assert.equal(JSON.parse(Buffer.from(payload, 'base64url').toString()).iss, '42');
  }
});

test('reads the pages to screenshot from commit messages', () => {
  const { parseShots } = createRequire(import.meta.url)('../scripts/feedback-shots.cjs');
  assert.deepEqual(parseShots('Fix it\n\nCloses #3\n\nShot: /tables\nShot: /tables\nShot: /cups/jffl | click text=Final\n'), [
    { path: '/tables', steps: [] },
    { path: '/cups/jffl', steps: [{ action: 'click', selector: 'text=Final' }] },
  ]);
  assert.deepEqual(parseShots('Shot: / | mark a[href="/"] -> Now blue')[0].steps, [{ action: 'mark', selector: 'a[href="/"]', caption: 'Now blue' }]);
  assert.throws(() => parseShots('Shot: / | mark a'));
  assert.deepEqual(parseShots('Fix it'), [{ path: '/', steps: [] }]);
  assert.throws(() => parseShots('Shot: / | hover a'));
});
