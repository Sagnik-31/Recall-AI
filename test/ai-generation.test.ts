import test from 'node:test';
import assert from 'node:assert/strict';
import { generateWithGemini } from '../lib/ai-generation';
import { GeminiRequestError } from '../lib/gemini-errors';

const input = (type: 'flashcards' | 'notes' | 'quiz', sourceText = '[Study file: chapter.pdf]\nCellular respiration converts glucose into usable energy.') => ({
  title: 'Cellular respiration', sourceText, type, count: 5, difficulty: 'Medium',
});

function mockGemini(output: string, status = 200) {
  let requestUrl = '';
  let requestInit: RequestInit | undefined;
  const fetcher: typeof fetch = async (url, init) => {
    requestUrl = String(url);
    requestInit = init;
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: output }] } }] }), { status });
  };
  return { fetcher, getRequest: () => ({ url: requestUrl, init: requestInit }) };
}

test('parses mocked flashcard output and includes all labeled source material in the prompt', async () => {
  const mock = mockGemini(JSON.stringify({ flashcards: [{ question: 'Where?', answer: 'Mitochondria', topic: 'Cells', difficulty: 'Medium' }] }));
  const result = await generateWithGemini(input('flashcards', '[Study file: chapter.pdf] One fact.\n\n[Study file: slides.pptx] Another fact.'), 'test-key', mock.fetcher, 'test-model');
  assert.equal(result.flashcards?.[0]?.answer, 'Mitochondria');
  const request = mock.getRequest();
  assert.match(request.url, /test-model:generateContent/);
  assert.equal(new Headers(request.init?.headers).get('x-goog-api-key'), 'test-key');
  const body = JSON.parse(String(request.init?.body));
  assert.match(body.contents[0].parts[0].text, /chapter\.pdf/);
  assert.match(body.contents[0].parts[0].text, /slides\.pptx/);
});

test('parses mocked revision note and quiz responses', async () => {
  const notes = mockGemini(JSON.stringify({ notes: [{ topic: 'Energy', concepts: [{ title: 'ATP', explanation: 'Cell energy carrier.' }] }], summary: 'Energy overview.' }));
  const noteResult = await generateWithGemini(input('notes'), 'test-key', notes.fetcher);
  assert.equal(noteResult.notes?.[0]?.concepts[0]?.title, 'ATP');
  assert.equal(noteResult.summary, 'Energy overview.');

  const quiz = mockGemini(JSON.stringify({ quiz: [{ question: 'Where?', options: ['A', 'B', 'C', 'D'], correctAnswer: 'A', explanation: 'Because.', difficulty: 'Medium' }] }));
  const quizResult = await generateWithGemini(input('quiz'), 'test-key', quiz.fetcher);
  assert.equal(quizResult.quiz?.[0]?.correctAnswer, 'A');
});

test('rejects malformed, empty, and schema-invalid mocked responses', async () => {
  await assert.rejects(generateWithGemini(input('flashcards'), 'test-key', mockGemini('{broken').fetcher), /malformed JSON/);
  await assert.rejects(generateWithGemini(input('notes'), 'test-key', mockGemini('').fetcher), /empty response/);
  await assert.rejects(generateWithGemini(input('quiz'), 'test-key', mockGemini(JSON.stringify({ quiz: [{ question: 'Q', options: ['A', 'B'], correctAnswer: 'A', explanation: 'E', difficulty: 'Easy' }] })).fetcher));
});

test('maps rate limits and upstream errors without retrying real requests', async () => {
  for (const status of [429, 503]) {
    const mock = mockGemini('', status);
    await assert.rejects(generateWithGemini(input('flashcards'), 'test-key', mock.fetcher), (error: unknown) => error instanceof GeminiRequestError && error.responseStatus === status);
  }
});
