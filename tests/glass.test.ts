import assert from 'node:assert/strict';
import test from 'node:test';
import { bendAt, lensMap } from '../src/v2/glass.ts';

const lens = { width: 120, height: 60, rim: 20, thickness: 30 };
const at = (map: Uint8ClampedArray, x: number, y: number) => [map[(y * lens.width + x) * 4], map[(y * lens.width + x) * 4 + 1]];

test('glass bends most at the edge and not at all past the rim', () => {
  assert.ok(bendAt(1, lens) > bendAt(8, lens));
  assert.ok(bendAt(8, lens) > bendAt(16, lens));
  assert.equal(bendAt(20, lens), 0);
  assert.ok(Number.isFinite(bendAt(0, lens)));
});

test('the middle of the bar looks straight through and each edge looks inward', () => {
  const { pixels, reach } = lensMap(lens);
  assert.ok(reach > 0);
  assert.deepEqual(at(pixels, 60, 30), [128, 128]);
  assert.ok(at(pixels, 60, 0)[1] > 200, 'the top edge looks down');
  assert.ok(at(pixels, 60, 59)[1] < 55, 'the bottom edge looks up');
  assert.ok(at(pixels, 0, 30)[0] > 200, 'the left edge looks right');
  assert.ok(at(pixels, 119, 30)[0] < 55, 'the right edge looks left');
});
