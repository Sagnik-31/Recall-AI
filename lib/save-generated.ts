import 'server-only';
import { db } from './supabase';
import type { Generated } from './validation';
type GenerationInput = { title: string; sourceText: string; type: 'flashcards' | 'notes' | 'quiz'; count: number; difficulty: 'Easy' | 'Medium' | 'Hard' };

export async function saveGenerated(userId: string, input: GenerationInput, result: Generated): Promise<string> {
  const client = db();
  const { data: set, error: setError } = await client.from('study_sets').insert({
    user_id: userId,
    title: input.title,
    source_text: input.sourceText,
    content_type: input.type,
    difficulty: input.difficulty,
  }).select('id').single();
  if (setError || !set) throw new Error('Could not save the study set.');

  let childError: unknown = null;
  if (input.type === 'flashcards') {
    const { error } = await client.from('flashcards').insert((result.flashcards || []).map(card => ({ ...card, study_set_id: set.id })));
    childError = error;
  } else if (input.type === 'notes') {
    const { error } = await client.from('revision_notes').insert({
      study_set_id: set.id,
      content: result.notes || [],
      summary: result.summary || '',
    });
    childError = error;
  } else {
    const { error } = await client.from('quizzes').insert({ study_set_id: set.id, questions: result.quiz || [] });
    childError = error;
  }

  if (childError) {
    await client.from('study_sets').delete().eq('id', set.id).eq('user_id', userId);
    throw new Error('Could not save the generated study content.');
  }
  return set.id as string;
}
