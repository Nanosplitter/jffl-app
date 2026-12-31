import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderEmail } from '../src/history/emailCopy.ts';

test('an email copy keeps the question, formatting, chart picture, and table', () => {
  const image = 'data:image/png;base64,aaaa';
  const { html, plain } = renderEmail({
    question: 'Who scored the lowest?',
    answer: 'Jeff did it **most** often.\n\n- Week 3\n- Week 9\n\n<script>alert(1)</script>',
    pieces: [
      { title: 'Weekly lows', subtitle: 'Regular season', image, imageWidth: 800, caveats: ['Ties count.'] },
      { title: 'Counts', table: { columns: ['Team', 'Weeks'], rows: [['A&B', 3], ['<c>', null], ...Array.from({ length: 40 }, () => ['X', 1])] } },
    ],
  });
  assert.match(html, /<b style="font-weight:bold;color:#000000;-webkit-text-fill-color:#000000;">Who scored the lowest\?<\/b>/);
  assert.match(html, /<b style="font-weight:bold;color:#000000;-webkit-text-fill-color:#000000;">most<\/b>/);
  assert.match(html, /<li style="background-color:transparent;color:#151719;-webkit-text-fill-color:#151719;">Week 3<\/li>/);
  assert.match(html, /src="data:image\/png;base64,aaaa"/);
  assert.match(html, /width="800"/);
  assert.match(html, /Ties count\./);
  assert.match(html, /A&amp;B/);
  assert.match(html, /&lt;c&gt;/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.doesNotMatch(html, /background(?:-color)?:(?!transparent)/);
  assert.match(html, /Showing 40 of 42 rows/);
  assert.match(plain, /^Who scored the lowest\?/);
  assert.match(plain, /- Week 3/);
  assert.match(plain, /Weekly lows/);
  assert.match(plain, /Team\tWeeks/);
  assert.doesNotMatch(plain, /<b>/);
});

test('a place mark becomes a raised number in the email and a superscript in the plain text', () => {
  const { html, plain } = renderEmail({ answer: '{#12}Jason is the seed.', pieces: [] });
  assert.match(html, /<sup class="rank-mark">12<\/sup>/);
  assert.match(plain, /¹²Jason is the seed\./);
  assert.doesNotMatch(plain, /\{#12\}/);
});

test('a colored league name becomes a span in the email and plain text loses the tags', () => {
  const { html, plain } = renderEmail({ answer: 'SeanH won it in {premier}Premier{/premier}, not {green}<b>html</b>{/green}.', pieces: [] });
  assert.match(html, /<span class="ink-premier" style="color:#4f7a22;-webkit-text-fill-color:#4f7a22;">Premier<\/span>/);
  assert.match(html, /\{green\}&lt;b&gt;html&lt;\/b&gt;\{\/green\}/);
  assert.doesNotMatch(html, /<b>html<\/b>/);
  assert.match(plain, /SeanH won it in Premier/);
  assert.doesNotMatch(plain, /\{premier\}/);
});

test('a chart with no picture says so in the email', () => {
  const { plain } = renderEmail({ answer: 'See the chart.', pieces: [{ title: 'Missing', image: null }] });
  assert.match(plain, /The chart could not be copied/);
});

test('a live card copies as its facts and an escaped link', () => {
  const { html, plain } = renderEmail({ answer: 'Close game.', pieces: [{ title: 'Jason vs Donna, week 3', subtitle: 'Jason 79, Donna 112 (in progress)', link: { href: 'https://jffl.org/league/premier/match/3-1?a=1&b="2"', text: 'Open on the site' } }] });
  assert.match(plain, /Jason 79, Donna 112 \(in progress\)\nOpen on the site: https:\/\/jffl\.org\/league\/premier\/match\/3-1/);
  assert.match(html, /href="https:\/\/jffl\.org\/league\/premier\/match\/3-1\?a=1&amp;b=&quot;2&quot;"/);
  assert.doesNotMatch(plain, /could not be copied/);
});

test('headings, dividers, and numbered lists keep their formatting in an email copy', () => {
  const { html, plain } = renderEmail({ answer: '### Premier\n\n3. Brandi\n4. *Jason*\n\n---\n\nDone', pieces: [] });
  assert.match(html, /font-size:20px[^>]*><b [^>]*>/);
  assert.match(html, /<ol start="3" .*<i>.*Jason.*<\/i>.*<\/ol>/);
  assert.match(html, /<hr /);
  assert.doesNotMatch(html, /###|---/);
  assert.equal(plain, 'Premier\n\n3. Brandi\n4. Jason\n\n---\n\nDone');
});
