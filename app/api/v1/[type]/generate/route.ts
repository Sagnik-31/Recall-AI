import { NextResponse } from 'next/server';
import { authenticate } from '@/lib/api-auth';
import { generateSchema } from '@/lib/validation';
import { generate } from '@/lib/ai';
import { saveGenerated } from '@/lib/save-generated';
import { dispatch } from '@/lib/webhooks';
import { readJson, RequestBodyError } from '@/lib/request';
import { GeminiRequestError } from '@/lib/gemini-errors';

export const maxDuration = 60;
const pathTypes: Record<string, 'flashcards' | 'notes' | 'quiz'> = {
  flashcards: 'flashcards',
  notes: 'notes',
  quizzes: 'quiz',
};

export async function POST(request: Request, { params }: { params: Promise<{ type: string }> }) {
  try {
    const { type } = await params;
    const userId = await authenticate(request);
    if (!userId) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'A valid API key is required.' } }, { status: 401 });
    const body = await readJson(request);
    const parsed = generateSchema.safeParse({ ...(body as object), type: pathTypes[type] || type });
    if (!parsed.success) return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message || 'Invalid request.' } }, { status: 400 });

    const input = parsed.data;
    const result = await generate(input);
    const studySetId = await saveGenerated(userId, input, result);
    const event = input.type === 'flashcards' ? 'flashcards.generated' : input.type === 'notes' ? 'notes.generated' : 'quiz.generated';
    await Promise.all([
      dispatch(userId, event, { study_set_id: studySetId, title: input.title }),
      dispatch(userId, 'study_set.created', { study_set_id: studySetId, title: input.title }),
    ]);
    return NextResponse.json({ data: { studySetId, ...result } }, { status: 201 });
  } catch (error) {
    if (error instanceof RequestBodyError) return NextResponse.json({ error: { code: error.status === 413 ? 'PAYLOAD_TOO_LARGE' : 'INVALID_JSON', message: error.message } }, { status: error.status });
    if (error instanceof GeminiRequestError) return NextResponse.json({ error: { code: error.responseStatus === 429 ? 'RATE_LIMITED' : 'UPSTREAM_UNAVAILABLE', message: error.message } }, { status: error.responseStatus });
    return NextResponse.json({ error: { code: 'GENERATION_FAILED', message: error instanceof Error ? error.message : 'Could not generate study materials.' } }, { status: 500 });
  }
}
