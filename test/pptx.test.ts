import test from 'node:test';
import assert from 'node:assert/strict';
import { makePresentation } from './helpers/pptx-fixtures';
import {
  extractPowerPointText,
  validatePresentationFileMetadata,
} from '../lib/pptx';
import { assertStudyFileCount, combineStudySources, MAX_COMBINED_SOURCE_CHARS, MAX_STUDY_FILE_BYTES, StudyFileInputError } from '../lib/study-files';
import { GeminiRequestError, geminiFailureMessage } from '../lib/gemini-errors';

test('extracts text in presentation slide order and preserves paragraph boundaries', () => {
  const text = extractPowerPointText(makePresentation('first slide', 'second slide'));
  assert.ok(text.indexOf('[Slide 1]\nsecond slide') < text.indexOf('[Slide 2]\nfirst slide'));
});

test('rejects invalid file types, empty uploads, and files over the per-file size limit', () => {
  assert.throws(() => validatePresentationFileMetadata({ name: 'notes.pdf', type: 'application/pdf', size: 100 }), /not a \.pptx/);
  assert.throws(() => validatePresentationFileMetadata({ name: 'empty.pptx', type: '', size: 0 }), /empty/);
  assert.throws(() => validatePresentationFileMetadata({ name: 'large.pptx', type: '', size: MAX_STUDY_FILE_BYTES + 1 }), /3 MB/);
  assert.throws(() => extractPowerPointText(Buffer.from('not a zip')), /not a valid PowerPoint/);
});

test('handles textless slides, enforces presentation count, and combines named sources', () => {
  assert.equal(extractPowerPointText(makePresentation('', '')), '');
  assert.throws(() => assertStudyFileCount(6), /no more than 5/);
  assert.throws(() => combineStudySources([{ filename: 'empty.pptx', text: '  ' }]), /No readable text/);
  const combined = combineStudySources([
    { filename: 'biology.pptx', text: 'Cell respiration '.repeat(4) },
    { filename: 'chemistry.pptx', text: 'Chemical reactions '.repeat(4) },
  ], 'Teacher notes '.repeat(4));
  assert.ok(combined.indexOf('biology.pptx') < combined.indexOf('chemistry.pptx'));
  assert.ok(combined.includes('[Pasted study material]'));
});

test('rejects oversized combined source without truncating it', () => {
  assert.throws(() => combineStudySources([
    { filename: 'large.pptx', text: 'x'.repeat(MAX_COMBINED_SOURCE_CHARS) },
  ]), (error: unknown) => error instanceof StudyFileInputError && /exceeds 50,000/.test(error.message));
});

test('turns Gemini rate limits and temporary failures into clear messages without retries', () => {
  assert.match(geminiFailureMessage(429), /rate-limited/);
  assert.match(geminiFailureMessage(503), /temporarily unavailable/);
  assert.match(geminiFailureMessage(400), /400/);
  assert.equal(new GeminiRequestError(429).responseStatus, 429);
  assert.equal(new GeminiRequestError(503).responseStatus, 503);
  assert.equal(new GeminiRequestError(400).responseStatus, 502);
});
