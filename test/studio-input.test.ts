import test from 'node:test';
import assert from 'node:assert/strict';
import { makePresentation } from './helpers/pptx-fixtures';
import { makePdf } from './helpers/pdf-fixtures';
import { generateSchema } from '../lib/validation';
import { parseStudioInput } from '../lib/studio-input';
import { MAX_STUDY_FILE_BYTES } from '../lib/study-files';

function multipartRequest(files: { name: string; data: Uint8Array; type?: string }[], contentType: 'flashcards' | 'notes' | 'quiz' = 'flashcards') {
  const form = new FormData();
  form.set('title', 'Combined lecture deck');
  form.set('sourceText', 'Instructor notes provide additional context for the lecture.');
  form.set('type', contentType);
  form.set('count', '8');
  form.set('difficulty', 'Medium');
  for (const file of files) {
    form.append('studyFiles', new Blob([Uint8Array.from(file.data)], { type: file.type ?? (file.name.endsWith('.pdf') ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.presentationml.presentation') }), file.name);
  }
  return new Request('http://localhost/api/studio/generate', { method: 'POST', body: form });
}

test('accepts five PPTX uploads and builds one validated, filename-labeled generation input', async () => {
  const meaningful = 'A meaningful paragraph about cellular respiration and energy transformation in biological systems. ';
  const request = multipartRequest([
    { name: 'lecture-one.pptx', data: makePresentation(meaningful, 'Slide two describes ATP production in detail.') },
    { name: 'lecture-two.pptx', data: makePresentation('Photosynthesis converts light energy into chemical energy.', meaningful) },
    { name: 'lecture-three.pptx', data: makePresentation('Mitochondria contain inner membranes and cristae.', meaningful) },
    { name: 'lecture-four.pptx', data: makePresentation('The electron transport chain creates a proton gradient.', meaningful) },
    { name: 'lecture-five.pptx', data: makePresentation('ATP synthase uses the proton motive force.', meaningful) },
  ]);
  const input = await parseStudioInput(request);
  const parsed = generateSchema.safeParse(input);
  assert.equal(parsed.success, true);
  if (!parsed.success) return;
  assert.match(parsed.data.sourceText, /lecture-one\.pptx/);
  assert.match(parsed.data.sourceText, /lecture-two\.pptx/);
  assert.match(parsed.data.sourceText, /lecture-three\.pptx/);
  assert.match(parsed.data.sourceText, /lecture-five\.pptx/);
  assert.match(parsed.data.sourceText, /\[Pasted study material\]/);
  assert.match(parsed.data.sourceText, /ATP production/);
});

test('rejects a sixth file, invalid file types, empty decks, and overlarge files on the server', async () => {
  const small = makePresentation('One readable slide', 'Another readable slide');
  await assert.rejects(parseStudioInput(multipartRequest(Array.from({ length: 6 }, (_, i) => ({ name: `slide-${i}.pptx`, data: small })))), /no more than 5/);
  await assert.rejects(parseStudioInput(multipartRequest([{ name: 'notes.txt', data: small, type: 'text/plain' }])), /not a \.pptx/);
  await assert.rejects(parseStudioInput(multipartRequest([{ name: 'empty.pptx', data: makePresentation('', '') }])), /No readable text/);
  await assert.rejects(parseStudioInput(multipartRequest([{ name: 'large.pptx', data: new Uint8Array(MAX_STUDY_FILE_BYTES + 1) }])), /3 MB/);
});

test('rejects combined uploads above the 4 MB file limit even when each file is individually valid', async () => {
  const files = Array.from({ length: 5 }, (_, index) => ({ name: `file-${index}.pptx`, data: new Uint8Array(820 * 1024) }));
  await assert.rejects(parseStudioInput(multipartRequest(files)), /combined study files exceed the 4 MB upload limit/);
});

test('accepts mixed PowerPoint and PDF inputs and preserves PDF page order and filename', async () => {
  const request = multipartRequest([
    { name: 'lecture.pptx', data: makePresentation('PowerPoint overview of planetary geology.', 'Rock layers record changing environments over time.') },
    { name: 'field-notes.pdf', data: makePdf(['A mineral is a naturally occurring crystalline solid.', 'Sedimentary rocks form through compaction and cementation.']), type: 'application/pdf' },
    { name: 'lab-notes.pdf', data: makePdf(['Igneous rocks form when molten rock cools and crystallizes.']), type: 'application/pdf' },
    { name: 'review-slides.pptx', data: makePresentation('Metamorphic rocks change under heat and pressure.', 'Foliation forms when minerals align under directed pressure.') },
    { name: 'map-notes.pdf', data: makePdf(['Geologic maps use symbols to show rock units and structures.']), type: 'application/pdf' },
  ]);
  const parsed = generateSchema.safeParse(await parseStudioInput(request));
  assert.equal(parsed.success, true);
  if (!parsed.success) return;
  assert.ok(parsed.data.sourceText.indexOf('lecture.pptx') < parsed.data.sourceText.indexOf('field-notes.pdf'));
  assert.match(parsed.data.sourceText, /lab-notes\.pdf/);
  assert.match(parsed.data.sourceText, /review-slides\.pptx/);
  assert.match(parsed.data.sourceText, /map-notes\.pdf/);
  assert.ok(parsed.data.sourceText.indexOf('A mineral is') < parsed.data.sourceText.indexOf('Sedimentary rocks'));
});

test('combines uploads for flashcards, revision notes, and quizzes', async () => {
  const files = [
    { name: 'a.pdf', data: makePdf(['Photosynthesis stores light energy in chemical bonds.']), type: 'application/pdf' },
    { name: 'b.pptx', data: makePresentation('Chlorophyll absorbs red and blue light.', 'Light reactions produce ATP and NADPH.') },
  ];
  for (const type of ['flashcards', 'notes', 'quiz'] as const) {
    const parsed = generateSchema.safeParse(await parseStudioInput(multipartRequest(files, type)));
    assert.equal(parsed.success, true, `${type} accepts the same extracted source material`);
    if (parsed.success) assert.equal(parsed.data.type, type);
  }
});

test('rejects PDF files with no extractable text and combined source text over 50,000 characters', async () => {
  await assert.rejects(parseStudioInput(multipartRequest([
    { name: 'scan.pdf', data: makePdf(['', '']), type: 'application/pdf' },
  ])), /No readable text/);
  await assert.rejects(parseStudioInput(multipartRequest([
    { name: 'long.pdf', data: makePdf(['Readable content '.repeat(3_000)]), type: 'application/pdf' },
  ])), /exceeds 50,000 characters/);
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
