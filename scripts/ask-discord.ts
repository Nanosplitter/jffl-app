/**
 * One Ask the archive turn for the Discord bot. Reads a JSON question on stdin and writes the
 * answer JSON on stdout. Uses the same tool loop as the site. Gemini is called with GEMINI_API_KEY.
 * The key is never printed.
 *
 *   node --experimental-strip-types scripts/ask-discord.ts
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { INCOMPLETE_NOTICE, STEP_LIMIT_NOTICE, fitHistory, runAgent, splitFollowUps, trimHistory, turnCount, type AgentResult, type ModelContent, type ModelLike, type ModelResponse } from '../src/history/askAgent.ts';
import { buildSystemPrompt, declarationsFor, type LivePromptInfo } from '../src/history/askDeclarations.ts';
import { readGrounding, SEARCH_MAX_OUTPUT_TOKENS, searchSystem, type WebLookup, type WebSource } from '../src/history/askSearch.ts';
import { describeCard } from '../src/history/askCards.ts';
import { createSession, restoreSources, type Session } from '../src/history/askRuntime.ts';
import { resolveChart } from '../src/history/chartBuild.ts';
import { DARK_THEME, createColorMap } from '../src/history/chartKit.ts';
import { datasetOf } from '../src/history/askRuntime.ts';
import { buildLiveSeason } from '../src/history/liveSeason.ts';
import { joinRosterWeeks, rosterWeekId, rosterWeeks, ROSTER_WEEKS, type StoredRoster } from '../src/rosterWeeks.ts';
import { parseArchive, type ArchiveFile } from '../src/history/stats.ts';
import type { Source } from '../src/history/askTools.ts';
import { LEAGUES, type LeagueRosterSnapshot, type LeagueSlug, type LeagueSummary } from '../src/types.ts';
import { renderChartPng } from './chartImage.ts';

const MODEL = process.env.GEMINI_MODEL?.trim() || 'gemini-3.8-flash';
const ORIGIN = (process.env.SITE_ORIGIN?.trim() || 'https://jffl.org').replace(/\/$/, '');
const ROOT = new URL('..', import.meta.url);

export interface DiscordCard { facts: string; url: string }
export interface DiscordChart { title: string; png: string }
export interface DiscordTurn {
  answer: string;
  followUps: string[];
  cards: DiscordCard[];
  charts: DiscordChart[];
  contents: ModelContent[];
  sources: Array<{ id: string; source: Source }>;
  webSources: WebSource[];
  turns: number;
  notice: string | null;
}

const SUPERSCRIPT = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const INK_TAG = /\{(\/?)(?:premier|championship|league-one|jffl|combined|red|purple|orange)\}/gi;
const PLACE = /\{#(\d{1,2})\}/g;

/**
 * Discord markdown the model may use. Appended only for the bot, so the website prompt stays unchanged.
 * The website style line that forbids headings is overridden here.
 */
export const DISCORD_STYLE = `Discord formatting
This reply is posted in Discord. Ignore the website style line that forbids headings. Do not use color tags or braces around names. Keep a seed or standing as {#2}Jason, with no space: the braces are removed and the number is shown raised.

Discord renders these marks. Use them when they make the answer easier to scan, and leave an ordinary sentence alone:
- **bold** for the record, score, or name the question asked about. *italic* or _italic_ for a short aside. ***bold italic*** when both apply.
- __underline__ for one label being compared. ~~strikethrough~~ for a figure that no longer stands. __**underline bold**__ and __*underline italic*__ when a combination is clearer than another sentence.
- \`inline code\` for a short literal such as a week label. A fenced block, three backticks on their own lines, only for a few aligned rows. Never put the answer itself in a code block.
- # , ## , or ### at the start of a line, then a space, only when the answer has two or more distinct parts.
- -# at the very start of a line, then a space, for one muted note, such as a missing season or a two-week cup total.
- > at the start of a line for a one-line quotation. Do not use >>> , because that quotes the rest of the message.
- A line starting with "- " for a short list. Do not start a list line with "* ".
- ||spoiler|| only around a side detail. Never hide the result the question asked for.
- [label](url) only for a url a tool returned. Never invent a link.

No emojis and no tables. The last line is still exactly "Follow-ups: first question | second question | third question", with no markdown on that line.`;

/** Discord has no superscript style. These digits render raised, which is how a seed sits by a name. */
const superscript = (value: string) => value.replace(/\d/g, digit => SUPERSCRIPT[Number(digit)] ?? digit);

/** Leaves Discord markdown in place, drops league color tags, and raises a seed or standing. */
export function discordAnswer(text: string) {
  return text
    .replace(/\r/g, '')
    .replace(INK_TAG, '')
    .replace(PLACE, (whole, digits: string) => {
      const value = Number(digits);
      if (value < 1 || value > 40) return whole;
      return superscript(String(value));
    })
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function discordPrompt(base: string) {
  return `${base}\n\n${DISCORD_STYLE}`;
}

/**
 * A card fact says "SeanT standing 6 0", which reads as two scores. The rank or seed
 * belongs in front of the name, and the number after the name stays the score.
 */
export function discordCard(facts: string) {
  const marked = facts
    .replace(/([\w'.-]+) standing (\d{1,2})\b/g, (_, name: string, rank: string) => `{#${rank}}${name}`)
    .replace(/\bseed (\d{1,2}) ([\w'.-]+)/g, (_, seed: string, name: string) => `{#${seed}}${name}`);
  return discordAnswer(marked);
}

export async function presentTurn(options: {
  result: AgentResult;
  session: Session;
  contents: ModelContent[];
  question: string;
  origin?: string;
  liveMissing?: boolean;
}): Promise<DiscordTurn> {
  const origin = (options.origin ?? ORIGIN).replace(/\/$/, '');
  const split = splitFollowUps(options.result.text);
  let answer = discordAnswer(split.answer);
  if (options.result.hitLimit) answer = answer ? `${answer}\n\n${STEP_LIMIT_NOTICE}` : STEP_LIMIT_NOTICE;
  if (!answer) answer = INCOMPLETE_NOTICE;
  const notice = options.liveMissing ? 'The 2026 season is not loaded right now.' : null;
  if (notice) answer = `${answer}\n\n${notice}`;
  const summaries = options.session.ctx.archive.live?.summaries ?? {};
  const cards = options.result.cards.flatMap(card => {
    const described = describeCard(summaries, card.spec);
    if (!described) return [];
    const path = described.url.startsWith('/') ? described.url : `/${described.url}`;
    return [{ facts: discordCard(described.facts), url: `${origin}${path}` }];
  });
  const charts: DiscordChart[] = [];
  const webSources = options.result.webSources;
  const color = createColorMap(() => DARK_THEME.palette);
  for (const chart of options.result.charts) {
    try {
      const resolved = resolveChart(chart.spec, {
        dataset: id => datasetOf(options.session, id),
        archive: options.session.ctx.archive,
        theme: DARK_THEME,
        color,
      });
      if (resolved.kind !== 'echarts' || !resolved.option) continue;
      const png = await renderChartPng(resolved.option, resolved.title, resolved.subtitle, resolved.height);
      charts.push({ title: resolved.title, png: png.toString('base64') });
    } catch (error) {
      console.error(error instanceof Error ? error.message : 'The chart could not be drawn.');
    }
  }
  const contents = trimHistory(fitHistory(options.contents));
  return {
    answer, followUps: split.followUps, cards, charts, contents,
    sources: [...options.session.sources].map(([id, source]) => ({ id, source })),
    webSources,
    turns: turnCount(contents), notice,
  };
}

function readEnvFile(url: URL) {
  let text = '';
  try { text = readFileSync(url, 'utf8'); } catch { return; }
  for (const line of text.split('\n')) {
    const stripped = line.trim();
    if (!stripped || stripped.startsWith('#') || !stripped.includes('=')) continue;
    const index = stripped.indexOf('=');
    const key = stripped.slice(0, index).trim();
    const value = stripped.slice(index + 1).trim().replace(/^['"]|['"]$/g, '');
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}

function firebaseConfig() {
  readEnvFile(new URL('./functions/.env.local', ROOT));
  readEnvFile(new URL('./.env.local', ROOT));
  const projectId = process.env.VITE_FIREBASE_PROJECT_ID?.trim();
  const apiKey = process.env.VITE_FIREBASE_API_KEY?.trim();
  return projectId && apiKey ? { projectId, apiKey } : null;
}

function fireValue(value: unknown): unknown {
  const item = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  if ('nullValue' in item) return null;
  if (typeof item.stringValue === 'string') return item.stringValue;
  if (typeof item.booleanValue === 'boolean') return item.booleanValue;
  if (typeof item.integerValue === 'string' || typeof item.integerValue === 'number') return Number(item.integerValue);
  if (typeof item.doubleValue === 'number' || typeof item.doubleValue === 'string') return Number(item.doubleValue);
  if (typeof item.timestampValue === 'string') return item.timestampValue;
  if (item.arrayValue && typeof item.arrayValue === 'object') {
    const values = (item.arrayValue as { values?: unknown[] }).values ?? [];
    return values.map(fireValue);
  }
  if (item.mapValue && typeof item.mapValue === 'object') return fireFields((item.mapValue as { fields?: Record<string, unknown> }).fields ?? {});
  return null;
}

function fireFields(fields: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) out[key] = fireValue(value);
  return out;
}

function liveLog(message: string) {
  console.error(`live: ${message}`);
}

async function readDoc(projectId: string, apiKey: string, collection: string, id: string) {
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/%28default%29/documents/${collection}/${id}`;
  const response = await fetch(url, { headers: { 'X-Goog-Api-Key': apiKey }, signal: AbortSignal.timeout(20000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Firestore returned ${response.status}`);
  const body = await response.json() as { fields?: Record<string, unknown> };
  return fireFields(body.fields ?? {});
}

function validSummary(value: Record<string, unknown>, slug: LeagueSlug) {
  return value.schemaVersion === 1 && value.slug === slug && typeof value.updatedAt === 'string' && Array.isArray(value.teams) && Array.isArray(value.matchups) && Array.isArray(value.scoring);
}

function validRoster(value: Record<string, unknown>, slug: LeagueSlug) {
  return value.schemaVersion === 1 && value.slug === slug && Array.isArray(value.players);
}

async function loadLive() {
  const config = firebaseConfig();
  if (!config) {
    liveLog('firebase config missing');
    return null;
  }
  try {
    const summaries = {} as Partial<Record<LeagueSlug, LeagueSummary>>;
    const rosters = {} as Partial<Record<LeagueSlug, LeagueRosterSnapshot>>;
    for (const { slug } of LEAGUES) {
      try {
        const summary = await readDoc(config.projectId, config.apiKey, 'publicLeagues', slug);
        if (summary && validSummary(summary, slug)) summaries[slug] = summary as unknown as LeagueSummary;
        else liveLog(`${slug} summary ${summary ? 'invalid' : 'missing'}`);
      } catch (error) {
        liveLog(`${slug} summary ${error instanceof Error ? error.message : 'failed'}`);
      }
      try {
        const main = await readDoc(config.projectId, config.apiKey, 'publicRosters', slug) as StoredRoster | null;
        const weeks = main ? rosterWeeks(main) : [];
        const roster = main && (weeks.length ? joinRosterWeeks(main, await Promise.all(weeks.map(week => readDoc(config.projectId, config.apiKey, ROSTER_WEEKS, rosterWeekId(main.season!, slug, week))))) : main) as Record<string, unknown> | null;
        if (roster && validRoster(roster, slug)) rosters[slug] = roster as unknown as LeagueRosterSnapshot;
        else liveLog(`${slug} roster ${roster ? 'invalid' : 'missing'}`);
      } catch (error) {
        liveLog(`${slug} roster ${error instanceof Error ? error.message : 'failed'}`);
      }
    }
    if (!LEAGUES.some(meta => summaries[meta.slug])) {
      liveLog('no league summary');
      return null;
    }
    const live = buildLiveSeason(summaries, rosters);
    liveLog(live ? `week ${live.week}` : 'empty');
    return live;
  } catch (error) {
    liveLog(error instanceof Error ? error.message : 'failed');
    return null;
  }
}

function redact(detail: string) {
  return detail.replace(/key=[^&\s]+/gi, 'key=redacted').replace(/AIza[\w-]*/g, 'redacted');
}

function fail(code: string, detail: string): never {
  console.error(`ERROR ${code}`);
  console.error(redact(detail));
  process.exit(1);
}

function restModel(system: string, apiKey: string): ModelLike {
  return {
    async generateContentStream(request, options) {
      const url = `${process.env.GEMINI_API_BASE ?? 'https://generativelanguage.googleapis.com'}/v1beta/models/${encodeURIComponent(MODEL)}:streamGenerateContent?alt=sse`;
      const body = {
        systemInstruction: { parts: [{ text: system }] },
        tools: [{ functionDeclarations: declarationsFor(true) }],
        contents: request.contents,
        generationConfig: { maxOutputTokens: 32768, thinkingConfig: { thinkingLevel: 'low' } },
      };
      let response: Response;
      try {
        response = await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify(body),
          signal: options?.signal,
        });
      } catch (error) {
        fail('failed', error instanceof Error ? error.message : 'The connection dropped.');
      }
      if (response.status === 429) fail('busy', 'Gemini returned 429');
      if (response.status === 401 || response.status === 403) fail('setup', `Gemini returned ${response.status}`);
      if (!response.ok || !response.body) fail('failed', `Gemini returned ${response.status}`);
      const all: unknown[] = [];
      let finish: (value: ModelResponse) => void = () => {};
      const done = new Promise<ModelResponse>(resolve => { finish = resolve; });
      const view = (parts: unknown[]): ModelResponse => ({
        text: () => parts.map(part => ((part as { text?: string; thought?: boolean }).thought ? '' : (part as { text?: string }).text ?? '')).join(''),
        functionCalls: () => {
          const calls = parts.flatMap(part => {
            const call = (part as { functionCall?: { name: string; args?: unknown } }).functionCall;
            return call ? [call] : [];
          });
          return calls.length ? calls : undefined;
        },
        candidates: [{ content: { role: 'model', parts } }],
      });
      async function* stream() {
        const reader = response.body!.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        for (;;) {
          const next = await reader.read();
          if (next.value) buffer += decoder.decode(next.value, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = next.done ? '' : lines.pop() ?? '';
          for (const line of lines) {
            if (!line.startsWith('data:')) continue;
            const chunk = JSON.parse(line.slice(5)) as { candidates?: Array<{ content?: { parts?: unknown[] } }> };
            const parts = chunk.candidates?.[0]?.content?.parts ?? [];
            all.push(...parts);
            if (parts.length) yield view(parts);
          }
          if (next.done) break;
        }
        finish(view(all));
      }
      return { stream: stream(), response: done };
    },
  };
}

async function restSearch(query: string, apiKey: string, signal?: AbortSignal): Promise<WebLookup> {
  const url = `${process.env.GEMINI_API_BASE ?? 'https://generativelanguage.googleapis.com'}/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: searchSystem() }] },
      tools: [{ googleSearch: {} }],
      contents: [{ role: 'user', parts: [{ text: query }] }],
      generationConfig: { maxOutputTokens: SEARCH_MAX_OUTPUT_TOKENS },
    }),
    signal,
  });
  if (!response.ok) {
    console.error(`live: search returned ${response.status}`);
    throw new Error(`Gemini returned ${response.status}`);
  }
  const lookup = readGrounding(await response.json());
  if (!lookup.text.trim()) {
    console.error('live: search returned no passage');
    throw new Error('empty');
  }
  return lookup;
}

function asContents(value: unknown): ModelContent[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is ModelContent => typeof item === 'object' && item !== null && typeof (item as ModelContent).role === 'string' && Array.isArray((item as ModelContent).parts));
}

function asSources(value: unknown): Array<{ id: string; source: Source }> {
  if (!Array.isArray(value)) return [];
  return value.flatMap(item => {
    const row = (typeof item === 'object' && item !== null ? item : {}) as { id?: unknown; source?: { tool?: unknown; args?: unknown } };
    if (typeof row.id !== 'string' || !row.source || typeof row.source.tool !== 'string' || typeof row.source.args !== 'object' || row.source.args === null) return [];
    return [{ id: row.id, source: { tool: row.source.tool, args: row.source.args as Record<string, unknown> } }];
  });
}

let archiveBase: ReturnType<typeof parseArchive> | null = null;
function baseArchive() {
  archiveBase ??= parseArchive(JSON.parse(readFileSync(new URL('./src/history/archive.json', ROOT), 'utf8')) as ArchiveFile);
  return archiveBase;
}

async function main() {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) fail('setup', 'GEMINI_API_KEY is not set');
  let input: { question?: unknown; contents?: unknown; sources?: unknown; origin?: unknown };
  try { input = JSON.parse(readFileSync(0, 'utf8')) as typeof input; } catch { fail('failed', 'The question was not valid JSON.'); }
  const question = typeof input.question === 'string' ? input.question.trim() : '';
  if (!question) fail('failed', 'The question was empty.');
  const live = await loadLive();
  const session = createSession({ ...baseArchive(), live });
  restoreSources(session, asSources(input.sources));
  const contents = trimHistory(fitHistory(asContents(input.contents)));
  const info: LivePromptInfo | null = live && { season: live.season, week: live.week, asOf: live.asOf, players: live.players.length > 0 };
  let result: AgentResult;
  try {
    result = await runAgent({
      model: restModel(discordPrompt(buildSystemPrompt(session.managers, info, { web: true })), key),
      session, contents, message: question,
      search: (query, signal) => restSearch(query, key, signal),
    });
  } catch (error) {
    fail('failed', error instanceof Error ? error.message : 'The answer failed.');
  }
  const origin = typeof input.origin === 'string' && input.origin.trim() ? input.origin : ORIGIN;
  const payload = await presentTurn({ result, session, contents, question, origin, liveMissing: !live });
  process.stdout.write(JSON.stringify(payload));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => fail('failed', error instanceof Error ? error.message : 'The answer failed.'));
}
