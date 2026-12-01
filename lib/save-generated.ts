import 'server-only';
import { db } from './supabase';
import type { Generated } from './validation';
import { saveGeneratedWithStore, SaveGeneratedError, type GeneratedInput, type SaveGeneratedStore } from './save-generated-core';

export async function saveGenerated(userId: string, input: GeneratedInput, result: Generated): Promise<string> {
  const client = db();
  const store: SaveGeneratedStore = {
    async insertStudySet(ownerId, values) {
      const { data, error } = await client.from('study_sets').insert({
        user_id: ownerId,
        title: values.title,
        source_text: values.sourceText,
        content_type: values.type,
        difficulty: values.difficulty,
      }).select('id').single();
      return { id: data?.id ?? null, error };
    },
    async insertFlashcards(studySetId, cards) {
      const { error } = await client.from('flashcards').insert(cards.map(card => ({ ...card, study_set_id: studySetId })));
      return { error };
    },
    async insertNotes(studySetId, notes, summary) {
      const { error } = await client.from('revision_notes').insert({ study_set_id: studySetId, content: notes, summary });
      return { error };
    },
    async insertQuiz(studySetId, questions) {
      const { error } = await client.from('quizzes').insert({ study_set_id: studySetId, questions });
      return { error };
    },
    async deleteStudySet(ownerId, studySetId) {
      const { error } = await client.from('study_sets').delete().eq('id', studySetId).eq('user_id', ownerId);
      return { error };
    },
  };

  try {
    return await saveGeneratedWithStore(store, userId, input, result);
  } catch (error) {
    if (error instanceof SaveGeneratedError) {
      console.error('[study-set/save] Persistence operation failed', {
        stage: error.stage,
        code: error.code,
        rollbackCode: error.rollbackCode,
      });
      throw new Error(error.message);
    }
    throw error;
  }
}
