import test from 'node:test';
import assert from 'node:assert/strict';
import type { Generated } from '../lib/validation';
import { saveGeneratedWithStore, SaveGeneratedError, type GeneratedInput, type SaveGeneratedStore } from '../lib/save-generated-core';

function makeStore(overrides: Partial<SaveGeneratedStore> = {}) {
  const calls: { method: string; args: unknown[] }[] = [];
  const store: SaveGeneratedStore = {
    async insertStudySet(...args) { calls.push({ method: 'insertStudySet', args }); return { id: 'set-test', error: null }; },
    async insertFlashcards(...args) { calls.push({ method: 'insertFlashcards', args }); return { error: null }; },
    async insertNotes(...args) { calls.push({ method: 'insertNotes', args }); return { error: null }; },
    async insertQuiz(...args) { calls.push({ method: 'insertQuiz', args }); return { error: null }; },
    async deleteStudySet(...args) { calls.push({ method: 'deleteStudySet', args }); return { error: null }; },
    ...overrides,
  };
  return { store, calls };
}

const input = (type: GeneratedInput['type']): GeneratedInput => ({ title: 'Test set', sourceText: 'Extracted source material.', type, count: 5, difficulty: 'Hard' });

test('saves study set content using the authenticated owner and normalized flashcard difficulty', async () => {
  const { store, calls } = makeStore();
  const id = await saveGeneratedWithStore(store, 'owner-1', input('flashcards'), {
    flashcards: [{ question: 'Q', answer: 'A', topic: 'T', difficulty: 'Easy' }],
  });
  assert.equal(id, 'set-test');
  assert.deepEqual(calls.map(call => call.method), ['insertStudySet', 'insertFlashcards']);
  assert.equal(calls[0].args[0], 'owner-1');
  assert.equal((calls[1].args[1] as Generated['flashcards'])?.[0]?.difficulty, 'Hard');
});

test('persists revision notes and quiz questions through their existing tables', async () => {
  const notes = makeStore();
  await saveGeneratedWithStore(notes.store, 'owner-2', input('notes'), { notes: [{ topic: 'Cell', concepts: [{ title: 'ATP', explanation: 'Energy molecule.' }] }], summary: 'Overview' });
  assert.equal(notes.calls[1].method, 'insertNotes');
  assert.deepEqual(notes.calls[1].args, ['set-test', [{ topic: 'Cell', concepts: [{ title: 'ATP', explanation: 'Energy molecule.' }] }], 'Overview']);

  const quiz = makeStore();
  await saveGeneratedWithStore(quiz.store, 'owner-3', input('quiz'), { quiz: [{ question: 'Q', options: ['A', 'B', 'C', 'D'], correctAnswer: 'A', explanation: 'Why.', difficulty: 'Hard' }] });
  assert.equal(quiz.calls[1].method, 'insertQuiz');
});

test('reports persistence failures and rolls back only the newly created owned set', async () => {
  const parentFailure = makeStore({ insertStudySet: async () => ({ id: null, error: { code: '23505' } }) });
  await assert.rejects(saveGeneratedWithStore(parentFailure.store, 'owner', input('quiz'), {}), (error: unknown) => error instanceof SaveGeneratedError && error.stage === 'study_set' && error.code === '23505');

  const childFailure = makeStore({ insertFlashcards: async () => ({ error: { code: '23514' } }) });
  await assert.rejects(saveGeneratedWithStore(childFailure.store, 'owner', input('flashcards'), { flashcards: [] }), (error: unknown) => error instanceof SaveGeneratedError && error.stage === 'content' && error.code === '23514');
  assert.deepEqual(childFailure.calls.at(-1), { method: 'deleteStudySet', args: ['owner', 'set-test'] });
});
