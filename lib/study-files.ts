export const MAX_STUDY_FILES = 5;
export const MAX_PDF_PAGES = 150;
export const MAX_STUDY_FILE_BYTES = 3 * 1024 * 1024;
export const MAX_STUDY_FILES_BYTES = 4 * 1024 * 1024;
export const MAX_STUDY_REQUEST_BYTES = 4.25 * 1024 * 1024;
export const MAX_COMBINED_SOURCE_CHARS = 50_000;

export class StudyFileInputError extends Error {}

export function assertStudyFileCount(count: number) {
  if (count < 1) throw new StudyFileInputError('Choose at least one study file.');
  if (count > MAX_STUDY_FILES) throw new StudyFileInputError('Upload no more than 5 study files at a time.');
}

export function validateStudyFileMetadata(
  file: { name: string; type: string; size: number },
  extension: '.pptx' | '.pdf',
  fileKind: string,
  allowedMimeTypes: string[],
) {
  if (!file.name.toLowerCase().endsWith(extension)) {
    throw new StudyFileInputError(`${file.name || 'A selected file'} is not a ${extension} file.`);
  }
  if (file.type && !allowedMimeTypes.includes(file.type)) {
    throw new StudyFileInputError(`${file.name} is not recognized as a ${fileKind} file.`);
  }
  if (file.size <= 0) throw new StudyFileInputError(`${file.name} is empty.`);
  if (file.size > MAX_STUDY_FILE_BYTES) {
    throw new StudyFileInputError(`${file.name} exceeds the 3 MB per-file limit.`);
  }
}

export function combineStudySources(sources: { filename: string; text: string }[], pastedText = '') {
  assertStudyFileCount(sources.length);
  const parts: string[] = [];
  if (pastedText.trim()) parts.push(`[Pasted study material]\n${pastedText.trim()}`);

  for (const source of sources) {
    if (!source.text.trim()) {
      throw new StudyFileInputError(`No readable text was found in ${source.filename}. Replace it with a text-based file or remove it.`);
    }
    const filename = source.filename.replace(/[\\/\0-\x1f\x7f]/g, '_').slice(0, 120) || 'Study file';
    parts.push(`[Study file: ${filename}]\n${source.text.trim()}`);
  }

  const combined = parts.join('\n\n');
  const readableTextLength = pastedText.trim().length + sources.reduce((total, source) => total + source.text.trim().length, 0);
  if (readableTextLength < 80) {
    throw new StudyFileInputError('Add at least 80 characters of readable text across your pasted material and files.');
  }
  if (combined.length > MAX_COMBINED_SOURCE_CHARS) {
    throw new StudyFileInputError('The combined material exceeds 50,000 characters. Remove pages or slides or shorten the pasted text and try again.');
  }
  return combined;
}
