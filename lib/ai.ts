import 'server-only';
import type { Generated } from './validation';
import { generateWithGemini } from './ai-generation';

export async function generate(input: { title: string; sourceText: string; type: 'flashcards' | 'notes' | 'quiz'; count: number; difficulty: string }): Promise<Generated> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('Gemini is not configured. Add GEMINI_API_KEY to the server environment.');
  return generateWithGemini(input, key);
}
