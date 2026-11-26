import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { discordAnswer, discordCard, discordPrompt, presentTurn } from '../scripts/ask-discord.ts';
import { runAgent, type ModelContent, type ModelFunctionCall, type ModelLike, type ModelResponse } from '../src/history/askAgent.ts';
import { buildLiveSeason } from '../src/history/liveSeason.ts';
import { createSession } from '../src/history/askRuntime.ts';
import { parseArchive, type ArchiveFile } from '../src/history/stats.ts';
import type { LeagueRosterSnapshot, LeagueSummary } from '../src/types.ts';

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const archive = parseArchive(read('../src/history/archive.json') as ArchiveFile);
const summaries = read('../tests/fixtures/week3-summaries.json') as Partial<Record<'premier' | 'championship' | 'league-one', LeagueSummary>>;
const rosters = read('../tests/fixtures/week3-rosters.json') as Partial<Record<'premier' | 'championship' | 'league-one', LeagueRosterSnapshot>>;
const live = buildLiveSeason(summaries, rosters);

interface Step { text?: string; calls?: ModelFunctionCall[] }

function fakeModel(steps: Step[]): ModelLike {
  let requests = 0;
  return {
    async generateContentStream() {
      const step = steps[requests];
      requests += 1;
      if (!step) throw new Error('script exhausted');
      const text = step.text ?? '';
      const calls = step.calls ?? [];
      const parts = [
        ...(text ? [{ text }] : []),
        ...calls.map(call => ({ functionCall: { name: call.name, args: call.args ?? {} } })),
      ];
      const final: ModelResponse = { text: () => text, functionCalls: () => (calls.length ? calls : undefined), candidates: [{ content: { role: 'model', parts } }] };
      async function* chunks() { yield final; }
      return { stream: chunks(), response: Promise.resolve(final) };
    },
  };
}

test('discord keeps markdown, drops color tags, and raises a seed', () => {
  const text = discordAnswer('{#1}{premier}**Jeff**{/premier} has **170**.\n*Two-week totals.*\n__Championship__\n-# 2002 is thin.\n> 170 points\n- Jason\n||a side note||\n`Week 5`\n{#0}Nope {#41}Nope');
  assert.equal(text, '¹**Jeff** has **170**.\n*Two-week totals.*\n__Championship__\n-# 2002 is thin.\n> 170 points\n- Jason\n||a side note||\n`Week 5`\n{#0}Nope {#41}Nope');
  const prompt = discordPrompt('Website rules.');
  assert.match(prompt, /Website rules\./);
  assert.match(prompt, /\*\*bold\*\*/);
  assert.match(prompt, /-# at the very start/);
  assert.match(prompt, /Follow-ups: first question/);
});

test('a card line puts the standing or seed in front of the name and leaves the score after it', () => {
  assert.equal(
    discordCard('Championship week 12: SeanT standing 6 0, Patrick standing 3 29 (in progress, projected 84.91 to 101.22) Patrick leads 3–2 in all competitions.'),
    'Championship week 12: ⁶SeanT 0, ³Patrick 29 (in progress, projected 84.91 to 101.22) Patrick leads 3–2 in all competitions.',
  );
  assert.equal(
    discordCard('JFFL Cup Semifinals (weeks 12-13): seed 30 RonniColin 3, seed 2 Jason 0 (in progress)'),
    'JFFL Cup Semifinals (weeks 12-13): ³⁰RonniColin 3, ²Jason 0 (in progress)',
  );
  assert.equal(discordCard('League One week 12: J-Seitz standing 7 no score yet'), 'League One week 12: ⁷J-Seitz no score yet');
});

test('a discord turn is plain text, a card line, a chart image, and the history to continue', async () => {
  assert.ok(live);
  const session = createSession({ ...archive, live });
  const contents: ModelContent[] = [];
  const result = await runAgent({
    model: fakeModel([
      { calls: [{ name: 'query_seasons', args: { filters: [{ field: 'superBowlChamp', op: 'eq', value: '1' }], groupBy: ['team'], aggregates: [{ fn: 'count', as: 'titles' }], sort: [{ field: 'titles', dir: 'desc' }], limit: 5 } }] },
      { calls: [{ name: 'render_chart', args: { type: 'bar', title: 'Titles', datasetId: 'ds1', x: 'team', y: ['titles'] } }] },
      { calls: [{ name: 'show_card', args: { kind: 'standings', league: 'Premier' } }] },
      { text: '{#1}{premier}Jeff{/premier} has the most. {#12}Jason is next.\nFollow-ups: Who is second?' },
    ]),
    session, contents, message: 'Who won the most Superbowls?',
  });
  const turn = await presentTurn({ result, session, contents, question: 'Who won the most Superbowls?', origin: 'https://example.test', liveMissing: false });
  assert.match(turn.answer, /¹Jeff has the most/);
  assert.match(turn.answer, /¹²Jason is next/);
  assert.equal(turn.answer.includes('{premier}'), false);
  assert.equal(turn.answer.includes('{#1}'), false);
  assert.deepEqual(turn.followUps, ['Who is second?']);
  assert.equal(turn.cards.length, 1);
  assert.match(turn.cards[0].facts, /Premier League/);
  assert.equal(turn.cards[0].url.startsWith('https://example.test/league/premier'), true);
  assert.equal(turn.charts.length, 1);
  assert.equal(turn.charts[0].title, 'Titles');
  assert.equal(Buffer.from(turn.charts[0].png, 'base64').subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.ok(turn.contents.some(item => item.role === 'user'));
  assert.ok(turn.sources.some(item => item.source.tool === 'query_seasons'));
  assert.equal(turn.notice, null);
  assert.ok(turn.turns >= 1);
});
