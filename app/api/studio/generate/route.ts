import { NextResponse } from 'next/server';
import { currentUser } from '@/lib/session';
import { generateSchema } from '@/lib/validation';
import { generate } from '@/lib/ai';
import { saveGenerated } from '@/lib/save-generated';
import { dispatch } from '@/lib/webhooks';
import { readJson, RequestBodyError } from '@/lib/request';

export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: 'Sign in to generate and save a study set.' }, { status: 401 });
    const parsed = generateSchema.safeParse(await readJson(request));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid generation request.' }, { status: 400 });

    const input = parsed.data;
    const result = await generate(input);
    const studySetId = await saveGenerated(user.id, input, result);
    const event = input.type === 'flashcards' ? 'flashcards.generated' : input.type === 'notes' ? 'notes.generated' : 'quiz.generated';
    await Promise.all([
      dispatch(user.id, event, { study_set_id: studySetId, title: input.title }),
      dispatch(user.id, 'study_set.created', { study_set_id: studySetId, title: input.title }),
    ]);
    return NextResponse.json({ data: { id: studySetId, ...result } }, { status: 201 });
  } catch (error) {
    if (error instanceof RequestBodyError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Generation failed.' }, { status: 500 });
  }
}
