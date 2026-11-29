import test from 'node:test';
import assert from 'node:assert/strict';
import { extractPdfText, validatePdfFileMetadata } from '../lib/pdf';
import { MAX_STUDY_FILE_BYTES } from '../lib/study-files';
import { makePdf } from './helpers/pdf-fixtures';

test('extracts PDF text in page order', async () => {
  const text = await extractPdfText(makePdf(['First page content', 'Second page content']));
  assert.ok(text.indexOf('[Page 1]\nFirst page content') < text.indexOf('[Page 2]\nSecond page content'));
});

test('rejects invalid PDF files, wrong types, empty files and files above the per-file limit', async () => {
  await assert.rejects(extractPdfText(Buffer.from('not a PDF')), /not a valid PDF/);
  assert.throws(() => validatePdfFileMetadata({ name: 'slides.pptx', type: 'application/pdf', size: 100 }), /not a \.pdf/);
  assert.throws(() => validatePdfFileMetadata({ name: 'empty.pdf', type: 'application/pdf', size: 0 }), /empty/);
  assert.throws(() => validatePdfFileMetadata({ name: 'large.pdf', type: 'application/pdf', size: MAX_STUDY_FILE_BYTES + 1 }), /3 MB/);
});

test('returns no content for image-only or blank pages and enforces the page limit', async () => {
  assert.equal(await extractPdfText(makePdf(['', '  '])), '');
  await assert.rejects(extractPdfText(makePdf(Array(101).fill('Page content'))), /limited to 100 pages/);
});
