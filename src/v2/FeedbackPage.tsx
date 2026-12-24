import { useState, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { usePageLabel } from '../BackLink';
import { FEEDBACK_KINDS, FEEDBACK_LIMITS, type FeedbackKind } from '../feedback';

type Status = 'editing' | 'sending' | 'sent' | 'limit' | 'failed';

const ERRORS: Partial<Record<Status, string>> = {
  limit: 'That’s all the feedback we can take today. Try again tomorrow.',
  failed: 'That didn’t send. Try again.',
};

/** The page someone was on when they chose to send feedback. */
function cameFrom(state: unknown) {
  const from = state && typeof state === 'object' ? (state as { from?: unknown }).from : null;
  return typeof from === 'string' && from.startsWith('/') && !from.startsWith('/feedback') ? from : '';
}

export function FeedbackPage() {
  usePageLabel('Feedback');
  const page = cameFrom(useLocation().state);
  const [kind, setKind] = useState<FeedbackKind>('bug');
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [website, setWebsite] = useState('');
  const [status, setStatus] = useState<Status>('editing');
  const [issue, setIssue] = useState<string | null>(null);

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!text.trim() || status === 'sending') return;
    setStatus('sending');
    try {
      const response = await fetch('/__feedback', {
        method: 'POST',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind, text, name, page, website,
          screen: `${window.innerWidth}×${window.innerHeight}`,
          theme: document.documentElement.dataset.theme,
          browser: navigator.userAgent,
        }),
      });
      if (!response.ok) { setStatus(response.status === 429 ? 'limit' : 'failed'); return; }
      const result = await response.json() as { ok?: boolean; url?: string };
      if (!result.ok) { setStatus('failed'); return; }
      setIssue(result.url?.startsWith('https://github.com/') ? result.url : null);
      setText('');
      setStatus('sent');
    } catch {
      setStatus('failed');
    }
  }

  if (status === 'sent') return <div className="v2-page v2-feedback">
    <div className="v2-title" role="status"><h1>Thanks, got it</h1></div>
    <div className="v2-feedback-actions">
      {issue && <a className="v2-button" href={issue} target="_blank" rel="noreferrer">Follow it on GitHub</a>}
      <button type="button" className="v2-button plain" onClick={() => setStatus('editing')}>Send more</button>
    </div>
  </div>;

  const error = ERRORS[status];
  return <div className="v2-page v2-feedback">
    <div className="v2-title"><h1>Send feedback</h1></div>
    <form className="v2-card" onSubmit={send}>
      <div className="v2-segmented" role="group" aria-label="Kind of feedback">
        {FEEDBACK_KINDS.map(item => <button key={item.id} type="button" aria-pressed={kind === item.id} onClick={() => setKind(item.id)}>{item.label}</button>)}
      </div>
      <label className="v2-field"><span>{FEEDBACK_KINDS.find(item => item.id === kind)!.prompt}</span>
        <textarea rows={6} required maxLength={FEEDBACK_LIMITS.text} value={text} onChange={event => setText(event.target.value)} />
      </label>
      <label className="v2-field"><span>Your name <em>optional</em></span>
        <input type="text" autoComplete="given-name" maxLength={FEEDBACK_LIMITS.name} value={name} onChange={event => setName(event.target.value)} />
      </label>
      <label className="sr-only" aria-hidden="true">Website<input type="text" tabIndex={-1} autoComplete="off" value={website} onChange={event => setWebsite(event.target.value)} /></label>
      {error && <p className="v2-feedback-error" role="alert">{error}</p>}
      <button type="submit" className="v2-button" disabled={!text.trim() || status === 'sending'}>{status === 'sending' ? 'Posting…' : 'Post publicly'}</button>
    </form>
  </div>;
}
