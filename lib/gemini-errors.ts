export function geminiFailureMessage(status: number) {
  if (status === 429) return 'Gemini is rate-limited right now. Please wait a moment and try again.';
  if (status >= 500) return 'Gemini is temporarily unavailable. Try again shortly.';
  return `Gemini request failed (${status}).`;
}

export class GeminiRequestError extends Error {
  readonly responseStatus: number;

  constructor(status: number) {
    super(geminiFailureMessage(status));
    this.name = 'GeminiRequestError';
    this.responseStatus = status === 429 ? 429 : status >= 500 ? 503 : 502;
  }
}
