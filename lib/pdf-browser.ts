'use client';

import { MAX_PDF_PAGES } from './study-files';

export async function validatePdfPageCount(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length < 5 || new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') {
    throw new Error(`${file.name} is not a valid PDF document.`);
  }

  const { getDocumentProxy } = await import('unpdf');
  let document: Awaited<ReturnType<typeof getDocumentProxy>> | undefined;
  try {
    try {
      document = await getDocumentProxy(bytes);
    } catch {
      throw new Error(`${file.name} could not be read. Check that it is valid and not password-protected.`);
    }
    if (document.numPages === 0) throw new Error(`${file.name} has no pages.`);
    if (document.numPages > MAX_PDF_PAGES) {
      throw new Error(`${file.name} exceeds the ${MAX_PDF_PAGES}-page PDF limit.`);
    }
    return document.numPages;
  } finally {
    await document?.cleanup();
  }
}
