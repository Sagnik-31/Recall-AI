import { extractText, getDocumentProxy } from 'unpdf';
import { StudyFileInputError, validateStudyFileMetadata } from './study-files';

const MAX_PDF_PAGES = 100;
const MAX_PDF_IMAGE_SIZE = 1_000_000;

export function validatePdfFileMetadata(file: { name: string; type: string; size: number }) {
  validateStudyFileMetadata(file, '.pdf', 'PDF', ['application/pdf', 'application/octet-stream']);
}

export async function extractPdfText(data: Uint8Array): Promise<string> {
  if (data.length < 5 || new TextDecoder().decode(data.subarray(0, 5)) !== '%PDF-') {
    throw new StudyFileInputError('This file is not a valid PDF document.');
  }

  let document: Awaited<ReturnType<typeof getDocumentProxy>> | undefined;
  try {
    document = await getDocumentProxy(data, { maxImageSize: MAX_PDF_IMAGE_SIZE });
    if (document.numPages === 0) throw new StudyFileInputError('This PDF has no pages.');
    if (document.numPages > MAX_PDF_PAGES) {
      throw new StudyFileInputError(`PDFs are limited to ${MAX_PDF_PAGES} pages per file.`);
    }

    const { text } = await extractText(document, { mergePages: false });
    return text
      .map((page, index) => page.trim() ? `[Page ${index + 1}]\n${page.trim()}` : '')
      .filter(Boolean)
      .join('\n\n');
  } catch (error) {
    if (error instanceof StudyFileInputError) throw error;
    const name = error && typeof error === 'object' && 'name' in error ? error.name : undefined;
    if (name === 'PasswordException') {
      throw new StudyFileInputError('Password-protected PDFs are not supported. Remove the password and try again.');
    }
    throw new StudyFileInputError('This PDF could not be read. Check that it is a valid, unencrypted PDF.');
  } finally {
    await document?.cleanup();
  }
}
