import type { Generated } from './validation';

export type GeneratedInput = {
  title: string;
  sourceText: string;
  type: 'flashcards' | 'notes' | 'quiz';
  count: number;
  difficulty: 'Easy' | 'Medium' | 'Hard';
};
export type DatabaseFailure = { code?: string } | null;
export type SaveGeneratedStore = {
  insertStudySet: (userId: string, input: GeneratedInput) => Promise<{ id: string | null; error: DatabaseFailure }>;
  insertFlashcards: (studySetId: string, cards: NonNullable<Generated['flashcards']>) => Promise<{ error: DatabaseFailure }>;
  insertNotes: (studySetId: string, notes: NonNullable<Generated['notes']>, summary: string) => Promise<{ error: DatabaseFailure }>;
  insertQuiz: (studySetId: string, questions: NonNullable<Generated['quiz']>) => Promise<{ error: DatabaseFailure }>;
  deleteStudySet: (userId: string, studySetId: string) => Promise<{ error: DatabaseFailure }>;
};

export class SaveGeneratedError extends Error {
  constructor(message: string, readonly stage: 'study_set' | 'content', readonly code?: string, readonly rollbackCode?: string) {
    super(message);
  }
}

export async function saveGeneratedWithStore(store: SaveGeneratedStore, userId: string, input: GeneratedInput, result: Generated) {
  const parent = await store.insertStudySet(userId, input);
  if (parent.error || !parent.id) throw new SaveGeneratedError('Could not save the study set.', 'study_set', parent.error?.code);

  let child: { error: DatabaseFailure };
  if (input.type === 'flashcards') {
    const cards = (result.flashcards || []).map(card => ({ ...card, difficulty: input.difficulty }));
    child = await store.insertFlashcards(parent.id, cards);
  } else if (input.type === 'notes') {
    child = await store.insertNotes(parent.id, result.notes || [], result.summary || '');
  } else {
    child = await store.insertQuiz(parent.id, result.quiz || []);
  }

  if (child.error) {
    const rollback = await store.deleteStudySet(userId, parent.id);
    throw new SaveGeneratedError('Could not save the generated study content.', 'content', child.error.code, rollback.error?.code);
  }
  return parent.id;
}
