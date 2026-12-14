import { MAX_CARDS, type CardItem } from './askCards.ts';
import { executeTool, type Session, type ToolRun } from './askRuntime.ts';
import type { Dataset } from './askTools.ts';
import type { ChartSpec } from './chartSpec.ts';
import { cleanSources, LIVE_NOTE, MAX_STORED_SOURCES, MAX_WEB_SEARCHES, SEARCH_EMPTY, SEARCH_FAILED, SEARCH_LIMIT, SEARCH_NOTE, SEARCH_UNAVAILABLE, suggestionHtml, type WebLookup, type WebSource } from './askSearch.ts';

/** The slice of the Firebase AI Logic model that the loop needs, so tests can supply a fake. */
export interface ModelContent { role: string; parts: unknown[] }
export interface ModelFunctionCall { name: string; args?: unknown }
export interface ModelResponse {
  text(): string;
  functionCalls(): ModelFunctionCall[] | undefined;
  candidates?: Array<{ content?: { role?: string; parts?: unknown[] } }>;
}
export interface ModelLike {
  generateContentStream(request: { contents: ModelContent[] }, options?: { signal?: AbortSignal }): Promise<{ stream: AsyncIterable<ModelResponse>; response: Promise<ModelResponse> }>;
}

export type AgentEvent =
  | { type: 'step'; step: number }
  | { type: 'text'; delta: string }
  | { type: 'tool'; name: string; note: string }
  | { type: 'chart'; id: string; spec: ChartSpec; warnings: string[] }
  | { type: 'card'; card: CardItem };

export interface AgentOptions {
  model: ModelLike;
  session: Session;
  /** Model-facing history. It is extended in place and rolled back if the turn fails. */
  contents: ModelContent[];
  message: string;
  onEvent?: (event: AgentEvent) => void;
  signal?: AbortSignal;
  maxSteps?: number;
  maxCharts?: number;
  /** A separate Google Search call. Absent when live lookup is switched off. */
  search?: (query: string, signal?: AbortSignal) => Promise<WebLookup>;
}

export interface AgentResult {
  text: string;
  charts: Array<{ id: string; spec: ChartSpec; warnings: string[] }>;
  cards: CardItem[];
  datasets: Dataset[];
  webSources: WebSource[];
  suggestionsHtml?: string;
  steps: number;
  hitLimit: boolean;
}

export const MAX_STEPS = 16;
export const MAX_HARD_STEPS = 32;
export const MAX_CHARTS = 3;
export const STEP_LIMIT_NOTICE = 'That question needed more steps than I allow. Try narrowing it, for example to one league or a few seasons.';
export const INCOMPLETE_NOTICE = 'I could not put together an answer. Try asking it another way.';
const HARD_STEP_LIMIT_NOTICE = 'That deeper look still needed more steps than I allow. Try narrowing it, for example to one league or a few seasons.';
const HARD_INCOMPLETE_NOTICE = 'I still could not put together an answer. Try asking it another way.';

/** A normal miss can be tried once more. The deeper attempt uses a different notice so it cannot chain. */
export function retryNotice(kind: 'steps' | 'incomplete', effort: 'normal' | 'high') {
  if (effort === 'high') return kind === 'steps' ? HARD_STEP_LIMIT_NOTICE : HARD_INCOMPLETE_NOTICE;
  return kind === 'steps' ? STEP_LIMIT_NOTICE : INCOMPLETE_NOTICE;
}

export function isRetryableNotice(error?: string) {
  return error === STEP_LIMIT_NOTICE || error === INCOMPLETE_NOTICE;
}

export class AgentAborted extends Error {
  constructor() { super('The request was cancelled.'); this.name = 'AgentAborted'; }
}

const safe = <T>(read: () => T): T | undefined => { try { return read(); } catch { return undefined; } };
const asObject = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {});

export async function runAgent(options: AgentOptions): Promise<AgentResult> {
  const { model, session, contents, message, onEvent, signal } = options;
  const maxSteps = options.maxSteps ?? MAX_STEPS;
  const maxCharts = options.maxCharts ?? MAX_CHARTS;
  const checkpoint = contents.length;
  const charts: AgentResult['charts'] = [];
  const cards: CardItem[] = [];
  const datasets: Dataset[] = [];
  const webSources: WebSource[] = [];
  let suggestionsHtml: string | undefined;
  let searches = 0;
  let lastText = '';
  let chartCount = 0;
  contents.push({ role: 'user', parts: [{ text: message }] });
  try {
    for (let step = 1; step <= maxSteps; step += 1) {
      if (signal?.aborted) throw new AgentAborted();
      onEvent?.({ type: 'step', step });
      const { stream, response } = await model.generateContentStream({ contents }, { signal });
      let stepText = '';
      for await (const chunk of stream) {
        if (signal?.aborted) throw new AgentAborted();
        const delta = safe(() => chunk.text()) ?? '';
        if (delta) { stepText += delta; onEvent?.({ type: 'text', delta }); }
      }
      const final = await response;
      const calls = safe(() => final.functionCalls()) ?? [];
      const raw = final.candidates?.[0]?.content;
      // Keep the model's own parts: Gemini 3 thought signatures live there and must be sent back unchanged.
      const parts = raw?.parts?.length
        ? raw.parts
        : [...(stepText ? [{ text: stepText }] : []), ...calls.map(call => ({ functionCall: { name: call.name, args: call.args ?? {} } }))];
      if (parts.length) contents.push({ role: 'model', parts });
      if (stepText.trim()) lastText = stepText;
      if (!calls.length) {
        if (!parts.length) contents.push({ role: 'model', parts: [{ text: lastText || 'I could not produce an answer.' }] });
        return { text: lastText, charts, cards, datasets, webSources, ...(suggestionsHtml ? { suggestionsHtml } : {}), steps: step, hitLimit: false };
      }
      const replies: unknown[] = [];
      for (const call of calls) {
        let run;
        if (call.name === 'web_search') {
          const looked = await lookupWeb(options.search, call.args, signal, searches);
          searches = looked.searches;
          run = looked.run;
          for (const source of looked.sources) {
            if (webSources.length >= MAX_STORED_SOURCES || webSources.some(item => item.url === source.url)) continue;
            webSources.push(source);
          }
          const nextSuggestions = suggestionHtml(looked.suggestionsHtml);
          if (nextSuggestions && !suggestionsHtml?.includes(nextSuggestions)) {
            suggestionsHtml = suggestionHtml(suggestionsHtml ? `${suggestionsHtml}\n${nextSuggestions}` : nextSuggestions) ?? suggestionsHtml;
          }
        } else if (call.name === 'render_chart' && chartCount >= maxCharts) {
          run = { note: 'Drawing a chart', response: { ok: false, error: `Only ${maxCharts} charts are allowed per answer. Answer in text.` } } as ReturnType<typeof executeTool>;
        } else if (call.name === 'show_card' && cards.length >= MAX_CARDS) {
          run = { note: 'Adding a card', response: { ok: false, error: `Only ${MAX_CARDS} cards are allowed per answer. Answer in text.` } } as ReturnType<typeof executeTool>;
        } else {
          try { run = executeTool(session, call.name, call.args); } catch { run = { note: 'Working', response: { ok: false, error: 'That step failed. Try a simpler request.' } } as ReturnType<typeof executeTool>; }
        }
        onEvent?.({ type: 'tool', name: call.name, note: run.note });
        if (run.dataset) datasets.push(run.dataset);
        if (run.chart) {
          chartCount += 1;
          const id = `c${session.next}-${charts.length + 1}-${Date.now().toString(36)}`;
          charts.push({ id, spec: run.chart.spec, warnings: run.chart.warnings });
          onEvent?.({ type: 'chart', id, spec: run.chart.spec, warnings: run.chart.warnings });
        }
        if (run.card) {
          const card = { id: `k${session.next}-${cards.length + 1}-${Date.now().toString(36)}`, spec: run.card };
          cards.push(card);
          onEvent?.({ type: 'card', card });
        }
        replies.push({ functionResponse: { name: call.name, response: run.response } });
      }
      contents.push({ role: 'user', parts: replies });
    }
    // Ran out of steps: close the turn so the history stays valid for the next question.
    contents.push({ role: 'model', parts: [{ text: lastText || STEP_LIMIT_NOTICE }] });
    return { text: lastText, charts, cards, datasets, webSources, ...(suggestionsHtml ? { suggestionsHtml } : {}), steps: maxSteps, hitLimit: true };
  } catch (error) {
    contents.length = checkpoint;
    throw error;
  }
}

async function lookupWeb(search: AgentOptions['search'], rawArgs: unknown, signal: AbortSignal | undefined, searches: number): Promise<{ searches: number; run: ToolRun; sources: WebSource[]; suggestionsHtml?: string }> {
  const rawQuery = asObject(rawArgs).query;
  const query = typeof rawQuery === 'string' ? rawQuery.trim().slice(0, 300) : '';
  const fail = (error: string): ToolRun => ({ note: LIVE_NOTE, response: { ok: false, error } });
  if (!search) return { searches, run: fail(SEARCH_UNAVAILABLE), sources: [] };
  if (!query) return { searches, run: fail('Say what to look up.'), sources: [] };
  if (searches >= MAX_WEB_SEARCHES) return { searches, run: fail(SEARCH_LIMIT), sources: [] };
  try {
    if (signal?.aborted) throw new AgentAborted();
    const lookup = await search(query, signal);
    if (signal?.aborted) throw new AgentAborted();
    const sources = cleanSources(lookup.sources);
    if (!lookup.text.trim()) return { searches: searches + 1, run: fail(SEARCH_EMPTY), sources: [] };
    const again = searches + 1 < MAX_WEB_SEARCHES;
    const note = lookup.truncated
      ? `${SEARCH_NOTE} ${again
        ? 'The passage was cut off before it finished. Call web_search again for only the missing part. Do not tell the user the lookup was incomplete while a lookup is still allowed.'
        : 'The passage was cut off and no further lookup is allowed. Answer from this passage and say what it did not include.'}`
      : SEARCH_NOTE;
    return {
      searches: searches + 1,
      sources: sources.slice(0, 8),
      suggestionsHtml: lookup.suggestionsHtml,
      run: { note: LIVE_NOTE, response: { ok: true, passage: lookup.text.trim(), ...(lookup.truncated ? { incomplete: true } : {}), sources: sources.slice(0, 8), note } },
    };
  } catch (error) {
    if (error instanceof AgentAborted || signal?.aborted) throw error instanceof AgentAborted ? error : new AgentAborted();
    return { searches: searches + 1, run: fail(SEARCH_FAILED), sources: [] };
  }
}

// ---------- History hygiene ----------

const isTextTurn = (content: ModelContent) => content.role === 'user' && content.parts.some(part => typeof asObject(part).text === 'string');

function compactResponse(response: unknown) {
  const body = asObject(response);
  if (typeof body.datasetId === 'string') {
    return {
      datasetId: body.datasetId, title: body.title, rowCount: body.matched ?? body.rowCount,
      columns: Array.isArray(body.columns) ? body.columns.map(column => asObject(column).name ?? column) : undefined,
      summary: body.summary, note: 'Older result, rows removed. Run the query again if you need them.',
    };
  }
  return body.ok === false ? { ok: false, error: body.error ?? 'failed' } : { ok: true, note: 'Older result removed.' };
}

/** Replace bulky tool results from earlier turns with short summaries. Returns a new array; parts are not mutated. */
export function trimHistory(contents: ModelContent[], keepTurns = 2): ModelContent[] {
  const turnStarts = contents.flatMap((content, index) => (isTextTurn(content) ? [index] : []));
  if (turnStarts.length <= keepTurns) return contents;
  const cutoff = turnStarts[turnStarts.length - keepTurns];
  return contents.map((content, index) => {
    if (index >= cutoff || content.role === 'model') return content;
    if (!content.parts.some(part => 'functionResponse' in asObject(part))) return content;
    return {
      ...content,
      parts: content.parts.map(part => {
        const reply = asObject(asObject(part).functionResponse);
        return Object.keys(reply).length ? { ...asObject(part), functionResponse: { ...reply, response: compactResponse(reply.response) } } : part;
      }),
    };
  });
}

/** Drop whole oldest turns until the history fits. Never leaves a dangling tool call. */
export function fitHistory(contents: ModelContent[], maxChars = 90_000): ModelContent[] {
  let current = contents;
  while (JSON.stringify(current).length > maxChars) {
    const starts = current.flatMap((content, index) => (isTextTurn(content) ? [index] : []));
    if (starts.length < 2) break;
    current = current.slice(starts[1]);
  }
  return current;
}

export const turnCount = (contents: ModelContent[]) => contents.filter(isTextTurn).length;

/** Remove the latest question, its tool results, and the datasets that question created. */
export function rewindLastTurn(contents: ModelContent[], session: Session) {
  const starts = contents.flatMap((content, index) => (isTextTurn(content) ? [index] : []));
  if (!starts.length) return;
  const removed = contents.splice(starts[starts.length - 1]);
  for (const id of datasetIdsIn(removed)) {
    session.sources.delete(id);
    session.cache.delete(id);
  }
  let max = 0;
  for (const id of session.sources.keys()) {
    const match = /^ds(\d+)$/.exec(id);
    if (match) max = Math.max(max, Number(match[1]));
  }
  session.next = max + 1;
}

function datasetIdsIn(contents: ModelContent[]) {
  const ids: string[] = [];
  for (const content of contents) {
    for (const part of content.parts) {
      const id = asObject(asObject(asObject(part).functionResponse).response).datasetId;
      if (typeof id === 'string' && /^ds\d{1,4}$/.test(id)) ids.push(id);
    }
  }
  return ids;
}

// ---------- Follow-ups ----------

const MARKER = /(?:^|\n)[\s*_#>-]*follow[- ]?ups?\s*:?[\s*_]*/i;

export function splitFollowUps(text: string): { answer: string; followUps: string[] } {
  const match = MARKER.exec(text);
  if (!match) return { answer: hidePartialMarker(text).trim(), followUps: [] };
  const answer = text.slice(0, match.index).trim();
  const tail = text.slice(match.index + match[0].length);
  const items = tail.split(/\s*\|\s*|\n+/)
    .map(item => item.replace(/^[\s*_\-\u2022\d.)]+/, '').replace(/[*_]+$/g, '').trim())
    .filter(item => item.length >= 6 && item.length <= 140);
  return { answer, followUps: [...new Set(items)].slice(0, 3) };
}

/** While streaming, do not flash a half-typed "Follow-ups:" marker. */
function hidePartialMarker(text: string) {
  const newline = text.lastIndexOf('\n');
  const tail = text.slice(newline + 1).replace(/^[\s*_#>-]+/, '').toLowerCase();
  if (tail.length >= 3 && 'follow-ups:'.startsWith(tail)) return newline >= 0 ? text.slice(0, newline) : '';
  return text;
}
