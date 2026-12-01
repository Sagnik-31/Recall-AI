import { z } from 'zod';
import type { Generated } from './validation';
import { GeminiRequestError } from './gemini-errors';

const card = z.object({ question: z.string(), answer: z.string(), topic: z.string(), difficulty: z.string() });
const note = z.object({ topic: z.string(), concepts: z.array(z.object({ title: z.string(), explanation: z.string(), definition: z.string().optional(), example: z.string().optional() })) });
const quizQuestion = z.object({ question: z.string(), options: z.array(z.string()).length(4), correctAnswer: z.string(), explanation: z.string(), difficulty: z.string() });

export async function generateWithGemini(
  input: { title: string; sourceText: string; type: 'flashcards' | 'notes' | 'quiz'; count: number; difficulty: string },
  key: string,
  fetcher: typeof fetch = fetch,
  model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
): Promise<Generated> {
  const schema = input.type === 'flashcards'
    ? '{"flashcards":[{"question":"...","answer":"...","topic":"...","difficulty":"..."}]}'
    : input.type === 'notes'
      ? '{"notes":[{"topic":"...","concepts":[{"title":"...","explanation":"...","definition":"...","example":"..."}]}],"summary":"..."}'
      : '{"quiz":[{"question":"...","options":["...","...","...","..."],"correctAnswer":"...","explanation":"...","difficulty":"..."}]}';
  const prompt = `Create ${input.count} ${input.type} for the requested ${input.difficulty} difficulty from the supplied study source only. Avoid repetition. Return valid JSON matching this shape: ${schema}. For quizzes correctAnswer must equal one option exactly. Title: ${input.title}\nSOURCE:\n${input.sourceText}`;
  const response = await fetcher(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.4 } }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new GeminiRequestError(response.status);
  const body = await response.json();
  const raw = body.candidates?.[0]?.content?.parts?.map((part: { text?: string }) => part.text || '').join('');
  if (!raw) throw new Error('Gemini returned an empty response.');
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new Error('Gemini returned malformed JSON. Please try again.'); }
  if (input.type === 'flashcards') return z.object({ flashcards: z.array(card).min(1) }).parse(parsed);
  if (input.type === 'notes') return z.object({ notes: z.array(note).min(1), summary: z.string().optional() }).parse(parsed);
  return z.object({ quiz: z.array(quizQuestion).min(1) }).parse(parsed);
}
