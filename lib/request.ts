export class RequestBodyError extends Error {
  constructor(message: string, readonly status: 400 | 413 = 400) { super(message); }
}

export async function readJson(request: Request, maxBytes = 256_000): Promise<unknown> {
  const contentLength = request.headers.get('content-length');
  if (contentLength && Number(contentLength) > maxBytes) {
    throw new RequestBodyError('Request body is too large.', 413);
  }
  if (!request.body) throw new RequestBodyError('Request body is required.');

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        throw new RequestBodyError('Request body is too large.', 413);
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof RequestBodyError) throw error;
    throw new RequestBodyError('Could not read request body.');
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch {
    throw new RequestBodyError('Request body must be valid JSON.');
  }
}
