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

export async function readFormData(request: Request, maxBytes: number): Promise<FormData> {
  const limitMb = (maxBytes / (1024 * 1024)).toFixed(2);
  const contentType = request.headers.get('content-type') || '';
  if (!contentType.toLowerCase().startsWith('multipart/form-data;')) {
    throw new RequestBodyError('Upload must use multipart form data.');
  }
  const contentLength = request.headers.get('content-length');
  if (contentLength && Number(contentLength) > maxBytes) {
    throw new RequestBodyError(`The uploaded form exceeds the ${limitMb} MB request limit.`, 413);
  }
  if (!request.body) throw new RequestBodyError('Upload body is required.');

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
        throw new RequestBodyError(`The uploaded form exceeds the ${limitMb} MB request limit.`, 413);
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof RequestBodyError) throw error;
    throw new RequestBodyError('Could not read the uploaded files.');
  }

  try {
    return await new Response(Buffer.concat(chunks), { headers: { 'content-type': contentType } }).formData();
  } catch {
    throw new RequestBodyError('The uploaded form data is invalid.');
  }
}
