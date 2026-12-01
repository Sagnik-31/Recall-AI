import test from 'node:test';
import assert from 'node:assert/strict';
import { combineStudySources, MAX_COMBINED_SOURCE_CHARS } from '../lib/study-files';

test('combined material keeps its filename label and rejects content beyond 50,000 characters', () => {
  const valid = combineStudySources([{ filename: 'biology.pdf', text: 'A'.repeat(100) }]);
  assert.match(valid, /\[Study file: biology\.pdf\]/);
  assert.throws(
    () => combineStudySources([{ filename: 'large.pdf', text: 'A'.repeat(MAX_COMBINED_SOURCE_CHARS) }]),
    /exceeds 50,000 characters/,
  );
});

test('combined-material validation applies to pasted text and files together', () => {
  assert.throws(
    () => combineStudySources([{ filename: 'class.pdf', text: 'B'.repeat(25_000) }], 'A'.repeat(25_000)),
    /exceeds 50,000 characters/,
  );
});
