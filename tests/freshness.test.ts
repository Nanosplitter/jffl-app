import assert from 'node:assert/strict';
import test from 'node:test';
import { entryScript, isNewerBuild } from '../src/freshness.ts';

test('reads the entry script from a built index.html', () => {
  assert.equal(entryScript('<script type="module" crossorigin src="/assets/index-G1dRfuKC.js"></script>'), '/assets/index-G1dRfuKC.js');
  assert.equal(entryScript('https://jffl.org/assets/index-a_B-9.js'), '/assets/index-a_B-9.js');
  assert.equal(entryScript('<div id="root"></div>'), null);
});

test('only a different known build counts as newer', () => {
  assert.equal(isNewerBuild('/assets/index-a.js', '/assets/index-b.js'), true);
  assert.equal(isNewerBuild('/assets/index-a.js', '/assets/index-a.js'), false);
  assert.equal(isNewerBuild(null, '/assets/index-b.js'), false);
  assert.equal(isNewerBuild('/assets/index-a.js', null), false);
});
