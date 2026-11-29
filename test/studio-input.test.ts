import test from 'node:test';
import assert from 'node:assert/strict';
import { makePresentation } from './helpers/pptx-fixtures';
import { makePdf } from './helpers/pdf-fixtures';
import { generateSchema } from '../lib/validation';
import { parseStudioInput } from '../lib/studio-input';
import { MAX_STUDY_FILE_BYTES } from '../lib/study-files';

function multipartRequest(files: { name: string; data: Uint8Array; type?: string }[]) {
  const form = new FormData();
  form.set('title', 'Combined lecture deck');
  form.set('sourceText', 'Instructor notes provide additional context for the lecture.');
  form.set('type', 'flashcards');
  form.set('count', '8');
  form.set('difficulty', 'Medium');
  for (const file of files) {
    form.append('studyFiles', new Blob([Uint8Array.from(file.data)], { type: file.type ?? (file.name.endsWith('.pdf') ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.presentationml.presentation') }), file.name);
  }
  return new Request('http://localhost/api/studio/generate', { method: 'POST', body: form });
}

test('accepts three PPTX uploads and builds one validated, filename-labeled generation input', async () => {
  const meaningful = 'A meaningful paragraph about cellular respiration and energy transformation in biological systems. ';
  const request = multipartRequest([
    { name: 'lecture-one.pptx', data: makePresentation(meaningful, 'Slide two describes ATP production in detail.') },
    { name: 'lecture-two.pptx', data: makePresentation('Photosynthesis converts light energy into chemical energy.', meaningful) },
    { name: 'lecture-three.pptx', data: makePresentation('Mitochondria contain inner membranes and cristae.', meaningful) },
  ]);
  const input = await parseStudioInput(request);
  const parsed = generateSchema.safeParse(input);
  assert.equal(parsed.success, true);
  if (!parsed.success) return;
  assert.match(parsed.data.sourceText, /lecture-one\.pptx/);
  assert.match(parsed.data.sourceText, /lecture-two\.pptx/);
  assert.match(parsed.data.sourceText, /lecture-three\.pptx/);
  assert.match(parsed.data.sourceText, /\[Pasted study material\]/);
  assert.match(parsed.data.sourceText, /ATP production/);
});

test('rejects a fourth file, invalid file types, empty decks, and overlarge files on the server', async () => {
  const small = makePresentation('One readable slide', 'Another readable slide');
  await assert.rejects(parseStudioInput(multipartRequest(Array.from({ length: 4 }, (_, i) => ({ name: `slide-${i}.pptx`, data: small })))), /no more than 3/);
  await assert.rejects(parseStudioInput(multipartRequest([{ name: 'notes.txt', data: small, type: 'text/plain' }])), /not a \.pptx/);
  await assert.rejects(parseStudioInput(multipartRequest([{ name: 'empty.pptx', data: makePresentation('', '') }])), /No readable text/);
  await assert.rejects(parseStudioInput(multipartRequest([{ name: 'large.pptx', data: new Uint8Array(MAX_STUDY_FILE_BYTES + 1) }])), /3 MB/);
});

test('accepts mixed PowerPoint and PDF inputs and preserves PDF page order and filename', async () => {
  const request = multipartRequest([
    { name: 'lecture.pptx', data: makePresentation('PowerPoint overview of planetary geology.', 'Rock layers record changing environments over time.') },
    { name: 'field-notes.pdf', data: makePdf(['A mineral is a naturally occurring crystalline solid.', 'Sedimentary rocks form through compaction and cementation.']), type: 'application/pdf' },
  ]);
  const parsed = generateSchema.safeParse(await parseStudioInput(request));
  assert.equal(parsed.success, true);
  if (!parsed.success) return;
  assert.ok(parsed.data.sourceText.indexOf('lecture.pptx') < parsed.data.sourceText.indexOf('field-notes.pdf'));
  assert.ok(parsed.data.sourceText.indexOf('A mineral is') < parsed.data.sourceText.indexOf('Sedimentary rocks'));
});

test('keeps the existing JSON text generation payload unchanged', async () => {
  const sourceText = 'Plain text study material remains accepted by the existing JSON contract. '.repeat(2);
  const request = new Request('http://localhost/api/studio/generate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'Plain notes', sourceText, type: 'flashcards', count: 5, difficulty: 'Easy' }),
  });
  const input = await parseStudioInput(request);
  assert.equal(generateSchema.safeParse(input).success, true);
});
